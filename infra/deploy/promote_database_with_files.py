#!/usr/bin/env python3
"""명시 승인된 개발→운영 전체 DB/첨부 승격. 자동 DB 단독 복제 차단은 유지한다."""

import argparse
import base64
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import signal
import stat
import subprocess
import time

import career_promotion as files
from career_storage import inventory, volume_name
from database_snapshot import Database, content_digest, digest, identifier, read_env, rehearse, run

spec = importlib.util.spec_from_file_location('database_promotion', Path(__file__).with_name('promote-database.py'))
promotion = importlib.util.module_from_spec(spec)
spec.loader.exec_module(promotion)
STATE, ENV_ROOT = promotion.STATE, promotion.ENV_ROOT
TIMERS = ('jobis-dev-collector.timer', 'jobis-dev-collector-health.timer')


def emit(phase, **values):
    print(json.dumps({'phase': phase, **values}, ensure_ascii=False), flush=True)


def write_journal(path, value):
    # root 실행 후에도 기존 Jenkins 사용자가 완료/중단 기록을 읽을 수 있어야 한다.
    path = Path(path)
    owner = path.stat() if path.exists() else path.parent.stat()
    promotion.write_json(path, value)
    os.chmod(path, 0o600)
    os.chown(path, owner.st_uid, owner.st_gid)


def volume_root(environment):
    name = volume_name(environment)
    item = json.loads(run(['docker', 'volume', 'inspect', name]))[0]
    labels = item.get('Labels') or {}
    docker_root = Path(run(['docker', 'info', '--format', '{{.DockerRootDir}}']).decode().strip())
    root = Path(item['Mountpoint'])
    expected = docker_root / 'volumes' / name / '_data'
    if item.get('Name') != name or item.get('Driver') != 'local' \
            or labels.get('jobis.storage') != 'career' or labels.get('jobis.environment') != environment \
            or root != expected or root.is_symlink() or root.resolve(strict=True) != expected:
        raise ValueError('환경별 전용 첨부 볼륨의 경로·소유권 검증 실패')
    files.checked_entries(root)
    return root


def write_secret(path, payload):
    """동일 소유자·권한으로 원자 교체하고 값이나 예외 본문을 출력하지 않는다."""
    path = Path(path)
    if path.is_symlink() or not stat.S_ISREG(path.stat().st_mode):
        raise ValueError('실제 비밀 설정 파일만 교체할 수 있습니다.')
    attributes = path.stat()
    temporary = path.with_name(path.name + '.promotion-' + secrets.token_hex(6))
    try:
        with temporary.open('xb') as stream:
            os.chmod(temporary, stat.S_IMODE(attributes.st_mode))
            os.chown(temporary, attributes.st_uid, attributes.st_gid)
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def with_career_key(payload, encoded):
    lines = payload.decode().splitlines()
    lines = [line for line in lines if not line.startswith('CAREER_STORAGE_ENCRYPTION_KEY=')]
    return ('\n'.join(lines) + '\nCAREER_STORAGE_ENCRYPTION_KEY=' + encoded + '\n').encode()


def assert_personal_keys(source, target):
    for key in ('PII_ENCRYPTION_KEY', 'PII_HASH_KEY'):
        files.decode_key(source.get(key))
        if source.get(key) != target.get(key):
            raise ValueError('개인정보 컬럼 키가 달라 DB 원문 동일 복제를 중단합니다.')
    for key in ('PII_ENCRYPTION_KEY_PREVIOUS', 'PII_HASH_KEY_PREVIOUS'):
        if source.get(key, '') != target.get(key, ''):
            raise ValueError('개인정보 이전 키가 달라 DB 원문 동일 복제를 중단합니다.')


def verify_revision(revision, dev_release):
    # 관리자 실행이 전용 빌드 사용자 소유 저장소를 읽을 때 이 경로만 신뢰한다.
    git = ['git', '-c', 'safe.directory=' + str(Path.cwd()), 'rev-parse']
    if not re.fullmatch('[0-9a-f]{40}', revision) \
            or run(git + [revision + '^{tree}']) != run(git + [dev_release.name + '^{tree}']):
        raise ValueError('현재 개발 배포와 운영 대상 소스가 다릅니다.')


def table_counts(database):
    names = database.inspect()
    counts = database.query(' UNION ALL '.join('SELECT COUNT(*) FROM ' + identifier(n) for n in names))
    return {'tables': len(names), 'rows': sum(int(n) for n in counts.splitlines())}


def stop_timers():
    if run(['systemctl', 'show', '--property=ActiveState', '--value', 'jobis-dev-collector.service']).strip() not in (b'inactive', b'failed'):
        raise RuntimeError('수집 작업 실행 중에는 DB를 교체하지 않습니다.')
    active = []
    try:
        for timer in TIMERS:
            if subprocess.run(['systemctl', 'is-active', '--quiet', timer]).returncode == 0:
                active.append(timer)
                run(['systemctl', 'stop', timer])
        if run(['systemctl', 'show', '--property=ActiveState', '--value', 'jobis-dev-collector.service']).strip() not in (b'inactive', b'failed'):
            raise RuntimeError('수집 작업이 시작돼 DB 교체를 중단합니다.')
        return active
    except BaseException:
        for timer in active:
            run(['systemctl', 'start', timer])
        raise


