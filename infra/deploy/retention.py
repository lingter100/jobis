"""실행·직전 배포와 최근 앱을 보존하는 CI 파일 정리. 기본은 계획 출력이다."""
import argparse
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time


SHA = re.compile(r"[0-9a-f]{40}")
IMAGE_ID = re.compile(r"sha256:[0-9a-f]{64}")
OWNED_IMAGE = re.compile(r"jobis/(?:api|ai|web|runner)(?:-retained|-test)?:(?:(?:dev|prod)-)?[0-9a-f]{40}")
APP = re.compile(r"Jobis-Web-Preview-0\.1\.0-preview\.(0|[1-9][0-9]*)-([0-9a-f]{8})-x64\.exe")
WORK = re.compile(r"work-[0-9a-f]{40}-[A-Za-z0-9]+")
GIB = 1024 ** 3


@dataclass(frozen=True)
class Roots:
    state: Path = Path('/var/lib/jobis')
    desktop: Path = Path('/var/lib/jobis-desktop-preview')
    public: Path = Path('/var/www/jobis-downloads/web-preview')

    def validate(self):
        paths = (self.state, self.desktop, self.public)
        for path in paths:
            if not path.is_absolute() or path == Path(path.anchor) or path.resolve() != path:
                raise ValueError('정리 루트가 절대 경로가 아니거나 심볼릭 링크입니다.')
        for left in paths:
            for right in paths:
                if left != right and (left in right.parents or right in left.parents):
                    raise ValueError('정리 루트가 서로 겹칩니다.')
        if len(set(paths)) != 3:
            raise ValueError('정리 루트가 서로 같습니다.')


class Docker:
    def run(self, *args):
        result = subprocess.run(['docker', *args], text=True, capture_output=True)
        if result.returncode:
            raise RuntimeError('Docker 명령 실패: ' + ' '.join(args[:3]) + ': ' + result.stderr.strip()[:500])
        return result.stdout

    def image_id(self, reference):
        value = self.run('image', 'inspect', '--format', '{{.Id}}', reference).strip()
        if not IMAGE_ID.fullmatch(value):
            raise ValueError('보호 이미지 ID 형식 오류')
        return value

    def images(self):
        return [json.loads(row) for row in self.run('image', 'ls', '--no-trunc', '--format', '{{json .}}').splitlines()]

    def containers(self):
        ids = self.run('ps', '-aq').split()
        if not ids:
            return {}
        data = json.loads(self.run('inspect', *ids))
        return {entry['Id']: entry['Image'] for entry in data}

    def remove(self, references):
        self.run('image', 'rm', *references)

    def prune_cache(self):
        self.run('builder', 'prune', '-f', '--max-used-space', '10gb')


def json_file(path):
    if path.is_symlink():
        raise ValueError('메타데이터 심볼릭 링크를 거부합니다.')
    return json.loads(path.read_text(encoding='utf-8'))


def child(path, parent):
    """삭제/보호 대상 모두 허용 루트 바로 아래의 실제 디렉터리여야 한다."""
    if path.is_symlink() or path.parent != parent or path.resolve(strict=True) != path or not path.is_dir():
        raise ValueError('정리 경로가 허용 루트를 벗어나거나 링크입니다.')
    return path


def linked_directory(link, parent):
    if not link.is_symlink():
        raise ValueError('현재/롤백 포인터가 심볼릭 링크가 아닙니다.')
    return child(link.resolve(strict=True), parent)


def release_protection(roots, docker):
    references, revisions, releases = {}, set(), {}
    for environment in ('dev', 'prod'):
        folder = roots.state / environment
        for kind in ('current', 'previous'):
            link = folder / kind
            if not os.path.lexists(link):
                if kind == 'current' and list((folder / 'releases').glob('*/release.env')):
                    raise ValueError('배포 기록은 있지만 current 포인터가 없습니다.')
                continue
            release = linked_directory(link, folder / 'releases')
            if not SHA.fullmatch(release.name):
                raise ValueError('배포 SHA 형식 오류')
            metadata = release / 'release.env'
            if metadata.is_symlink():
                raise ValueError('배포 메타데이터 링크를 거부합니다.')
            values = dict(line.split('=', 1) for line in metadata.read_text().splitlines() if '=' in line)
            if values.get('IMAGE_TAG') != release.name or values.get('APP_ENV') != environment:
                raise ValueError('배포 메타데이터의 SHA/환경 불일치')
            for service in ('API', 'AI', 'WEB', 'RUNNER'):
                if service == 'RUNNER' and not (release / 'compose.runner.yml').exists():
                    continue
                image, anchor = values[service + '_IMAGE'], values[service + '_IMAGE_ANCHOR']
                tag = (environment + '-' if service == 'WEB' else '') + release.name
                if anchor != f'jobis/{service.lower()}-retained:{tag}' or not IMAGE_ID.fullmatch(image):
                    raise ValueError('보호 배포 이미지 기록 형식 불일치')
                if docker.image_id(anchor) != image or docker.image_id(image) != image:
                    raise ValueError('보호 배포의 이미지 ID/태그 불일치')
                references[anchor] = image
            revisions.add(release.name)
            releases[environment + '/' + kind] = release.name
    return references, revisions, releases


