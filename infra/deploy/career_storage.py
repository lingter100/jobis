#!/usr/bin/env python3
"""개발 이력 파일 볼륨 준비와 정지 시점 SQL/암호문 쌍 백업·복원 시험."""

import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys

from database_snapshot import Database, run

SCRIPT = Path(__file__).with_name('career_archive.py').resolve()


def volume_name(environment):
    if environment not in ('dev', 'prod'):
        raise ValueError('허용되지 않은 첨부 환경')
    return 'jobis-' + environment + '_career-files'


def image_reference(image):
    if not re.fullmatch(r'sha256:[0-9a-f]{64}', image):
        raise ValueError('불변 이미지 ID가 필요합니다.')
    return image


def exists(volume):
    names = run(['docker', 'volume', 'ls', '--filter', 'name=^' + volume + '$', '--format', '{{.Name}}'])
    return volume in names.decode().splitlines()


def initialize(volume, image):
    image_reference(image)
    # API와 같은 UID만 읽는다. 최상위 디렉터리 외 기존 파일 권한·소유자는 바꾸지 않는다.
    run(['docker', 'run', '--rm', '--network', 'none', '--read-only', '--user', '0:0',
         '--security-opt', 'no-new-privileges:true', '--mount', 'type=volume,src=' + volume + ',dst=/files',
         '--entrypoint', 'sh', image, '-eu', '-c',
         'test ! -L /files; chown 10001:10001 /files; chmod 0700 /files'])


def prepare(environment, image):
    name = volume_name(environment)
    if not exists(name):
        run(['docker', 'volume', 'create', '--label', 'jobis.storage=career',
             '--label', 'jobis.environment=' + environment, name])
    metadata = json.loads(run(['docker', 'volume', 'inspect', name]))[0]
    if metadata.get('Driver') != 'local' or metadata.get('Labels', {}).get('jobis.storage') != 'career' \
            or metadata.get('Labels', {}).get('jobis.environment') != environment:
        raise ValueError('소유권이 확인되지 않은 첨부 볼륨을 사용하지 않습니다.')
    initialize(name, image)


def archive_command(volume, image, operation, *, write=False):
    if ',' in str(SCRIPT):
        raise ValueError('첨부 도구 경로에 쉼표를 사용할 수 없습니다.')
    return ['docker', 'run', '--rm', '-i', '--network', 'none', '--read-only', '--user', '10001:10001',
            '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '--memory', '256m', '--cpus', '1',
            '--mount', 'type=volume,src=' + volume + ',dst=/files' + ('' if write else ',readonly'),
            '--mount', 'type=bind,src=' + str(SCRIPT) + ',dst=/tool/career_archive.py,readonly',
            '--entrypoint', 'python3', image_reference(image), '/tool/career_archive.py', operation, '/files']


