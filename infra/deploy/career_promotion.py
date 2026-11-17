"""원문을 디스크에 쓰지 않고 환경별 키로 첨부를 재암호화한다."""

import base64
import hashlib
import json
import os
from pathlib import Path
import secrets

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

import career_archive as archive


def decode_key(encoded):
    try:
        value = base64.b64decode(encoded, validate=True)
    except (ValueError, TypeError):
        raise ValueError('첨부 암호화 키 형식이 올바르지 않습니다.') from None
    if len(value) != 32:
        raise ValueError('첨부 암호화 키는 32바이트여야 합니다.')
    return value


def checked_entries(root):
    root = Path(root)
    staging = root / '.staging'
    if staging.is_symlink() or (staging.exists() and (not staging.is_dir() or any(staging.iterdir()))):
        raise ValueError('진행 중인 첨부 업로드가 있어 중단합니다.')
    return archive.entries(root)


def plaintext(root, item, encryption_key):
    with archive.open_regular(Path(root) / archive.key(item['path'])) as stream:
        payload = stream.read(archive.MAX_FILE_BYTES + 1)
    if len(payload) != item['bytes'] or hashlib.sha256(payload).hexdigest() != item['sha256']:
        raise ValueError('검사 후 첨부가 변경되었습니다.')
    try:
        return AESGCM(encryption_key).decrypt(payload[8:20], payload[20:], archive.HEADER)
    except Exception:
        raise ValueError('첨부 복호화·인증 태그 검증에 실패했습니다.') from None


def verify_plaintext(root, encryption_key, references):
    expected = {}
    for item in references:
        name = archive.key(item['path'])
        record = (item['plaintext_bytes'], item['plaintext_sha256'])
        if name in expected and expected[name] != record:
            raise ValueError('같은 첨부를 가리키는 DB 참조가 서로 다릅니다.')
        expected[name] = record
    manifest = []
    for item in checked_entries(root):
        body = plaintext(root, item, encryption_key)
        record = (len(body), hashlib.sha256(body).hexdigest())
        name = item['path']
        if name in expected and expected[name] != record:
            raise ValueError('첨부 원문 크기·SHA-256과 DB 참조가 다릅니다.')
        expected.pop(name, None)
        manifest.append([name, *record])
    if expected:
        raise ValueError('DB가 참조하는 첨부 파일이 없습니다.')
    return {'files': len(manifest), 'references': len(references),
            'plaintext_manifest_sha256': hashlib.sha256(
                json.dumps(manifest, separators=(',', ':')).encode()).hexdigest()}


def reencrypt(source, destination, source_key, target_key, references):
    destination = Path(destination)
    if destination.is_symlink() or not destination.is_dir() or any(destination.iterdir()):
        raise ValueError('재암호화 대상은 비어 있는 실제 디렉터리여야 합니다.')
    before = verify_plaintext(source, source_key, references)
    for item in checked_entries(source):
        body = plaintext(source, item, source_key)
        nonce = secrets.token_bytes(12)
        sealed = archive.HEADER + nonce + AESGCM(target_key).encrypt(nonce, body, archive.HEADER)
        path = destination / archive.key(item['path'])
        path.parent.mkdir(mode=0o700, exist_ok=True)
        with path.open('xb') as output:
            os.chmod(path, 0o600)
            output.write(sealed)
            output.flush()
            os.fsync(output.fileno())
    if verify_plaintext(destination, target_key, references) != before:
        raise ValueError('재암호화 후 첨부 원문 검증이 다릅니다.')
    return before


def snapshot_restore(root, snapshot, restored):
    checked_entries(root)
    restored = Path(restored)
    restored.mkdir(mode=0o700)
    with Path(snapshot).open('xb') as output:
        manifest = archive.snapshot(root, output)
    with Path(snapshot).open('rb') as source:
        if archive.restore(source, restored) != manifest:
            raise ValueError('첨부 복원 시험 결과가 다릅니다.')
    return manifest


def replace_files(root, restored):
    """검증된 전용 볼륨에서만 호출한다. 링크·알 수 없는 파일을 지우지 않는다."""
    root, restored = Path(root), Path(restored)
    old, desired = checked_entries(root), checked_entries(restored)
    for item in old:
        (root / archive.key(item['path'])).unlink()
    for directory in root.iterdir():
        if directory.is_dir() and not any(directory.iterdir()):
            directory.rmdir()
    for item in desired:
        target = root / archive.key(item['path'])
        target.parent.mkdir(mode=0o700, exist_ok=True)
        temporary = target.with_name('.promotion-' + secrets.token_hex(12))
        try:
            with archive.open_regular(restored / item['path']) as source, temporary.open('xb') as output:
                os.chmod(temporary, 0o600)
                output.write(source.read(archive.MAX_FILE_BYTES + 1))
                output.flush()
                os.fsync(output.fileno())
            if target.exists():
                raise ValueError('첨부 설치 중 외부에서 같은 파일을 만들었습니다.')
            temporary.replace(target)
        finally:
            temporary.unlink(missing_ok=True)
        os.chown(target.parent, 10001, 10001)
        os.chown(target, 10001, 10001)
    os.chmod(root, 0o700)
    os.chown(root, 10001, 10001)
    if checked_entries(root) != desired:
        raise ValueError('설치한 첨부 암호문이 검증 결과와 다릅니다.')
