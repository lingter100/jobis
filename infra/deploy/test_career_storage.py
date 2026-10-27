"""가상 첨부 파일만 사용하여 보관·복원·환경 복제 차단을 검증한다."""

import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import career_archive as archive
import career_storage as storage


FILE = '10/12345678-1234-1234-1234-123456789abc.bin'
PAYLOAD = b'JOBISCM1' + b'n' * 12 + b'encrypted-test' + b't' * 16
IMAGE = 'sha256:' + 'a' * 64


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.source, self.destination = self.root / 'source', self.root / 'destination'
        self.source.mkdir()
        self.destination.mkdir()

    def add_file(self, name=FILE, payload=PAYLOAD):
        path = self.source / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(payload)
        return path

    def snapshot(self):
        data = io.BytesIO()
        manifest = archive.snapshot(self.source, data)
        data.seek(0)
        return data, manifest

    def crafted(self, files, members):
        data = io.BytesIO()
        with tarfile.open(fileobj=data, mode='w:gz') as output:
            payload = json.dumps({'format': 1, 'ciphertext': True, 'files': files}).encode()
            info = tarfile.TarInfo(archive.MANIFEST)
            info.size = len(payload)
            output.addfile(info, io.BytesIO(payload))
            for info, body in members:
                output.addfile(info, io.BytesIO(body))
        data.seek(0)
        return data

    def entry(self, name=FILE, payload=PAYLOAD):
        info = tarfile.TarInfo(name)
        info.size = len(payload)
        return info, payload

    def record(self, name=FILE, payload=PAYLOAD):
        return {'path': name, 'bytes': len(payload), 'sha256': hashlib.sha256(payload).hexdigest()}

    def test_roundtrip_preserves_exact_encrypted_bytes_and_hashes(self):
        self.add_file()
        data, before = self.snapshot()
        after = archive.restore(data, self.destination)
        self.assertEqual(before, after)
        self.assertEqual((self.destination / FILE).read_bytes(), PAYLOAD)
        if os.name != 'nt':
            self.assertEqual((self.destination / FILE).stat().st_mode & 0o777, 0o600)
            self.assertEqual(self.destination.stat().st_mode & 0o777, 0o700)

    def test_empty_initial_volume_restores(self):
        data, manifest = self.snapshot()
        self.assertEqual(archive.restore(data, self.destination), manifest)
        self.assertEqual(manifest['files'], [])

    def test_pending_staging_files_are_not_published_into_backup(self):
        self.add_file('.staging/unfinished.upload')
        data, manifest = self.snapshot()
        self.assertEqual(manifest['files'], [])
        archive.restore(data, self.destination)
        self.assertEqual(list(self.destination.iterdir()), [])

    def test_unknown_storage_name_rejected(self):
        self.add_file('10/user-photo.jpg')
        with self.assertRaises(ValueError): self.snapshot()

    def test_plaintext_or_truncated_storage_is_not_labelled_ciphertext_backup(self):
        for payload in (b'%PDF-1.7 plaintext', b'JOBISCM1short'):
            with self.subTest(payload=payload):
                self.add_file(payload=payload)
                with self.assertRaises(ValueError): self.snapshot()

    def test_hardlinked_source_rejected(self):
        first = self.add_file()
        os.link(first, self.root / 'hardlink')
        with self.assertRaises(ValueError): self.snapshot()

    @unittest.skipIf(os.name == 'nt', 'Windows symlink 권한에 의존하지 않는 Linux 검증')
    def test_symlinked_source_rejected(self):
        external = self.root / 'external'
        external.write_bytes(PAYLOAD)
        target = self.source / FILE
        target.parent.mkdir()
        target.symlink_to(external)
        with self.assertRaises(ValueError): self.snapshot()

    def test_existing_target_never_overwritten(self):
        existing = self.destination / 'protected'
        existing.write_text('keep')
        data, _ = self.snapshot()
        with self.assertRaises(ValueError): archive.restore(data, self.destination)
        self.assertEqual(existing.read_text(), 'keep')

    def test_paths_cannot_escape_restore_root(self):
        for name in ('../escape', '/absolute', '10/../escape.bin', '10\\escape.bin'):
            with self.subTest(name=name):
                data = self.crafted([self.record(name)], [self.entry(name)])
                with self.assertRaises(ValueError): archive.restore(data, self.destination)
        self.assertFalse((self.root / 'escape').exists())

    def test_duplicate_archive_member_rejected(self):
        data = self.crafted([self.record()], [self.entry(), self.entry()])
        with self.assertRaises(ValueError): archive.restore(data, self.destination)

    def test_duplicate_manifest_member_rejected(self):
        data = self.crafted([self.record(), self.record()], [self.entry()])
        with self.assertRaises(ValueError): archive.restore(data, self.destination)

    def test_archive_link_rejected(self):
        info, body = self.entry()
        info.type = tarfile.SYMTYPE
        info.linkname = '/etc/passwd'
        info.size = 0
        data = self.crafted([self.record()], [(info, b'')])
        with self.assertRaises(ValueError): archive.restore(data, self.destination)

    def test_missing_file_rejected(self):
        data = self.crafted([self.record()], [])
        with self.assertRaises(ValueError): archive.restore(data, self.destination)

    def test_tampered_content_rejected(self):
        data = self.crafted([self.record()], [self.entry(payload=b'x' * len(PAYLOAD))])
        with self.assertRaises(ValueError): archive.restore(data, self.destination)

    def test_undeclared_member_rejected(self):
        data = self.crafted([], [self.entry()])
        with self.assertRaises(ValueError): archive.restore(data, self.destination)

    def test_oversized_manifest_member_rejected_before_writing(self):
        record = self.record()
        record['bytes'] = archive.MAX_FILE_BYTES + 1
        data = self.crafted([record], [])
        with self.assertRaises(ValueError): archive.restore(data, self.destination)
        self.assertEqual(list(self.destination.iterdir()), [])

    def test_invalid_header_rejected(self):
        with self.assertRaises(tarfile.TarError): archive.restore(io.BytesIO(b'not gzip'), self.destination)


