#!/usr/bin/env python3
"""명시 승인된 개발 공고 SQLite·공개 파일의 일회성 운영 반영."""

import argparse
from contextlib import closing
import fcntl
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import sqlite3
import stat
import subprocess
import time
import urllib.request


STATE = Path('/var/lib/jobis')
PAYLOAD = ('jobs.db', 'image_cache', 'company_logos', 'posting_images',
           'recommend_central_facts.json', '.application-links-revision')
SIDECARS = ('jobs.db-wal', 'jobs.db-shm', 'jobs.db-journal')
LOCAL_ONLY = ('models', 'collector_operations')
TIMERS = ('jobis-dev-collector.timer', 'jobis-dev-collector-health.timer')
SERVICES = ('jobis-dev-collector.service', 'jobis-dev-collector-health.service')
CONTAINERS = ('jobis-dev-web-1', 'jobis-dev-ai-1', 'jobis-prod-web-1', 'jobis-prod-ai-1')


def run(args):
    result = subprocess.run(args, capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError('명령 실행 실패: ' + args[0])
    return result.stdout.strip()


def emit(phase, **values):
    print(json.dumps({'phase': phase, **values}, ensure_ascii=False), flush=True)


def write_json(path, value):
    temporary = path.with_suffix('.next')
    with temporary.open('w') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)


def file_hash(path):
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for part in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(part)
    return result.hexdigest()


def tree_manifest(root, *, model_links=False):
    """공개 파일은 링크를 거부하고 기존 모델은 내부 링크까지 비교만 한다."""
    root = Path(root)
    if root.is_symlink() or not root.is_dir():
        raise ValueError('실제 자료 디렉터리만 허용합니다.')
    result = {}
    for base, directories, names in os.walk(root, followlinks=False):
        for name in sorted(directories + names):
            path = Path(base) / name
            relative = path.relative_to(root).as_posix()
            info = path.lstat()
            if stat.S_ISLNK(info.st_mode):
                resolved = path.resolve(strict=True)
                if not model_links or not resolved.is_relative_to(root.resolve()):
                    raise ValueError('공개 자료 링크 또는 모델 경로 이탈을 거부합니다.')
                result[relative] = {'link': resolved.relative_to(root.resolve()).as_posix()}
            elif stat.S_ISDIR(info.st_mode):
                result[relative] = {'directory': True}
            elif stat.S_ISREG(info.st_mode):
                result[relative] = {'bytes': info.st_size, 'sha256': file_hash(path)}
            else:
                raise ValueError('일반 파일과 디렉터리만 허용합니다.')
    return result


def database_manifest(path):
    digest = hashlib.sha256()
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)) as con:
        if con.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
            raise ValueError('SQLite 무결성 검사 실패')
        for pragma in ('user_version', 'application_id', 'encoding'):
            digest.update(repr(con.execute('PRAGMA ' + pragma).fetchone()).encode())
        for line in con.iterdump():
            digest.update(line.encode('utf-8'))
            digest.update(b'\n')
        tables = [row[0] for row in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
        counts = {name: con.execute('SELECT COUNT(*) FROM "' + name.replace('"', '""') + '"')
                  .fetchone()[0] for name in tables}
    return {'sha256': digest.hexdigest(), 'tables': counts}


def backup_database(source, target):
    if target.exists() or target.is_symlink():
        raise ValueError('새 DB 백업 경로가 필요합니다.')
    with closing(sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True)) as src:
        with closing(sqlite3.connect(target)) as dst:
            src.backup(dst)
    metadata(source, target)


def metadata(source, target):
    source, target = Path(source), Path(target)
    info = source.stat(follow_symlinks=False)
    shutil.copystat(source, target, follow_symlinks=False)
    os.chown(target, info.st_uid, info.st_gid, follow_symlinks=False)


def copy_file(source, target):
    # 수집 파일을 root로 복사하므로 파일 링크를 따라 비밀을 읽지 않는다.
    with os.fdopen(os.open(source, os.O_RDONLY | os.O_NOFOLLOW), 'rb') as src:
        if not stat.S_ISREG(os.fstat(src.fileno()).st_mode):
            raise ValueError('일반 파일만 복사합니다.')
        with open(target, 'xb') as dst:
            shutil.copyfileobj(src, dst)
    metadata(source, target)
    return str(target)


