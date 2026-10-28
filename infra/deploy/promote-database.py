#!/usr/bin/env python3
"""승인된 정책: 최초 운영→개발 복사, 이후 운영 배포마다 개발→운영 전체 교체."""

import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import signal
import sys
import time

from database_snapshot import Database, digest, rehearse, run, read_env
from career_storage import assert_promotion_safe

SCRIPT_DIR = Path(__file__).resolve().parent
STATE = Path(os.environ.get('JOBIS_STATE_ROOT', '/var/lib/jobis'))
ENV_ROOT = Path(os.environ.get('JOBIS_ENV_ROOT', '/etc/jobis'))


def write_json(path, value):
    path = Path(path)
    temporary = path.with_suffix('.next')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
    temporary.replace(path)


def shell(function, target, *args):
    # 함수 이름은 코드 내부 상수만 전달한다. 경로는 shell 문자열에 보간하지 않는다.
    return run(['bash', '-c', 'source "$1"; target=$2; web_port=$3; environment_dir=$4; shift 4; ' + function + ' "$@"',
                'jobis', str(SCRIPT_DIR / 'lib.sh'), target, '18080' if target == 'prod' else '28080',
                str(STATE / target), *map(str, args)])


def current(target):
    release = (STATE / target / 'current').resolve(strict=True)
    if not (release / 'release.env').is_file():
        raise RuntimeError('정상 배포 기록이 없습니다: ' + target)
    shell('verify_release_images', target, release)
    return release


def pause(target, release):
    shell('compose_release', target, release, 'stop', 'web', 'api')


def start(target, release):
    shell('compose_release', target, release, 'up', '--detach', '--wait', '--wait-timeout', '180')
    shell('check_release', target, release.name)


def verify_revision(revision, dev_release):
    if not re.fullmatch('[0-9a-f]{40}', revision):
        raise RuntimeError('40자리 커밋 SHA가 필요합니다.')
    if run(['git', 'rev-parse', revision + '^{tree}']) != run(['git', 'rev-parse', dev_release.name + '^{tree}']):
        raise RuntimeError('현재 개발 배포와 운영 대상 소스가 다릅니다. 검증된 develop을 다시 병합하세요.')


def verify_separation(source, target):
    def endpoint(db):
        return (db.values['MYSQL_HOST'].lower(), db.values.get('MYSQL_PORT', '3306'), db.values['MYSQL_DATABASE'])
    if endpoint(source) == endpoint(target):
        raise RuntimeError('같은 DB를 원본과 대상으로 사용할 수 없습니다.')


def release_api_image(release):
    return read_env(release / 'release.env')['API_IMAGE']


