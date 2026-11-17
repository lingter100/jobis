"""합성 원문으로 환경별 키·실패 복구·원문 미저장 경계를 검증한다."""

import base64
import gzip
import hashlib
import os
from pathlib import Path
import secrets
import tempfile
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

import career_archive as archive
import career_promotion as files
import promote_database_with_files as paired
from database_snapshot import content_digest, digest

FILE = '10/12345678-1234-1234-1234-123456789abc.bin'
KEY = b's' * 32
OTHER_KEY = b't' * 32


def sealed(root, key=KEY, body=b'synthetic private attachment'):
    nonce = secrets.token_bytes(12)
    path = root / FILE
    path.parent.mkdir(mode=0o700, exist_ok=True)
    path.write_bytes(archive.HEADER + nonce + AESGCM(key).encrypt(nonce, body, archive.HEADER))
    return {'path': FILE, 'plaintext_bytes': len(body), 'plaintext_sha256': hashlib.sha256(body).hexdigest()}


class FilePromotionTests(unittest.TestCase):
    def setUp(self):
        owner = patch.object(files.os, 'chown')
        owner.start()
        self.addCleanup(owner.stop)
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source, self.destination = self.root / 'source', self.root / 'destination'
        self.source.mkdir()
        self.destination.mkdir()
        self.reference = sealed(self.source)

    def test_different_keys_preserve_plaintext_and_source_ciphertext(self):
        before = (self.source / FILE).read_bytes()
        report = files.reencrypt(self.source, self.destination, KEY, OTHER_KEY, [self.reference])
        self.assertEqual(report['files'], 1)
        self.assertNotEqual((self.destination / FILE).read_bytes(), before)
        self.assertEqual((self.source / FILE).read_bytes(), before)
        self.assertEqual(files.verify_plaintext(self.destination, OTHER_KEY, [self.reference]), report)
        with self.assertRaises(ValueError): files.verify_plaintext(self.destination, KEY, [self.reference])
        for root in (self.source, self.destination):
            self.assertNotIn(b'synthetic private attachment', (root / FILE).read_bytes())

    def test_wrong_source_key_does_not_write_destination(self):
        with self.assertRaises(ValueError): files.reencrypt(self.source, self.destination, OTHER_KEY, KEY, [self.reference])
        self.assertEqual(list(self.destination.iterdir()), [])

    def test_tampered_ciphertext_is_rejected(self):
        path = self.source / FILE
        payload = bytearray(path.read_bytes())
        payload[-1] ^= 1
        path.write_bytes(payload)
        with self.assertRaises(ValueError): files.verify_plaintext(self.source, KEY, [self.reference])

    def test_missing_or_wrong_database_reference_is_rejected(self):
        for reference in (dict(self.reference, path=FILE.replace('10/', '11/')),
                          dict(self.reference, plaintext_sha256='0' * 64),
                          dict(self.reference, plaintext_bytes=999)):
            with self.subTest(reference=reference):
                with self.assertRaises(ValueError): files.verify_plaintext(self.source, KEY, [reference])

    def test_duplicate_versions_can_reference_same_file(self):
        report = files.reencrypt(self.source, self.destination, KEY, OTHER_KEY, [self.reference] * 2)
        self.assertEqual(report['files'], 1)
        self.assertEqual(report['references'], 2)

    def test_upload_in_progress_is_rejected(self):
        (self.source / '.staging').mkdir()
        (self.source / '.staging' / 'pending').write_bytes(b'ciphertext')
        with self.assertRaises(ValueError): files.checked_entries(self.source)

    def test_symlink_destination_never_touched(self):
        self.destination.rmdir()
        self.destination.symlink_to(self.source, target_is_directory=True)
        with self.assertRaises(ValueError): files.reencrypt(self.source, self.destination, KEY, OTHER_KEY, [self.reference])

    def test_partial_file_install_can_restore_old_archive(self):
        old = sealed(self.destination, OTHER_KEY, b'old ciphertext backup')
        backup = self.root / 'backup'
        files.snapshot_restore(self.destination, self.root / 'before.tar.gz', backup)
        with patch.object(files.os, 'fsync', side_effect=OSError('simulated disk failure')):
            with self.assertRaises(OSError): files.replace_files(self.destination, self.source)
        self.assertEqual(files.checked_entries(self.destination), [])
        files.replace_files(self.destination, backup)
        self.assertEqual(files.verify_plaintext(self.destination, OTHER_KEY, [old])['files'], 1)

    def test_key_shape_is_checked_without_returning_value(self):
        for value in ('private-invalid-key', base64.b64encode(b'short').decode(), None):
            with self.subTest(value=value):
                with self.assertRaises(ValueError) as error: files.decode_key(value)
                self.assertNotIn('private-invalid-key', str(error.exception))