def copy_entry(source, target):
    if source.is_symlink():
        raise ValueError('공개 자료 링크를 복사하지 않습니다.')
    if source.is_dir():
        tree_manifest(source)
        shutil.copytree(source, target, copy_function=copy_file)
        for base, directories, _ in os.walk(source):
            for path in [Path(base), *(Path(base) / name for name in directories)]:
                metadata(path, target / path.relative_to(source))
    else:
        copy_file(source, target)


def payload_manifest(root):
    result = {'database': database_manifest(root / 'jobs.db'), 'assets': {}}
    for name in PAYLOAD[1:]:
        path = root / name
        if path.is_symlink():
            raise ValueError('공개 자료 링크를 거부합니다.')
        if path.is_dir():
            result['assets'][name] = tree_manifest(path)
        elif path.exists():
            if not path.is_file():
                raise ValueError('일반 파일만 허용합니다.')
            result['assets'][name] = {'bytes': path.stat().st_size, 'sha256': file_hash(path)}
    return result


def payload_bytes(root):
    total = 0
    for name in PAYLOAD:
        path = root / name
        if path.is_symlink():
            raise ValueError('자료 링크를 거부합니다.')
        if path.is_dir():
            total += sum(item.get('bytes', 0) for item in tree_manifest(path).values())
        elif path.is_file():
            total += path.stat().st_size
    return total


def snapshot(source, destination):
    destination.mkdir(mode=0o700)
    backup_database(source / 'jobs.db', destination / 'jobs.db')
    for name in PAYLOAD[1:]:
        if (source / name).exists() or (source / name).is_symlink():
            copy_entry(source / name, destination / name)
    value = payload_manifest(destination)
    if payload_manifest(source) != value:
        raise ValueError('백업과 원본 자료가 다릅니다.')
    return value


def apply_payload(target, prepared, parked):
    """볼륨 루트는 유지하고 지정 자료만 이동한다. 기존 자료는 삭제하지 않는다."""
    parked.mkdir(mode=0o700)
    for name in PAYLOAD + SIDECARS:
        path = target / name
        if path.exists() or path.is_symlink():
            path.replace(parked / name)
    for name in PAYLOAD:
        if (prepared / name).exists():
            (prepared / name).replace(target / name)


def restore_parked(target, parked, failed, before_names):
    failed.mkdir(mode=0o700)
    for name in PAYLOAD + SIDECARS:
        original, live = parked / name, target / name
        if original.exists() or original.is_symlink():
            if live.exists() or live.is_symlink():
                live.replace(failed / name)
            original.replace(live)
        elif name not in before_names and (live.exists() or live.is_symlink()):
            live.replace(failed / name)


def volume_root(environment):
    name = 'jobis-' + environment + '_ai-data'
    value = json.loads(run(['docker', 'volume', 'inspect', name]))[0]
    docker_root = Path(run(['docker', 'info', '--format', '{{.DockerRootDir}}']))
    root = Path(value['Mountpoint'])
    labels = value.get('Labels') or {}
    if value['Driver'] != 'local' or value['Name'] != name \
            or labels.get('com.docker.compose.project') != 'jobis-' + environment \
            or labels.get('com.docker.compose.volume') != 'ai-data' \
            or root != docker_root / 'volumes' / name / '_data' or root.is_symlink():
        raise ValueError('환경별 수집 볼륨 확인 실패')
    unknown = {path.name for path in root.iterdir()} - set(PAYLOAD + SIDECARS + LOCAL_ONLY)
    if unknown or (root / 'jobs.db').is_symlink():
        raise ValueError('알 수 없는 자료 또는 DB 링크가 있어 중단합니다.')
    return root.resolve(strict=True)


def service_state(name):
    return run(['systemctl', 'show', '--property=ActiveState', '--value', name])


