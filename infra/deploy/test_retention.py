"""실제 Docker/서비스를 건드리지 않는 보관·삭제 경계 시험."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import retention as subject


class FakeDocker:
    def __init__(self):
        self.refs = {}
        self.running = {'container': 'sha256:' + 'f' * 64}
        self.removed = []
        self.pruned = False

    def image_id(self, reference):
        if reference.startswith('sha256:') and reference in self.refs.values():
            return reference
        return self.refs[reference]

    def images(self):
        return [dict(Repository=ref.split(':')[0], Tag=ref.split(':')[1], ID=image) for ref, image in self.refs.items()]

    def containers(self):
        return dict(self.running)

    def remove(self, references):
        for ref in references:
            self.removed.append(ref)
            del self.refs[ref]

    def prune_cache(self):
        self.pruned = True


class RetentionTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        root = Path(self.temporary.name)
        self.roots = subject.Roots(root / 'state', root / 'desktop', root / 'public')
        for path in (self.roots.state, self.roots.desktop / 'builds', self.roots.public / 'releases'):
            path.mkdir(parents=True)
        self.docker = FakeDocker()

    def app(self, number):
        revision = f'{number:040x}'
        version = f'0.1.0-preview.{number}'
        name = f'Jobis-Web-Preview-{version}-{revision[:8]}-x64.exe'
        folder = self.roots.public / 'releases' / name
        folder.mkdir()
        data = b'MZ' + str(number).encode()
        manifest = dict(version=version, schemaVersion=1, bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
        (folder / 'app.exe').write_bytes(data)
        (folder / 'latest.json').write_text(json.dumps(manifest))
        result = self.roots.desktop / 'builds' / revision / 'result'
        result.mkdir(parents=True)
        (result / name).write_bytes(data)
        (result / 'latest.json').write_text(json.dumps(manifest))
        (result / 'build-info.json').write_text(json.dumps(dict(sourceRevision=revision, version=version)))
        return folder, revision

    def release(self, environment, kind, character):
        revision = character * 40
        release = self.roots.state / environment / 'releases' / revision
        release.mkdir(parents=True)
        values = dict(IMAGE_TAG=revision, APP_ENV=environment)
        for index, service in enumerate(('API', 'AI', 'WEB')):
            image = 'sha256:' + f'{int(character, 16)*10+index:064x}'
            tag = (environment + '-' if service == 'WEB' else '') + revision
            anchor = f'jobis/{service.lower()}-retained:{tag}'
            values[service + '_IMAGE'] = image
            values[service + '_IMAGE_ANCHOR'] = anchor
            self.docker.refs[anchor] = image
        (release / 'release.env').write_text('\n'.join(f'{key}={value}' for key, value in values.items()))
        (self.roots.state / environment / kind).symlink_to(release, target_is_directory=True)
        return release

    def test_current_and_previous_of_both_environments_survive(self):
        for environment, current, previous in (('dev', 'a', 'b'), ('prod', 'c', 'd')):
            self.release(environment, 'current', current)
            self.release(environment, 'previous', previous)
        old = 'jobis/api:' + '1' * 40
        self.docker.refs[old] = 'sha256:' + 'e' * 64
        self.docker.refs['mysql:8.4'] = 'sha256:' + '2' * 64
        plan = subject.make_plan(self.roots, self.docker)
        self.assertEqual(plan['images'], [old])
        self.assertEqual(len(plan['protectedImages']), 12)
        subject.apply_plan(plan, self.docker)
        self.assertEqual(self.docker.removed, [old])
        subject.verify_protected(plan, self.docker)

    def test_container_image_and_unknown_repository_are_never_removed(self):
        self.docker.refs['jobis/api:' + '1' * 40] = self.docker.running['container']
        self.docker.refs['other/app:latest'] = 'sha256:' + '3' * 64
        self.assertEqual(subject.make_plan(self.roots, self.docker)['images'], [])

    def test_explicit_build_revision_survives_before_deploy(self):
        revision = '1' * 40
        self.docker.refs['jobis/web:dev-' + revision] = 'sha256:' + '2' * 64
        self.assertEqual(subject.make_plan(self.roots, self.docker, revision)['images'], [])

    def test_current_and_recent_three_apps_survive_and_reexecution_is_empty(self):
        apps = [self.app(number)[0] for number in range(1, 6)]
        (self.roots.public / 'current').symlink_to(apps[0], target_is_directory=True)
        plan = subject.make_plan(self.roots, self.docker)
        self.assertEqual(len(plan['directories']), 2)
        subject.apply_plan(plan, self.docker)
        for folder in (apps[0], *apps[2:]):
            self.assertTrue(folder.exists())
        self.assertFalse(apps[1].exists())
        self.assertEqual(subject.make_plan(self.roots, self.docker)['directories'], [])

    def test_explicit_previous_app_is_preserved_outside_recent_three(self):
        apps = [self.app(number)[0] for number in range(1, 6)]
        (self.roots.public / 'current').symlink_to(apps[-1], target_is_directory=True)
        (self.roots.public / 'previous').symlink_to(apps[0], target_is_directory=True)
        plan = subject.make_plan(self.roots, self.docker)
        self.assertNotIn(str(apps[0]), [path for path, _ in plan['directories']])

    def test_dry_plan_does_not_delete_anything(self):
        folder, _ = self.app(1)
        (self.roots.public / 'current').symlink_to(folder, target_is_directory=True)
        subject.make_plan(self.roots, self.docker)
        self.assertTrue(folder.exists())
        self.assertFalse(self.docker.removed)
        self.assertFalse(self.docker.pruned)

    def test_missing_protected_image_stops_before_any_deletion(self):
        self.release('dev', 'current', 'a')
        del self.docker.refs[next(iter(self.docker.refs))]
        with self.assertRaises(KeyError):
            subject.make_plan(self.roots, self.docker)
        self.assertFalse(self.docker.removed)

    def test_corrupt_protected_app_stops_before_any_deletion(self):
        folder, _ = self.app(1)
        (self.roots.public / 'current').symlink_to(folder, target_is_directory=True)
        (folder / 'app.exe').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, '해시'):
            subject.make_plan(self.roots, self.docker)

    def test_missing_current_rejects_ambiguous_history(self):
        self.app(1)
        with self.assertRaisesRegex(ValueError, 'current'):
            subject.make_plan(self.roots, self.docker)

    def test_public_pointer_escape_is_rejected(self):
        (self.roots.public / 'current').symlink_to(self.roots.state, target_is_directory=True)
        with self.assertRaises(ValueError):
            subject.make_plan(self.roots, self.docker)

    def test_old_directory_symlink_is_rejected(self):
        (self.roots.desktop / 'builds' / ('a' * 40)).symlink_to(self.roots.state, target_is_directory=True)
        with self.assertRaises(ValueError):
            subject.make_plan(self.roots, self.docker)

    def test_root_overlap_and_root_symlink_are_rejected(self):
        with self.assertRaises(ValueError):
            subject.Roots(self.roots.state, self.roots.state / 'nested', self.roots.public).validate()
        alias = self.roots.state.parent / 'alias'
        alias.symlink_to(self.roots.state, target_is_directory=True)
        with self.assertRaises(ValueError):
            subject.Roots(alias, self.roots.desktop, self.roots.public).validate()

    def test_apply_rechecks_container_changes_before_deletion(self):
        plan = subject.make_plan(self.roots, self.docker)
        self.docker.running['container'] = 'sha256:' + 'a' * 64
        with self.assertRaisesRegex(RuntimeError, '컨테이너'):
            subject.apply_plan(plan, self.docker)
        self.assertFalse(self.docker.pruned)

    def test_recent_work_and_unknown_files_are_preserved(self):
        path = self.roots.desktop / ('work-' + 'a' * 40 + '-test')
        path.mkdir()
        (self.roots.desktop / 'versions.json').write_text('{}')
        self.assertEqual(subject.make_plan(self.roots, self.docker)['directories'], [])

    def test_expired_work_directory_is_cleaned(self):
        path = self.roots.desktop / ('work-' + 'a' * 40 + '-test')
        path.mkdir()
        plan = subject.make_plan(self.roots, self.docker, now=path.stat().st_mtime + 86401)
        subject.apply_plan(plan, self.docker)
        self.assertFalse(path.exists())

    def test_space_shortage_fails_before_build(self):
        with patch.object(subject.shutil, 'disk_usage', return_value=subject.shutil._ntuple_diskusage(100, 99, 1)):
            with self.assertRaisesRegex(RuntimeError, '배포 전에 중단'):
                subject.free_space(self.roots.state, 20)

    def test_app_minimum_cannot_remove_rollback_capacity(self):
        with self.assertRaises(ValueError):
            subject.make_plan(self.roots, self.docker, keep_apps=1)

    def test_cleanup_failure_still_checks_protected_artifacts(self):
        old = 'jobis/api:' + '1' * 40
        self.docker.refs[old] = 'sha256:' + '2' * 64
        plan = subject.make_plan(self.roots, self.docker)
        with patch.object(self.docker, 'remove', side_effect=RuntimeError('삭제 실패')):
            with patch.object(subject, 'verify_protected', wraps=subject.verify_protected) as verify:
                with self.assertRaisesRegex(RuntimeError, '삭제 실패'):
                    subject.apply_plan(plan, self.docker)
                self.assertEqual(verify.call_count, 2)

    def test_lock_contention_stops_before_entering_cleanup(self):
        import fcntl
        with patch.object(fcntl, 'flock', side_effect=BlockingIOError):
            with patch.object(subject.time, 'monotonic', side_effect=[0, 31]):
                with self.assertRaisesRegex(RuntimeError, '잠금'):
                    with subject.locks(self.roots):
                        self.fail('잠금을 얻지 않고 정리 구간에 진입함')

    def test_mismatched_anchor_id_stops_planning(self):
        self.release('dev', 'current', 'a')
        self.docker.refs[next(iter(self.docker.refs))] = 'sha256:' + 'e' * 64
        with self.assertRaisesRegex(ValueError, '불일치'):
            subject.make_plan(self.roots, self.docker)

    def test_permission_failure_stops_before_any_directory_is_deleted(self):
        apps = [self.app(number)[0] for number in range(1, 5)]
        (self.roots.public / 'current').symlink_to(apps[-1], target_is_directory=True)
        plan = subject.make_plan(self.roots, self.docker)
        with patch.object(subject.os, 'access', return_value=False):
            with self.assertRaisesRegex(PermissionError, '쓰기 권한'):
                subject.apply_plan(plan, self.docker)
        self.assertTrue(all(path.exists() for path in apps))
        self.assertFalse(self.docker.removed)


if __name__ == '__main__':
    unittest.main()