class FakeDatabase:
    def __init__(self, values, payload, rows):
        self.values, self.payload, self.rows = values, payload, rows
        self.replace_calls = 0

    def inspect(self): return ['test_table']
    def query(self, sql): return str(self.rows)
    def cancel_clients(self): pass

    def dump(self, path):
        with Path(path).open('xb') as raw, gzip.GzipFile(fileobj=raw, mode='wb', mtime=0) as stream:
            stream.write(self.payload)
        return digest(path)

    def replace(self, path):
        self.replace_calls += 1
        with gzip.open(path, 'rb') as source: self.payload = source.read()
        self.rows = 2 if self.payload == b'source SQL' else 3

    def verify(self, snapshot, output):
        self.dump(output)
        if content_digest(output) != content_digest(snapshot): raise RuntimeError('different SQL')


class PairedPromotionTests(unittest.TestCase):
    def setUp(self):
        owner = patch.object(files.os, 'chown')
        owner.start()
        self.addCleanup(owner.stop)
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.env_root = self.root / 'env'
        self.env_root.mkdir()
        self.source_files, self.target_files = self.root / 'dev-files', self.root / 'prod-files'
        self.source_files.mkdir()
        self.target_files.mkdir()
        self.source_ref = sealed(self.source_files)
        self.target_ref = sealed(self.target_files, OTHER_KEY, b'old target attachment')
        self.old_ciphertext = (self.target_files / FILE).read_bytes()
        pii = {'PII_ENCRYPTION_KEY': base64.b64encode(b'e' * 32).decode(),
               'PII_HASH_KEY': base64.b64encode(b'h' * 32).decode(), 'MYSQL_DATABASE': 'db'}
        self.source = FakeDatabase(dict(pii, MYSQL_HOST='dev', CAREER_STORAGE_ENCRYPTION_KEY=base64.b64encode(KEY).decode()), b'source SQL', 2)
        self.target = FakeDatabase(dict(pii, MYSQL_HOST='prod', CAREER_STORAGE_ENCRYPTION_KEY=base64.b64encode(OTHER_KEY).decode()), b'old target SQL', 3)
        for name, database in (('dev.env', self.source), ('prod.env', self.target)):
            (self.env_root / name).write_text(''.join(k+'='+v+'\n' for k, v in database.values.items()))
        self.old_env = (self.env_root / 'prod.env').read_bytes()
        self.dev, self.old, self.new = (self.root / n for n in ('dev-release', 'old-release', 'new-release'))
        self.new.mkdir()
        patches = {
            'STATE': self.root, 'ENV_ROOT': self.env_root,
            'Database': lambda path: self.source if Path(path).name == 'dev.env' else self.target,
            'inventory': lambda db: [self.source_ref] if db.payload == b'source SQL' else [self.target_ref],
            'stop_timers': lambda: [], 'rehearse': unittest.mock.MagicMock(), 'emit': unittest.mock.MagicMock(),
            'verify_revision': unittest.mock.MagicMock(),
        }
        for name, value in patches.items():
            p = patch.object(paired, name, value)
            p.start()
            self.addCleanup(p.stop)
        for name in ('pause', 'start', 'shell'):
            p = patch.object(paired.promotion, name)
            p.start()
            self.addCleanup(p.stop)
        p = patch.object(paired.promotion, 'current', side_effect=lambda env: self.dev if env == 'dev' else self.old)
        p.start()
        self.addCleanup(p.stop)
        p = patch.object(paired.signal, 'signal')
        p.start()
        self.addCleanup(p.stop)

    def exchange(self):
        return paired.exchange('c' * 40, self.new, self.source_files, self.target_files)

    def status(self):
        import json
        return json.loads((self.new / 'database-promotion.json').read_text())['status']

    def assert_restored(self):
        self.assertEqual(self.target.payload, b'old target SQL')
        self.assertEqual((self.target_files / FILE).read_bytes(), self.old_ciphertext)
        self.assertEqual((self.env_root / 'prod.env').read_bytes(), self.old_env)

    def test_success_requires_both_sql_rehearsals_and_exact_content(self):
        report = self.exchange()
        self.assertEqual(report['status'], 'complete')
        self.assertEqual(paired.rehearse.call_count, 2)
        self.assertEqual(self.target.payload, self.source.payload)
        self.assertEqual(report['source_counts'], report['target_counts'])
        self.assertEqual(files.verify_plaintext(self.target_files, OTHER_KEY, [self.source_ref]), report['attachments'])
        self.assertNotEqual((self.target_files / FILE).read_bytes(), (self.source_files / FILE).read_bytes())

    def test_wrong_key_prevents_target_changes(self):
        self.source.values['CAREER_STORAGE_ENCRYPTION_KEY'] = base64.b64encode(b'x' * 32).decode()
        with self.assertRaises(ValueError): self.exchange()
        self.assert_restored()
        self.assertEqual(self.status(), 'not_applied')

    def test_missing_production_key_is_generated_only_for_empty_old_storage(self):
        import json
        (self.target_files / FILE).unlink()
        self.target.values.pop('CAREER_STORAGE_ENCRYPTION_KEY')
        (self.env_root / 'prod.env').write_text(''.join(k+'='+v+'\n' for k, v in self.target.values.items()))
        original_inventory = paired.inventory
        def inventory(db):
            if db is self.target and db.payload == b'old target SQL': return []
            return original_inventory(db)
        with patch.object(paired, 'inventory', side_effect=inventory): report = self.exchange()
        configured = paired.read_env(self.env_root / 'prod.env')['CAREER_STORAGE_ENCRYPTION_KEY']
        new_key = files.decode_key(configured)
        self.assertNotEqual(new_key, KEY)
        self.assertEqual(files.verify_plaintext(self.target_files, new_key, [self.source_ref]), report['attachments'])
        self.assertNotIn(configured, json.dumps(report))

    def test_missing_production_key_with_existing_files_stops_before_replacement(self):
        self.target.values.pop('CAREER_STORAGE_ENCRYPTION_KEY')
        with self.assertRaises(ValueError): self.exchange()
        self.assert_restored()

    def test_file_change_during_preparation_is_detected_before_overwrite(self):
        original = files.reencrypt
        def reencrypt(*args):
            report = original(*args)
            sealed(self.source_files, KEY, b'changed after backup')
            return report
        with patch.object(files, 'reencrypt', side_effect=reencrypt):
            with self.assertRaises(RuntimeError): self.exchange()
        self.assert_restored()
        self.assertEqual(self.target.replace_calls, 0)

    def test_backup_rehearsal_failure_never_replaces_target(self):
        paired.rehearse.side_effect = [None, RuntimeError('invalid backup')]
        with self.assertRaises(RuntimeError): self.exchange()
        self.assert_restored()
        self.assertEqual(self.target.replace_calls, 0)

    def test_partial_database_import_restores_sql_files_and_env(self):
        original = self.target.replace
        def replace(path):
            if Path(path).name == 'source.sql.gz':
                self.target.payload = b'partial import'
                raise RuntimeError('partial import')
            original(path)
        with patch.object(self.target, 'replace', side_effect=replace):
            with self.assertRaises(RuntimeError): self.exchange()
        self.assert_restored()
        self.assertEqual(self.status(), 'rolled_back')

    def test_partial_file_install_restores_paired_target(self):
        original = files.replace_files
        def replace(root, restored):
            original(root, restored)
            if Path(restored).name == 'prepared-files': raise RuntimeError('after file install')
        with patch.object(files, 'replace_files', side_effect=replace):
            with self.assertRaises(RuntimeError): self.exchange()
        self.assert_restored()

    def test_unhealthy_application_restores_previous_target(self):
        paired.promotion.start.side_effect = [RuntimeError('unhealthy'), None, None]
        with self.assertRaises(RuntimeError): self.exchange()
        self.assert_restored()
        self.assertEqual(self.status(), 'rolled_back')

    def test_source_change_during_migration_rolls_back_target(self):
        with patch.object(self.source, 'verify', side_effect=RuntimeError('concurrent source write')):
            with self.assertRaises(RuntimeError): self.exchange()
        self.assert_restored()

    def test_interruption_after_import_rolls_back_target(self):
        original = self.source.verify
        def verify(snapshot, output):
            if Path(output).name == 'source-final-verified.sql.gz': raise InterruptedError('cancelled')
            return original(snapshot, output)
        with patch.object(self.source, 'verify', side_effect=verify):
            with self.assertRaises(InterruptedError): self.exchange()
        self.assert_restored()

    def test_recovery_failure_keeps_production_closed(self):
        with patch.object(self.target, 'replace', side_effect=RuntimeError('SQL unavailable')):
            with self.assertRaises(RuntimeError): self.exchange()
        self.assertEqual(self.status(), 'recovery_failed')
        paired.promotion.start.assert_called_once_with('dev', self.dev)

    def test_personal_key_mismatch_is_rejected_before_pause(self):
        self.target.values['PII_ENCRYPTION_KEY'] = base64.b64encode(b'x' * 32).decode()
        with self.assertRaises(ValueError): self.exchange()
        paired.promotion.pause.assert_not_called()
        self.assert_restored()