def verify_health(environment, revision):
    port = 28080 if environment == 'dev' else 18080
    base = f'http://127.0.0.1:{port}'
    for _ in range(90):
        try:
            for path in ('/health/web', '/health/api', '/health/ai'):
                with urllib.request.urlopen(base + path, timeout=5) as response:
                    if response.status != 200:
                        raise ValueError('상태 확인 실패')
            with urllib.request.urlopen(base + '/.well-known/jobis-release.json', timeout=5) as response:
                value = json.load(response)
            if value == {'revision': revision, 'environment': environment}:
                return
        except Exception:
            pass
        time.sleep(2)
    raise RuntimeError('배포 SHA 또는 서비스 상태 확인 실패')


def promote(source_revision, target_revision):
    for env, revision in (('dev', source_revision), ('prod', target_revision)):
        if (STATE / env / 'current').resolve(strict=True).name != revision:
            raise ValueError('현재 배포가 지정 커밋과 다릅니다.')
    source, target = volume_root('dev'), volume_root('prod')
    if source == target or source.stat().st_dev != target.stat().st_dev:
        raise ValueError('서로 다른 같은 파일시스템 볼륨이 필요합니다.')
    if tree_manifest(source / 'models', model_links=True) != tree_manifest(target / 'models', model_links=True):
        raise ValueError('모델 파일이 달라 별도 검토가 필요합니다.')
    if shutil.disk_usage(STATE).free < 4 * (payload_bytes(source) + payload_bytes(target)) + 1024 ** 3:
        raise ValueError('백업·복원 시험·실패 자료를 함께 보존할 공간이 부족합니다.')
    parent = STATE / 'prod' / 'collector-promotions'
    parent.mkdir(mode=0o700, exist_ok=True)
    for previous in parent.glob('*/journal.json'):
        if json.loads(previous.read_text())['status'] not in ('complete', 'not_applied', 'rolled_back'):
            raise ValueError('이전 수집 자료 반영의 중단 기록이 있습니다.')
    attempt = parent / (time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + '-' + secrets.token_hex(3))
    attempt.mkdir(mode=0o700)
    if attempt.stat().st_dev != target.stat().st_dev:
        raise ValueError('원자 이동을 지원하는 같은 파일시스템이 필요합니다.')
    containers = json.loads(run(['docker', 'inspect', *CONTAINERS]))
    for item in containers:
        name = item['Name'].lstrip('/')
        env, service = name.split('-')[1:3]
        labels = item['Config']['Labels']
        if not item['State']['Running'] or labels.get('com.docker.compose.project') != 'jobis-' + env \
                or labels.get('com.docker.compose.service') != service:
            raise ValueError('정상 실행 중인 해당 환경 컨테이너가 필요합니다.')
        if service == 'ai' and not any(m.get('Name') == 'jobis-' + env + '_ai-data'
                                      and m.get('Destination') == '/app/data' for m in item['Mounts']):
            raise ValueError('AI 컨테이너 자료 볼륨이 다릅니다.')
    active_timers, guards = [], []
    stopped = changed = False
    journal = {'status': 'preparing', 'source_revision': source_revision,
               'target_revision': target_revision, 'mode': 'collector-sqlite-and-public-files'}
    record = attempt / 'journal.json'
    write_json(record, journal)
    try:
        if any(service_state(name) not in ('inactive', 'failed') for name in SERVICES):
            raise RuntimeError('수집 또는 상태 점검 작업 실행 중에는 반영하지 않습니다.')
        for name in TIMERS:
            if service_state(name) == 'active':
                active_timers.append(name)
                run(['systemctl', 'stop', name])
        if any(service_state(name) not in ('inactive', 'failed') for name in SERVICES):
            raise RuntimeError('타이머 정지 중 작업이 시작됐습니다.')
        stopped = True
        run(['docker', 'stop', '--time', '45', *CONTAINERS])
        for root in (source, target):
            con = sqlite3.connect(root / 'jobs.db', timeout=0)
            guards.append(con)
            con.execute('BEGIN IMMEDIATE')
        emit('writers-paused')
        source_value = snapshot(source, attempt / 'source')
        before_value = snapshot(target, attempt / 'before')
        if snapshot(attempt / 'source', attempt / 'prepared') != source_value \
                or snapshot(attempt / 'before', attempt / 'restore-test') != before_value:
            raise ValueError('DB·공개 파일 복원 시험 실패')
        journal.update(source=source_value['database'], before=before_value['database'],
                       before_names=[n for n in PAYLOAD + SIDECARS if (target / n).exists()],
                       source_manifest_sha256=hashlib.sha256(json.dumps(source_value, sort_keys=True).encode()).hexdigest())
        write_json(attempt / 'source-manifest.json', source_value)
        write_json(attempt / 'before-manifest.json', before_value)
        emit('backups-and-restores-verified', source_tables=len(source_value['database']['tables']),
             postings=source_value['database']['tables']['postings'],
             analysis=source_value['database']['tables'].get('posting_analysis', 0))
        guards[1].rollback()
        guards[1].close()
        guards.pop()
        # DB 연결 종료 때 사라진 WAL/SHM은 이미 SQLite backup API에 합쳐져 있다.
        journal['before_names'] = [n for n in PAYLOAD + SIDECARS if (target / n).exists()]
        journal['status'] = 'replacing'
        write_json(record, journal)
        changed = True
        apply_payload(target, attempt / 'prepared', attempt / 'parked')
        if payload_manifest(target) != source_value or payload_manifest(source) != source_value:
            raise ValueError('반영 자료 또는 개발 원본이 스냅샷과 다릅니다.')
        journal['status'] = 'verified'
        write_json(record, journal)
        emit('sqlite-and-public-files-equal', sha256=source_value['database']['sha256'])
        for con in guards:
            con.rollback()
            con.close()
        guards.clear()
        run(['docker', 'start', *CONTAINERS])
        verify_health('prod', target_revision)
        verify_health('dev', source_revision)
        journal.update(status='complete', completed_at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()))
        write_json(record, journal)
        stopped = False
        emit('complete', sha256=source_value['database']['sha256'],
             postings=source_value['database']['tables']['postings'],
             analysis=source_value['database']['tables'].get('posting_analysis', 0))
    except BaseException as error:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        for con in guards:
            con.rollback()
            con.close()
        guards.clear()
        try:
            if changed:
                run(['docker', 'stop', '--time', '45', 'jobis-prod-web-1', 'jobis-prod-ai-1'])
                stopped = True
                restore_parked(target, attempt / 'parked', attempt / 'failed-new', journal['before_names'])
                if payload_manifest(target) != before_value:
                    raise ValueError('기존 운영 자료 복구 검증 실패')
            if stopped:
                run(['docker', 'start', *CONTAINERS])
                verify_health('prod', target_revision)
                verify_health('dev', source_revision)
                stopped = False
            journal.update(status='rolled_back' if changed else 'not_applied', error_type=type(error).__name__)
            write_json(record, journal)
        except BaseException:
            journal['status'] = 'recovery_failed'
            write_json(record, journal)
            # 복구에 실패한 운영 자료를 공개하지 않는다.
            run(['docker', 'stop', 'jobis-prod-web-1', 'jobis-prod-ai-1'])
            run(['docker', 'start', 'jobis-dev-web-1', 'jobis-dev-ai-1'])
            raise
        raise
    finally:
        timer_errors = []
        for name in active_timers:
            try:
                run(['systemctl', 'start', name])
            except Exception:
                timer_errors.append(name)
        journal['timer_restore_errors'] = timer_errors
        if timer_errors and journal['status'] == 'complete':
            journal['status'] = 'resume_failed'
        write_json(record, journal)
        emit('finished', status=journal['status'])
        if timer_errors:
            raise RuntimeError('수집 타이머 재개 확인이 필요합니다.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--replace-prod-from-dev', action='store_true', required=True)
    parser.add_argument('--source-revision', required=True)
    parser.add_argument('--target-revision', required=True)
    args = parser.parse_args()
    if os.geteuid() != 0 or any(len(v) != 40 or any(c not in '0123456789abcdef' for c in v)
                              for v in (args.source_revision, args.target_revision)):
        raise ValueError('관리자 권한과 정확한 배포 SHA가 필요합니다.')
    os.umask(0o077)
    with (STATE / 'deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        promote(args.source_revision, args.target_revision)


if __name__ == '__main__':
    def interrupted(signum, frame):
        raise InterruptedError('운영 반영 중단 요청')
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    try:
        main()
    except Exception as error:
        emit('stopped', error_type=type(error).__name__)
        raise SystemExit(1) from None