class StorageTests(unittest.TestCase):
    def test_environment_and_image_are_constrained(self):
        for environment in ('dev/../../prod', '', 'qa'):
            with self.assertRaises(ValueError): storage.volume_name(environment)
        self.assertEqual(storage.volume_name('dev'), 'jobis-dev_career-files')
        with self.assertRaises(ValueError): storage.image_reference('image:mutable')

    def test_reader_container_has_no_network_no_caps_readonly_source(self):
        command = storage.archive_command('jobis-dev_career-files', IMAGE, 'snapshot')
        self.assertIn('none', command)
        self.assertIn('ALL', command)
        self.assertIn('type=volume,src=jobis-dev_career-files,dst=/files,readonly', command)
        self.assertIn('10001:10001', command)

    def test_archive_command_passes_trusted_source_without_host_script_mount(self):
        command = storage.archive_command('jobis-dev_career-files', IMAGE, 'snapshot')
        self.assertEqual(command[-4], '-c')
        self.assertEqual(command[-3], storage.SCRIPT.read_text(encoding='utf-8'))
        self.assertEqual(command[-2:], ['snapshot', '/files'])
        self.assertFalse(any(value.startswith('type=bind,') for value in command))

    def test_restore_source_argument_leaves_stdin_available_for_archive(self):
        with tempfile.TemporaryDirectory() as temporary:
            source, destination = Path(temporary) / 'source', Path(temporary) / 'destination'
            (source / FILE).parent.mkdir(parents=True)
            (source / FILE).write_bytes(PAYLOAD)
            destination.mkdir()
            packed = io.BytesIO()
            archive.snapshot(source, packed)
            command = storage.archive_command('scratch-volume', IMAGE, 'restore', write=True)
            self.assertIn('-i', command)
            self.assertIn('type=volume,src=scratch-volume,dst=/files', command)
            # Docker 이후의 Python 인자를 그대로 실행하여 stdin 아카이브가 실제 복원되는지 확인한다.
            arguments = command[command.index(IMAGE) + 1:-1] + [str(destination)]
            result = subprocess.run([sys.executable, *arguments], input=packed.getvalue(), capture_output=True, check=True)
            self.assertTrue(json.loads(result.stdout)['verified'])
            self.assertEqual((destination / FILE).read_bytes(), PAYLOAD)

    def test_pre_migration_database_has_empty_inventory(self):
        database = MagicMock()
        database.query.return_value = '0'
        self.assertEqual(storage.inventory(database), [])

    def test_inventory_records_plaintext_hash_and_storage_path(self):
        database = MagicMock()
        database.query.side_effect = ['1', FILE + '\t12\t' + 'a' * 64]
        self.assertEqual(storage.inventory(database), [{'path': FILE, 'plaintext_bytes': 12, 'plaintext_sha256': 'a' * 64}])

    def test_database_paths_are_validated_before_backup(self):
        database = MagicMock()
        database.query.side_effect = ['1', '../escape\t12\t' + 'a' * 64]
        with self.assertRaises(ValueError): storage.inventory(database)

    def test_existing_volume_with_wrong_owner_label_is_rejected(self):
        with patch.object(storage, 'exists', return_value=True), \
             patch.object(storage, 'run', return_value=b'[{"Driver":"local","Labels":{}}]'), \
             patch.object(storage, 'initialize') as initialize:
            with self.assertRaises(ValueError): storage.prepare('dev', IMAGE)
            initialize.assert_not_called()

    def test_database_references_block_promotion_before_container_access(self):
        with patch.object(storage, 'inventory', return_value=[{}]), patch.object(storage, 'exists') as exists:
            with self.assertRaises(RuntimeError): storage.assert_promotion_safe(MagicMock(), 'dev', IMAGE)
            exists.assert_not_called()

    def test_orphan_ciphertext_also_blocks_database_only_promotion(self):
        with patch.object(storage, 'inventory', return_value=[]), patch.object(storage, 'exists', return_value=True), \
             patch.object(storage, 'run', return_value=b'/files/10/example.bin\n'):
            with self.assertRaises(RuntimeError): storage.assert_promotion_safe(MagicMock(), 'prod', IMAGE)

    def test_empty_schema_and_empty_volume_allow_existing_database_promotion(self):
        with patch.object(storage, 'inventory', return_value=[]), patch.object(storage, 'exists', return_value=True), \
             patch.object(storage, 'run', return_value=b''):
            storage.assert_promotion_safe(MagicMock(), 'prod', IMAGE)


class PairedBackupTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.sql = self.root / 'snapshot.sql.gz'
        self.sql.write_bytes(b'compressed-SQL-placeholder')
        self.source, self.restore = self.root / 'source', self.root / 'restore'
        self.source.mkdir()
        self.restore.mkdir()
        path = self.source / FILE
        path.parent.mkdir()
        path.write_bytes(PAYLOAD)
        self.reference = {'path': FILE, 'plaintext_bytes': len(PAYLOAD) - 36, 'plaintext_sha256': 'a' * 64}
        self.restored = False

    def execute(self, command, **kwargs):
        if command[-2] == 'snapshot':
            archive.snapshot(self.source, kwargs['stdout'])
            return SimpleNamespace(returncode=0)
        archive.restore(kwargs['stdin'], self.restore)
        self.restored = True
        return SimpleNamespace(returncode=0, stdout=b'{"files":1,"verified":true}')

    def backup(self, references=None):
        with patch.object(storage, 'Database'), \
             patch.object(storage, 'inventory', return_value=[self.reference] if references is None else references), \
             patch.object(storage, 'run', return_value=b'') as run, \
             patch.object(storage.subprocess, 'run', side_effect=self.execute):
            storage.backup('dev', IMAGE, 'test.env', self.sql)
            return run

    def test_success_records_both_archive_hashes_and_actual_restore(self):
        run = self.backup()
        manifest = json.loads(self.sql.with_suffix('.career.json').read_text())
        self.assertTrue(self.restored)
        self.assertEqual(manifest['sql_sha256'], storage.file_hash(self.sql))
        self.assertEqual(manifest['ciphertext_archive_sha256'], storage.file_hash(self.sql.with_suffix('.career.tar.gz')))
        self.assertEqual(manifest['references'], [self.reference])
        self.assertFalse(manifest['key_included'])
        self.assertFalse(manifest['independent_backup'])
        self.assertEqual(run.call_args.args[0][:3], ['docker', 'volume', 'rm'])

    def test_database_reference_without_ciphertext_blocks_deployment(self):
        missing = dict(self.reference, path=FILE.replace('10/', '11/'))
        with self.assertRaises(ValueError): self.backup([missing])
        self.assertFalse(self.sql.with_suffix('.career.json').exists())
        self.assertFalse(self.sql.with_suffix('.career.tar.incomplete').exists())

    def test_wrong_ciphertext_length_blocks_deployment(self):
        wrong = dict(self.reference, plaintext_bytes=12345)
        with self.assertRaises(ValueError): self.backup([wrong])
        self.assertFalse(self.sql.with_suffix('.career.json').exists())

    def test_preexisting_backup_never_overwritten(self):
        archive_path = self.sql.with_suffix('.career.tar.gz')
        archive_path.write_bytes(b'protected')
        with self.assertRaises(ValueError): self.backup()
        self.assertEqual(archive_path.read_bytes(), b'protected')


if __name__ == '__main__':
    unittest.main()