class PreflightTests(unittest.TestCase):
    def test_different_tree_is_rejected(self):
        with patch.object(paired, 'run', side_effect=[b'one', b'two']):
            with self.assertRaises(ValueError): paired.verify_revision('a' * 40, Path('b' * 40))

    def test_stopped_failed_collector_does_not_block_approved_copy(self):
        with patch.object(paired, 'run', return_value=b'failed'), \
                patch.object(paired.subprocess, 'run', return_value=unittest.mock.Mock(returncode=0)):
            self.assertEqual(paired.stop_timers(), list(paired.TIMERS))

    def test_running_collector_is_rejected_before_stopping_timers(self):
        with patch.object(paired, 'run', return_value=b'active') as command:
            with self.assertRaises(RuntimeError): paired.stop_timers()
            self.assertEqual(command.call_count, 1)

    def test_wrong_volume_environment_is_rejected(self):
        import json
        metadata = [{'Name': 'jobis-prod_career-files', 'Driver': 'local', 'Mountpoint': '/var/lib/docker/volumes/jobis-prod_career-files/_data',
                     'Labels': {'jobis.storage': 'career', 'jobis.environment': 'dev'}}]
        with patch.object(paired, 'run', side_effect=[json.dumps(metadata).encode(), b'/var/lib/docker']):
            with self.assertRaises(ValueError): paired.volume_root('prod')


if __name__ == '__main__':
    unittest.main()