def artifact_hash(folder, filename, manifest):
    artifact = folder / filename
    if artifact.is_symlink() or not artifact.is_file():
        raise ValueError('보호 앱 파일이 없거나 링크입니다.')
    with artifact.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    if digest != manifest['sha256'] or artifact.stat().st_size != manifest['bytes']:
        raise ValueError('보호 앱 해시/크기 불일치')
    return digest


def app_plan(roots, revisions, keep_apps, now):
    public_root, build_root = roots.public / 'releases', roots.desktop / 'builds'
    public = []
    for folder in public_root.glob('*'):
        match = APP.fullmatch(folder.name)
        if match:
            child(folder, public_root)
            public.append((int(match[1]), folder))
    protected = {folder for _, folder in sorted(public, reverse=True)[:keep_apps]}
    for kind in ('current', 'previous'):
        link = roots.public / kind
        if os.path.lexists(link):
            folder = linked_directory(link, public_root)
            if not APP.fullmatch(folder.name):
                raise ValueError('보호 앱 경로 이름 오류')
            protected.add(folder)
        elif kind == 'current' and public:
            raise ValueError('공개 앱이 있지만 current 포인터가 없습니다.')
    fingerprints, versions, identities = {}, [], set()
    for folder in protected:
        match = APP.fullmatch(folder.name)
        manifest = json_file(folder / 'latest.json')
        if manifest['version'] != f'0.1.0-preview.{match[1]}' or manifest.get('schemaVersion') != 1:
            raise ValueError('보호 앱 버전 불일치')
        fingerprints[str(folder / 'app.exe')] = artifact_hash(folder, 'app.exe', manifest)
        versions.append(manifest['version'])
        identities.add((match[2], manifest['version']))
    remove = [(folder, public_root) for _, folder in public if folder not in protected]
    for folder in build_root.glob('*'):
        if not SHA.fullmatch(folder.name):
            continue
        child(folder, build_root)
        info_path = folder / 'result' / 'build-info.json'
        keep = folder.name in revisions
        if info_path.exists():
            info = json_file(info_path)
            if info['sourceRevision'] != folder.name:
                raise ValueError('비공개 앱 SHA 불일치')
            keep = keep or (folder.name[:8], info['version']) in identities
            if keep:
                result = child(folder / 'result', folder)
                manifest = json_file(result / 'latest.json')
                filename = f"Jobis-Web-Preview-{info['version']}-{folder.name[:8]}-x64.exe"
                fingerprints[str(result / filename)] = artifact_hash(result, filename, manifest)
        if not keep:
            remove.append((folder, build_root))
    for folder in roots.desktop.glob('work-*'):
        if WORK.fullmatch(folder.name) and now - folder.lstat().st_mtime > 86400:
            child(folder, roots.desktop)
            remove.append((folder, roots.desktop))
    return remove, fingerprints, sorted(versions)


def make_plan(roots, docker, revision='', keep_apps=3, now=None):
    roots.validate()
    if keep_apps < 2 or (revision and not SHA.fullmatch(revision)):
        raise ValueError('앱 보관 수는 2 이상이며 SHA는 40자리여야 합니다.')
    references, revisions, releases = release_protection(roots, docker)
    containers = docker.containers()
    protected_ids = set(references.values()) | set(containers.values())
    if revision:
        revisions.add(revision)
    remove_images = set()
    for image in docker.images():
        reference = image['Repository'] + ':' + image['Tag']
        if not OWNED_IMAGE.fullmatch(reference) or image['ID'] in protected_ids:
            continue
        if any(reference.endswith(sha) for sha in revisions):
            continue
        remove_images.add(reference)
    remove_dirs, fingerprints, versions = app_plan(roots, revisions, keep_apps, now or time.time())
    return dict(images=sorted(remove_images), directories=[(str(p), str(root)) for p, root in remove_dirs],
                protectedImages=references, containers=containers, releases=releases,
                protectedApps=fingerprints, appVersions=versions)


