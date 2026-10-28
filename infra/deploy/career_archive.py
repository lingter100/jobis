#!/usr/bin/env python3
"""이력 첨부 암호문을 경로·해시 검증 후 보관/복원한다. DB와 키는 별도 관리한다."""

import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys
import tarfile

MANIFEST = 'career-files.json'
MAX_FILE_BYTES = 10 * 1024 * 1024 + 1024
MAX_FILES = 100000
HEADER = b'JOBISCM1'
KEY = re.compile(r'[1-9][0-9]*/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.bin')


def key(value):
    if not isinstance(value, str) or not KEY.fullmatch(value):
        raise ValueError('첨부 저장 키 형식이 올바르지 않습니다.')
    return value


def checksum(stream):
    total = 0
    digest = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b''):
        total += len(block)
        if total > MAX_FILE_BYTES:
            raise ValueError('첨부 암호문 크기 한도 초과')
        digest.update(block)
    return total, digest.hexdigest()


def open_regular(path):
    # 경로 검사와 읽기 사이의 심볼릭 링크 교체도 가능한 플랫폼에서는 거부한다.
    descriptor = os.open(path, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_BINARY', 0))
    attributes = os.fstat(descriptor)
    if not stat.S_ISREG(attributes.st_mode) or attributes.st_nlink != 1:
        os.close(descriptor)
        raise ValueError('첨부 저장소의 링크·특수 파일을 거부합니다.')
    return os.fdopen(descriptor, 'rb')


def entries(root):
    root = Path(root)
    if root.is_symlink() or not root.is_dir():
        raise ValueError('첨부 원본은 실제 디렉터리여야 합니다.')
    result = []
    for directory, directories, files in os.walk(root, followlinks=False):
        base = Path(directory)
        for name in list(directories):
            child = base / name
            if child.is_symlink():
                raise ValueError('첨부 저장소의 심볼릭 링크를 거부합니다.')
            if child == root / '.staging':
                directories.remove(name)
            elif not (child.parent == root and re.fullmatch(r'[1-9][0-9]*', name)):
                raise ValueError('첨부 저장소의 알 수 없는 디렉터리')
        for name in files:
            path = base / name
            relative = key(path.relative_to(root).as_posix())
            attributes = path.lstat()
            if not stat.S_ISREG(attributes.st_mode) or attributes.st_nlink != 1:
                raise ValueError('첨부 저장소의 링크·특수 파일을 거부합니다.')
            with open_regular(path) as stream:
                if stream.read(len(HEADER)) != HEADER or attributes.st_size < 36:
                    raise ValueError('암호화 형식을 확인할 수 없는 첨부를 거부합니다.')
                stream.seek(0)
                size, digest = checksum(stream)
            result.append({'path': relative, 'bytes': size, 'sha256': digest})
            if len(result) > MAX_FILES:
                raise ValueError('첨부 보관 파일 수 한도 초과')
    return sorted(result, key=lambda item: item['path'])


def snapshot(root, output):
    manifest = {'format': 1, 'ciphertext': True, 'files': entries(root)}
    payload = json.dumps(manifest, sort_keys=True, separators=(',', ':')).encode()
    with tarfile.open(fileobj=output, mode='w|gz') as archive:
        info = tarfile.TarInfo(MANIFEST)
        info.size, info.mode = len(payload), 0o600
        archive.addfile(info, io.BytesIO(payload))
        for item in manifest['files']:
            path = Path(root).joinpath(*PurePosixPath(item['path']).parts)
            with open_regular(path) as stream:
                # API가 정지했어도 외부 도구가 바꾼 파일은 조용히 백업하지 않는다.
                if checksum(stream) != (item['bytes'], item['sha256']):
                    raise ValueError('백업 도중 첨부가 변경되었습니다.')
                stream.seek(0)
                info = tarfile.TarInfo(item['path'])
                info.size, info.mode = item['bytes'], 0o600
                archive.addfile(info, stream)
    return manifest


def restore(source, root):
    root = Path(root)
    if root.is_symlink() or not root.is_dir() or any(root.iterdir()):
        raise ValueError('복원 대상은 비어 있는 실제 디렉터리여야 합니다.')
    os.chmod(root, 0o700)
    with tarfile.open(fileobj=source, mode='r|gz') as archive:
        iterator = iter(archive)
        first = next(iterator, None)
        if not first or first.name != MANIFEST or not first.isfile() or first.size > 32 * 1024 * 1024:
            raise ValueError('첨부 백업 manifest가 없습니다.')
        manifest = json.load(archive.extractfile(first))
        if manifest.get('format') != 1 or manifest.get('ciphertext') is not True:
            raise ValueError('첨부 백업 형식이 다릅니다.')
        items = manifest.get('files')
        if not isinstance(items, list) or len(items) > MAX_FILES:
            raise ValueError('첨부 백업 목록이 올바르지 않습니다.')
        expected = {}
        for item in items:
            name = key(item.get('path'))
            if name in expected or type(item.get('bytes')) is not int or not 0 <= item['bytes'] <= MAX_FILE_BYTES \
                    or not re.fullmatch('[0-9a-f]{64}', str(item.get('sha256', ''))):
                raise ValueError('첨부 백업 항목이 올바르지 않습니다.')
            expected[name] = item
        restored = set()
        for member in iterator:
            name = key(member.name)
            if name not in expected or name in restored or not member.isfile() or member.size != expected[name]['bytes']:
                raise ValueError('첨부 백업의 중복·특수·미등록 항목을 거부합니다.')
            destination = root.joinpath(*PurePosixPath(name).parts)
            destination.parent.mkdir(mode=0o700, exist_ok=True)
            digest = hashlib.sha256()
            with archive.extractfile(member) as stream, destination.open('xb') as output:
                os.chmod(destination, 0o600)
                for block in iter(lambda: stream.read(1024 * 1024), b''):
                    digest.update(block)
                    output.write(block)
            if digest.hexdigest() != expected[name]['sha256']:
                raise ValueError('첨부 백업 해시 불일치')
            restored.add(name)
        if restored != set(expected):
            raise ValueError('첨부 백업 파일 누락')
    if entries(root) != items:
        raise ValueError('복원 후 첨부 목록·해시 불일치')
    return manifest


def main():
    os.umask(0o077)
    command, root = sys.argv[1:]
    if command == 'snapshot':
        snapshot(root, sys.stdout.buffer)
    elif command == 'restore':
        result = restore(sys.stdin.buffer, root)
        print(json.dumps({'files': len(result['files']), 'bytes': sum(i['bytes'] for i in result['files']), 'verified': True}))
    else:
        raise ValueError('사용법: career_archive.py snapshot|restore 경로')


if __name__ == '__main__':
    main()