def file_hash(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def inventory(database):
    found = database.query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='career_material_file'")
    if found == '0':
        return []
    if found != '1':
        raise ValueError('첨부 테이블 존재 여부 확인 실패')
    result = []
    rows = database.query('SELECT f.storage_key, f.size_bytes, f.content_hash FROM career_material_file v '
                          'JOIN attachment_file f ON f.member_id=v.member_id AND f.id=v.file_id '
                          "WHERE f.upload_status='READY' ORDER BY f.storage_key")
    from career_archive import key
    for row in rows.splitlines():
        storage_key, size, digest = row.split('\t')
        if not re.fullmatch('[0-9a-f]{64}', digest):
            raise ValueError('첨부 원문 해시가 올바르지 않습니다.')
        result.append({'path': key(storage_key), 'plaintext_bytes': int(size), 'plaintext_sha256': digest})
    return result


def backup(environment, image, env_file, sql_backup):
    """호출자는 API를 멈춘 상태를 유지해야 하며 실패하면 기존 API를 재시작한다."""
    name = volume_name(environment)
    sql_backup = Path(sql_backup).resolve(strict=True)
    archive = sql_backup.with_suffix('.career.tar.gz')
    manifest = sql_backup.with_suffix('.career.json')
    if archive.exists() or manifest.exists():
        raise ValueError('기존 첨부 백업은 덮어쓰지 않습니다.')
    references = inventory(Database(env_file))
    temporary = archive.with_suffix('.incomplete')
    scratch = 'jobis-career-restore-' + secrets.token_hex(12)
    made_scratch = False
    try:
        with temporary.open('xb') as output:
            result = subprocess.run(archive_command(name, image, 'snapshot'), stdout=output, stderr=subprocess.PIPE)
            if result.returncode:
                raise RuntimeError('첨부 암호문 백업 실패')
        # 임의 경로·링크를 추출하지 않고 별도 볼륨에 파일별 해시까지 검증한다.
        run(['docker', 'volume', 'create', '--label', 'jobis.purpose=career-restore-rehearsal', scratch])
        made_scratch = True
        initialize(scratch, image)
        with temporary.open('rb') as source:
            result = subprocess.run(archive_command(scratch, image, 'restore', write=True), stdin=source,
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            if result.returncode:
                raise RuntimeError('첨부 암호문 복원 시험 실패')
        restored = json.loads(result.stdout)
        import tarfile
        with tarfile.open(temporary, 'r:gz') as packed:
            stored = json.load(packed.extractfile('career-files.json'))
        stored_by_key = {item['path']: item for item in stored['files']}
        for reference in references:
            item = stored_by_key.get(reference['path'])
            # JOBISCM1(8) + nonce(12) + GCM tag(16). 원문 해시는 API 복호화 검증에서 확인한다.
            if item is None or item['bytes'] != reference['plaintext_bytes'] + 36:
                raise ValueError('DB가 참조하는 첨부 암호문 누락 또는 크기 불일치')
        temporary.replace(archive)
        record = {'format': 1, 'environment': environment, 'sql_file': sql_backup.name,
                  'sql_sha256': file_hash(sql_backup), 'ciphertext_archive': archive.name,
                  'ciphertext_archive_sha256': file_hash(archive), 'references': references,
                  'ciphertext_files': stored['files'], 'restore_rehearsal': restored,
                  'key_included': False, 'independent_backup': False}
        with manifest.open('x', encoding='utf-8') as output:
            json.dump(record, output, ensure_ascii=False, indent=2)
            output.write('\n')
        print(json.dumps({'career_backup': 'verified', 'files': len(stored['files']),
                          'referenced_files': len(references), 'manifest': str(manifest)}))
    finally:
        temporary.unlink(missing_ok=True)
        if made_scratch:
            # scratch는 이 실행이 만든 고정 접두사+난수 이름만 삭제한다.
            run(['docker', 'volume', 'rm', scratch])


def assert_promotion_safe(database, environment, image):
    """운영 파일 동반 복제가 준비되기 전 DB만 교체하여 파일을 잃지 않게 차단한다."""
    if inventory(database):
        raise RuntimeError('이력 첨부가 있어 DB 단독 환경 복제를 중단합니다. 파일·키 동반 복제 절차가 필요합니다.')
    name = volume_name(environment)
    if exists(name):
        present = run(['docker', 'run', '--rm', '--network', 'none', '--read-only', '--user', '10001:10001',
                       '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
                       '--mount', 'type=volume,src=' + name + ',dst=/files,readonly', '--entrypoint', 'sh',
                       image_reference(image), '-eu', '-c', 'find /files -type f -print -quit'])
        if present.strip():
            raise RuntimeError('첨부 파일이 있어 DB 단독 환경 복제를 중단합니다. 파일·키 동반 복제 절차가 필요합니다.')


def main():
    os.umask(0o077)
    command, environment, image, *args = sys.argv[1:]
    if command == 'prepare' and not args:
        prepare(environment, image)
    elif command == 'backup' and len(args) == 2:
        backup(environment, image, *args)
    else:
        raise ValueError('사용법: career_storage.py prepare 환경 API이미지 | backup 환경 AI이미지 환경파일 SQL백업')


if __name__ == '__main__':
    main()