def verify_protected(plan, docker):
    if docker.containers() != plan['containers']:
        raise RuntimeError('컨테이너 상태가 바뀌어 정리를 중단합니다.')
    for reference, expected in plan['protectedImages'].items():
        if docker.image_id(reference) != expected or docker.image_id(expected) != expected:
            raise RuntimeError('보호 이미지가 변경됐습니다.')
    for filename, expected in plan['protectedApps'].items():
        path = Path(filename)
        if path.is_symlink():
            raise ValueError('보호 앱 링크 변경을 거부합니다.')
        with path.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
                raise RuntimeError('보호 앱 파일이 변경됐습니다.')


def free_space(path, minimum_gib):
    usage = shutil.disk_usage(path)
    if usage.free < minimum_gib * GIB:
        raise RuntimeError(f'빌드 저장 공간 부족: 가용 {usage.free} bytes, 필요 {minimum_gib} GiB. 배포 전에 중단합니다.')
    return usage.free


@contextmanager
def locks(roots):
    import fcntl
    with ExitStack() as stack:
        for folder, filename in ((roots.state, 'deploy.lock'), (roots.desktop, '.build.lock'), (roots.public, '.publish.lock')):
            if not folder.exists():
                continue
            path = folder / filename
            if path.is_symlink():
                raise ValueError('잠금 파일 링크를 거부합니다.')
            stream = stack.enter_context(path.open('a'))
            deadline = time.monotonic() + 30
            while True:
                try:
                    fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    if time.monotonic() >= deadline:
                        raise RuntimeError('배포/앱 게시 잠금을 얻지 못해 정리를 중단합니다.')
                    time.sleep(0.1)
        yield


def apply_plan(plan, docker):
    verify_protected(plan, docker)
    # 과거 관리자가 게시한 폴더는 CI 사용자가 지울 수 없다. 일부 삭제 전에 모두 확인한다.
    for filename, root in plan['directories']:
        path = child(Path(filename), Path(root))
        for directory, _, _ in os.walk(path, followlinks=False):
            if not os.access(directory, os.W_OK | os.X_OK):
                raise PermissionError('정리 디렉터리 쓰기 권한이 없습니다. 관리자가 기존 앱 폴더 소유권을 확인하세요.')
    try:
        for filename, root in plan['directories']:
            path = child(Path(filename), Path(root))
            shutil.rmtree(path)
        print(f"앱 정리 완료: {len(plan['directories'])}개 디렉터리", flush=True)
        for start in range(0, len(plan['images']), 40):
            docker.remove(plan['images'][start:start + 40])
            print(f"이미지 참조 정리: {min(start + 40, len(plan['images']))}/{len(plan['images'])}", flush=True)
        docker.prune_cache()
    finally:
        verify_protected(plan, docker)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--revision', default='')
    parser.add_argument('--keep-apps', type=int, default=3)
    parser.add_argument('--min-free-gib', type=int, default=20)
    parser.add_argument('--check-space-only', action='store_true')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    roots = Roots()
    roots.validate()
    if args.min_free_gib < 1:
        parser.error('최소 여유 공간은 1GiB 이상이어야 합니다.')
    if args.check_space_only:
        print(f'빌드 저장 공간 확인: {free_space(roots.state, args.min_free_gib)} bytes')
        return
    docker = Docker()
    with locks(roots):
        before = shutil.disk_usage(roots.state).free
        plan = make_plan(roots, docker, args.revision, args.keep_apps)
        print(json.dumps(dict(apply=args.apply, imageReferences=len(plan['images']), directories=len(plan['directories']),
                              releases=plan['releases'], appVersions=plan['appVersions'], freeBytesBefore=before), ensure_ascii=False), flush=True)
        if args.apply:
            apply_plan(plan, docker)
        after = shutil.disk_usage(roots.state).free
        report = dict(plan, applied=args.apply, freeBytesBefore=before, freeBytesAfter=after)
        if args.report:
            with tempfile.NamedTemporaryFile(mode='w', dir=args.report.parent, delete=False, encoding='utf-8') as stream:
                json.dump(report, stream, ensure_ascii=False, indent=2)
                temporary = stream.name
            os.replace(temporary, args.report)
        if args.apply:
            free_space(roots.state, args.min_free_gib)
        print(json.dumps(dict(freeBytesAfter=after, reclaimedBytes=after-before, protectedVerified=True), ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