def exchange(revision, release, source_files, target_files):
    source = Database(ENV_ROOT / 'dev.env')
    target = Database(ENV_ROOT / 'prod.env')
    promotion.verify_separation(source, target)
    source_release, old_release = promotion.current('dev'), promotion.current('prod')
    verify_revision(revision, source_release)
    promotion.shell('verify_release_images', 'prod', release)
    assert_personal_keys(source.values, target.values)
    source_key = files.decode_key(source.values.get('CAREER_STORAGE_ENCRYPTION_KEY'))
    encoded_target_key = target.values.get('CAREER_STORAGE_ENCRYPTION_KEY') or base64.b64encode(secrets.token_bytes(32)).decode()
    target_key = files.decode_key(encoded_target_key)
    attempt_name = revision + '-' + time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + '-' + secrets.token_hex(3)
    attempt = STATE / 'prod' / 'database-promotions' / attempt_name
    attempt.mkdir(mode=0o700, parents=True)
    # 키 복구 사본은 SQL/첨부 백업과 분리하며 로그·아카이브에 넣지 않는다.
    secret_dir = ENV_ROOT / 'promotion-recovery' / attempt_name
    secret_dir.mkdir(mode=0o700, parents=True)
    for name in ('dev.env', 'prod.env'):
        with (secret_dir / name).open('xb') as backup:
            os.chmod(secret_dir / name, 0o600)
            backup.write((ENV_ROOT / name).read_bytes())
    original_env = (secret_dir / 'prod.env').read_bytes()
    snapshot, backup = attempt / 'source.sql.gz', attempt / 'before.sql.gz'
    source_restored, target_restored, prepared = (attempt / n for n in ('source-files', 'before-files', 'prepared-files'))
    prepared.mkdir(mode=0o700)
    journal_path = release / 'database-promotion.json'
    journal = {'status': 'preparing', 'mode': 'database-and-career-files', 'revision': revision,
               'source': 'dev', 'target': 'prod', 'source_revision': source_release.name,
               'previous_revision': old_release.name, 'snapshot': str(snapshot), 'backup': str(backup),
               'attempt': str(attempt), 'secret_backup': str(secret_dir), 'active_timers': []}
    source_paused = target_paused = changed = False
    timers = []
    try:
        write_journal(journal_path, journal)
        timers = stop_timers()
        journal['active_timers'] = timers
        write_journal(journal_path, journal)
        source_paused = True
        promotion.pause('dev', source_release)
        target_paused = True
        promotion.pause('prod', old_release)
        emit('writers-paused')
        source_refs, target_refs = inventory(source), inventory(target)
        journal['snapshot_sha256'] = source.dump(snapshot)
        journal['backup_sha256'] = target.dump(backup)
        emit('sql-backups-complete')
        rehearse(target, snapshot, attempt, 'source')
        rehearse(target, backup, attempt, 'backup')
        files.snapshot_restore(source_files, attempt / 'source.career.tar.gz', source_restored)
        files.snapshot_restore(target_files, attempt / 'before.career.tar.gz', target_restored)
        # 원래 대상 파일도 복구할 수 있는 키와 유효한 원문인지 미리 확인한다.
        files.verify_plaintext(target_restored, target_key, target_refs)
        journal['attachments'] = files.reencrypt(source_restored, prepared, source_key, target_key, source_refs)
        journal['before_counts'], journal['source_counts'] = table_counts(target), table_counts(source)
        journal['source_files_inventory'] = files.checked_entries(source_restored)
        if files.checked_entries(source_files) != journal['source_files_inventory']:
            raise RuntimeError('백업 후 개발 첨부가 변경되었습니다.')
        source.verify(snapshot, attempt / 'source-preflight-verified.sql.gz')
        target.verify(backup, attempt / 'before-preflight-verified.sql.gz')
        # 개별 저장 키는 서버의 제한된 journal에만 존재하며 외부 요약에는 출력하지 않는다.
        emit('backups-rehearsed-and-files-prepared', **journal['source_counts'],
             files=journal['attachments']['files'], references=len(source_refs))
        journal['status'] = 'replacing'
        write_journal(journal_path, journal)
        changed = True
        write_secret(ENV_ROOT / 'prod.env', with_career_key(original_env, encoded_target_key))
        with (secret_dir / 'promoted-prod.env').open('xb') as key_backup:
            os.chmod(secret_dir / 'promoted-prod.env', 0o600)
            key_backup.write((ENV_ROOT / 'prod.env').read_bytes())
        files.replace_files(target_files, prepared)
        target.replace(snapshot)
        target.verify(snapshot, attempt / 'applied-verified.sql.gz')
        if files.verify_plaintext(target_files, target_key, inventory(target)) != journal['attachments']:
            raise RuntimeError('운영 첨부 원문이 개발 스냅샷과 다릅니다.')
        journal['status'] = 'database_verified'
        write_journal(journal_path, journal)
        promotion.shell('compose_release', 'prod', release, 'up', '--detach', '--wait',
                        '--wait-timeout', '180', 'api', 'ai')
        target.verify(snapshot, attempt / 'started-verified.sql.gz')
        source.verify(snapshot, attempt / 'source-final-verified.sql.gz')
        if files.checked_entries(source_files) != journal['source_files_inventory']:
            raise RuntimeError('승격 도중 개발 첨부가 변경되었습니다.')
        journal['content_sha256'] = content_digest(snapshot)
        journal['target_counts'] = table_counts(target)
        if journal['target_counts'] != journal['source_counts']:
            raise RuntimeError('운영 테이블·전체 행 수가 다릅니다.')
        emit('database-and-plaintext-equal', **journal['target_counts'], **journal['attachments'])
        promotion.start('prod', release)
        promotion.start('dev', source_release)
        source_paused = False
        promotion.shell('activate_release', 'prod', release, old_release)
        journal['status'] = 'complete'
        journal['completed_at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        write_journal(journal_path, journal)
        target_paused = False
        return journal
    except BaseException:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        source.cancel_clients()
        target.cancel_clients()
        try:
            if changed:
                promotion.pause('prod', release)
                if digest(backup) != journal['backup_sha256']:
                    raise RuntimeError('운영 DB 복구 백업의 무결성이 다릅니다.')
                write_secret(ENV_ROOT / 'prod.env', original_env)
                files.replace_files(target_files, target_restored)
                target.replace(backup)
                target.verify(backup, attempt / 'recovered-verified.sql.gz')
                if files.checked_entries(target_files) != files.checked_entries(target_restored):
                    raise RuntimeError('운영 첨부 복구 무결성이 다릅니다.')
                # current 활성화 뒤 실패해도 DB·파일과 같은 이전 앱으로 되돌린다.
                promotion.shell('activate_release', 'prod', old_release)
            if target_paused:
                promotion.start('prod', old_release)
                target_paused = False
            journal['status'] = 'rolled_back' if changed else 'not_applied'
            write_journal(journal_path, journal)
        except BaseException:
            journal['status'] = 'recovery_failed'
            write_journal(journal_path, journal)
            emit('recovery-failed-production-remains-closed')
            raise
        raise
    finally:
        if source_paused:
            promotion.start('dev', source_release)
        for timer in timers:
            run(['systemctl', 'start', timer])
        emit('finished', status=journal['status'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--replace-prod-from-dev', action='store_true', required=True)
    parser.add_argument('--revision', required=True)
    parser.add_argument('--repository', type=Path, required=True)
    args = parser.parse_args()
    if os.geteuid() != 0 or not re.fullmatch('[0-9a-f]{40}', args.revision):
        raise ValueError('관리자 권한과 40자리 운영 커밋 SHA가 필요합니다.')
    os.umask(0o077)
    os.chdir(args.repository.resolve(strict=True))
    release = STATE / 'prod' / 'releases' / args.revision
    if release.is_symlink() or release.resolve(strict=True) != release or not (release / 'release.env').is_file():
        raise ValueError('이미 빌드한 실제 운영 릴리스 경로가 필요합니다.')
    with (STATE / 'deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for record in (STATE / 'prod' / 'releases').glob('*/database-promotion.json'):
            status = json.loads(record.read_text())['status']
            if status not in ('complete', 'not_applied', 'rolled_back'):
                raise RuntimeError('이전 DB 교체의 중단 기록을 먼저 복구해야 합니다.')
        existing = release / 'database-promotion.json'
        if existing.exists() and json.loads(existing.read_text())['status'] == 'complete':
            raise RuntimeError('이미 완료한 운영 커밋을 다시 복제하지 않습니다.')
        if json.loads((STATE / 'database-seed.json').read_text()).get('status') != 'complete':
            raise RuntimeError('최초 운영→개발 복사 기록이 필요합니다.')
        result = exchange(args.revision, release, volume_root('dev'), volume_root('prod'))
        emit('complete', revision=result['revision'], content_sha256=result['content_sha256'],
             **result['target_counts'], **result['attachments'])


if __name__ == '__main__':
    def interrupted(signum, frame):
        raise InterruptedError('승격 중단 요청')
    signal.signal(signal.SIGTERM, interrupted)
    try:
        main()
    except Exception as error:
        # 예외·DB 오류에 파일 경로·자료가 포함될 수 있어 원문을 출력하지 않는다.
        emit('stopped', error_type=type(error).__name__)
        raise SystemExit(1) from None