def exchange(source_name, target_name, destination_release, journal_path, revision):
    """사전 시험 → 교체 → 상태 확인. 실패하면 대상의 직전 DB와 이미지를 복원한다."""
    source = Database(ENV_ROOT / (source_name + '.env'))
    target = Database(ENV_ROOT / (target_name + '.env'))
    verify_separation(source, target)
    source_release = current(source_name)
    old_release = current(target_name)
    attempt = STATE / target_name / 'database-promotions' / (revision + '-' + time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + '-' + secrets.token_hex(3))
    attempt.mkdir(mode=0o700, parents=True)
    snapshot = attempt / 'source.sql.gz'
    backup = attempt / 'before.sql.gz'
    journal = {'status': 'preparing', 'revision': revision, 'source': source_name, 'target': target_name,
               'source_revision': source_release.name, 'previous_revision': old_release.name,
               'snapshot': str(snapshot), 'backup': str(backup)}
    source_paused = target_paused = changed = False
    try:
        write_json(journal_path, journal)
        # 외부 DB 도구·별도 수집기는 이 Compose에 포함되지 않으므로 배포 중 쓰기를 멈춰야 한다.
        source_paused = True
        pause(source_name, source_release)
        # 쓰기를 멈춘 뒤 검사하여 검사/스냅샷 사이에 업로드가 끼어들지 않게 한다.
        assert_promotion_safe(source, source_name, release_api_image(source_release))
        journal['snapshot_sha256'] = source.dump(snapshot)
        print('개발/운영 원본 스냅샷 저장 완료', flush=True)
        rehearse(target, snapshot, attempt, 'source')
        target_paused = True
        pause(target_name, old_release)
        assert_promotion_safe(target, target_name, release_api_image(old_release))
        journal['backup_sha256'] = target.dump(backup)
        rehearse(target, backup, attempt, 'backup')
        journal['status'] = 'replacing'
        write_json(journal_path, journal)
        changed = True
        target.replace(snapshot)
        target.verify(snapshot, attempt / 'applied-verified.sql.gz')
        journal['status'] = 'database_verified'
        write_json(journal_path, journal)
        print('테이블 구조·전체 데이터 SHA-256 일치 확인', flush=True)
        # 웹을 열기 전에 API를 내부 네트워크에서 시작하고 Flyway 이후 데이터까지 대조한다.
        shell('compose_release', target_name, destination_release, 'up', '--detach', '--wait',
              '--wait-timeout', '180', 'api', 'ai')
        # 시작 단계에서 Flyway가 미적용 SQL을 추가 실행했다면 개발 스냅샷과 다른 상태이므로 실패한다.
        target.verify(snapshot, attempt / 'started-verified.sql.gz')
        start(target_name, destination_release)
        target_paused = False
        start(source_name, source_release)
        source_paused = False
        journal['status'] = 'complete'
        journal['completed_at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        write_json(journal_path, journal)
        return journal
    except BaseException:
        # SIGTERM 후 복구 중 두 번째 TERM으로 백업 복원이 중단되지 않게 한다. SIGKILL은 복구 기록으로 감지한다.
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        try:
            source.cancel_clients()
            target.cancel_clients()
            if changed:
                pause(target_name, destination_release)
                target_paused = True
                if digest(backup) != journal['backup_sha256']:
                    raise RuntimeError('복구 백업 무결성 불일치')
                target.replace(backup)
                target.verify(backup, attempt / 'recovered-verified.sql.gz')
                print('대상 DB를 교체 직전 백업으로 복구했습니다.', flush=True)
            if target_paused:
                start(target_name, old_release)
            journal['status'] = 'rolled_back' if changed else 'not_applied'
            write_json(journal_path, journal)
        except BaseException:
            journal['status'] = 'recovery_failed'
            write_json(journal_path, journal)
            print('DB 복구 실패: 서비스를 다시 공개하지 않습니다. 백업과 실제 컨테이너 상태를 확인하세요.', flush=True)
            raise
        finally:
            if source_paused:
                start(source_name, source_release)
        raise


def deploy(revision, release):
    # deploy.sh의 flock을 이어 받는다. 단독 호출로 잠금 없이 DB를 교체하지 않는다.
    if os.fstat(9).st_ino != (STATE / 'deploy.lock').stat().st_ino:
        raise RuntimeError('배포 잠금이 필요합니다.')
    fcntl.flock(9, fcntl.LOCK_EX | fcntl.LOCK_NB)
    seed = STATE / 'database-seed.json'
    if not seed.is_file() or json.loads(seed.read_text()).get('status') != 'complete':
        raise RuntimeError('운영→개발 최초 복사가 완료되지 않았습니다.')
    release = Path(release).resolve(strict=True)
    if release != (STATE / 'prod' / 'releases' / revision).resolve():
        raise RuntimeError('운영 배포 경로 불일치')
    # 새 커밋으로 재시도해도 이전 DB 교체의 중단·복구 실패를 우회할 수 없다.
    for record in (STATE / 'prod' / 'releases').glob('*/database-promotion.json'):
        if json.loads(record.read_text())['status'] not in ('complete', 'not_applied', 'rolled_back'):
            raise RuntimeError('이전 DB 교체의 중단 기록이 있습니다. 운영자 복구 후 다시 시도하세요.')
    journal_path = release / 'database-promotion.json'
    if journal_path.exists():
        status = json.loads(journal_path.read_text())['status']
        if status == 'complete':
            # 동일 SHA 재배포로 운영 중 생성된 자료를 다시 지우지 않는다.
            print('동일 커밋 DB 반영 완료: 데이터 교체를 생략합니다.', flush=True)
            previous = current('prod')
            if previous != release:
                raise RuntimeError('이미 반영한 과거 커밋입니다. 명시적 롤백 절차를 사용하세요.')
            start('prod', release)
            return
        if status not in ('not_applied', 'rolled_back'):
            raise RuntimeError('중단된 DB 교체 기록이 있습니다. 운영자 복구 후 다시 시도하세요.')
    verify_revision(revision, current('dev'))
    old_release = current('prod')
    exchange('dev', 'prod', release, journal_path, revision)
    shell('activate_release', 'prod', release, old_release)
    print('배포 성공: prod ' + revision, flush=True)


def seed_development():
    journal_path = STATE / 'database-seed.json'
    with (STATE / 'deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if journal_path.exists() and json.loads(journal_path.read_text())['status'] not in ('not_applied', 'rolled_back'):
            raise RuntimeError('최초 복사 완료 또는 중단 기록이 있습니다. 자동으로 재복사하지 않습니다.')
        release = current('dev')
        exchange('prod', 'dev', release, journal_path, release.name)
    print('운영→개발 전체 데이터 최초 복사 완료', flush=True)


def main():
    os.umask(0o077)
    # sudo -u 실행 시 호출자의 읽을 수 없는 홈 디렉터리를 Compose 작업 경로로 사용하지 않는다.
    os.chdir(SCRIPT_DIR)
    def interrupt(signum, frame):
        raise InterruptedError('배포 중단 요청')
    signal.signal(signal.SIGTERM, interrupt)
    if sys.argv[1:] == ['seed-dev']:
        seed_development()
    elif len(sys.argv) == 4 and sys.argv[1] == 'deploy':
        deploy(sys.argv[2], sys.argv[3])
    else:
        raise RuntimeError('사용법: promote-database.py seed-dev | deploy 커밋SHA 릴리스경로')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        # subprocess stderr·DB 행·자격증명은 로그에 넣지 않는다.
        print('DB 반영 중단: ' + str(error), file=sys.stderr)
        sys.exit(1)
