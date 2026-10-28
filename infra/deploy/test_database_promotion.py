"""실제 DB를 변경하지 않고 전체 교체 실패·재실행 경계를 시험한다."""

import importlib.util
import json
import gzip
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from database_snapshot import Database, identifier, content_digest

spec = importlib.util.spec_from_file_location('promotion', Path(__file__).with_name('promote-database.py'))
promotion = importlib.util.module_from_spec(spec)
spec.loader.exec_module(promotion)


class PromotionTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.dev = self.root / 'dev' / ('a' * 40)
        self.prod = self.root / 'prod' / ('b' * 40)
        self.new = self.root / 'prod' / ('c' * 40)
        self.source, self.target = MagicMock(), MagicMock()
        self.source.values = {'MYSQL_HOST': 'dev', 'MYSQL_DATABASE': 'app'}
        self.target.values = {'MYSQL_HOST': 'prod', 'MYSQL_DATABASE': 'app'}
        self.source.dump.return_value = 'source-hash'
        self.target.dump.return_value = 'backup-hash'
        patches = {
            'STATE': self.root, 'ENV_ROOT': self.root,
            'Database': MagicMock(side_effect=[self.source, self.target]),
            'current': MagicMock(side_effect=[self.dev, self.prod]),
            'pause': MagicMock(), 'start': MagicMock(), 'rehearse': MagicMock(),
            'shell': MagicMock(),
            'digest': MagicMock(return_value='backup-hash'),
            'assert_promotion_safe': MagicMock(),
            'release_api_image': MagicMock(return_value='sha256:' + 'a' * 64),
        }
        for name, replacement in patches.items():
            patcher = patch.object(promotion, name, replacement)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.signal = patch.object(promotion.signal, 'signal').start()
        self.addCleanup(patch.stopall)

    def exchange(self):
        return promotion.exchange('dev', 'prod', self.new, self.root / 'journal.json', 'c' * 40)

    def status(self):
        return json.loads((self.root / 'journal.json').read_text())['status']

    def test_success_requires_restore_rehearsal_and_two_hash_checks(self):
        self.exchange()
        self.assertEqual(promotion.rehearse.call_count, 2)
        self.assertEqual(self.target.verify.call_count, 2)
        self.target.replace.assert_called_once()
        self.assertEqual(self.status(), 'complete')
        self.assertEqual(promotion.assert_promotion_safe.call_count, 2)

    def test_source_attachments_block_database_only_promotion(self):
        promotion.assert_promotion_safe.side_effect = RuntimeError('attachments present')
        with self.assertRaises(RuntimeError): self.exchange()
        self.target.replace.assert_not_called()
        self.source.dump.assert_not_called()
        self.assertEqual(self.status(), 'not_applied')
        promotion.start.assert_called_once_with('dev', self.dev)

    def test_target_attachments_block_replacement_and_resume_both_environments(self):
        promotion.assert_promotion_safe.side_effect = [None, RuntimeError('attachments present')]
        with self.assertRaises(RuntimeError): self.exchange()
        self.target.replace.assert_not_called()
        self.target.dump.assert_not_called()
        self.assertEqual(self.status(), 'not_applied')
        promotion.start.assert_any_call('dev', self.dev)
        promotion.start.assert_any_call('prod', self.prod)

    def test_preflight_failure_does_not_touch_target(self):
        promotion.rehearse.side_effect = RuntimeError('incompatible')
        with self.assertRaises(RuntimeError): self.exchange()
        self.target.replace.assert_not_called()
        self.target.dump.assert_not_called()
        self.assertEqual(self.status(), 'not_applied')
        promotion.start.assert_called_once_with('dev', self.dev)

    def test_backup_restore_failure_blocks_replacement(self):
        promotion.rehearse.side_effect = [None, RuntimeError('bad backup')]
        with self.assertRaises(RuntimeError): self.exchange()
        self.target.replace.assert_not_called()
        self.assertEqual(self.status(), 'not_applied')

    def test_partial_import_failure_restores_backup_and_old_application(self):
        self.target.replace.side_effect = [RuntimeError('partial import'), None]
        with self.assertRaises(RuntimeError): self.exchange()
        self.assertEqual(self.target.replace.call_count, 2)
        self.assertEqual(self.target.replace.call_args.args[0].name, 'before.sql.gz')
        promotion.start.assert_any_call('prod', self.prod)
        self.assertEqual(self.status(), 'rolled_back')

    def test_hash_mismatch_restores_original_database(self):
        self.target.verify.side_effect = [RuntimeError('different data'), None]
        with self.assertRaises(RuntimeError): self.exchange()
        self.assertEqual(self.target.replace.call_count, 2)
        self.assertEqual(self.status(), 'rolled_back')

    def test_application_failure_restores_database_before_old_image(self):
        promotion.start.side_effect = [RuntimeError('new app unhealthy'), None, None]
        with self.assertRaises(RuntimeError): self.exchange()
        self.assertEqual(self.target.replace.call_count, 2)
        promotion.start.assert_any_call('prod', self.prod)
        self.assertEqual(self.status(), 'rolled_back')

    def test_restore_failure_does_not_start_production(self):
        self.target.replace.side_effect = [RuntimeError('import'), RuntimeError('restore')]
        with self.assertRaises(RuntimeError): self.exchange()
        self.assertEqual(self.status(), 'recovery_failed')
        promotion.start.assert_called_once_with('dev', self.dev)

    def test_cancellation_after_write_restores_backup(self):
        self.target.replace.side_effect = [InterruptedError('cancel'), None]
        with self.assertRaises(InterruptedError): self.exchange()
        self.assertEqual(self.status(), 'rolled_back')

    def test_same_database_is_rejected_before_mutation(self):
        self.target.values = dict(self.source.values)
        with self.assertRaises(RuntimeError): self.exchange()
        promotion.pause.assert_not_called()
        self.target.replace.assert_not_called()

    def test_wrong_development_revision_is_rejected(self):
        with patch.object(promotion, 'run', side_effect=[b'new-tree', b'old-tree']):
            with self.assertRaises(RuntimeError): promotion.verify_revision('c' * 40, self.dev)

    def test_unknown_objects_fail_closed(self):
        database = object.__new__(Database)
        database.query = MagicMock(return_value='view\tVIEW\t')
        with self.assertRaises(RuntimeError): database.inspect()

    def test_identifiers_are_escaped(self):
        self.assertEqual(identifier('a`b'), '`a``b`')

    def test_azure_charset_shorthand_is_equivalent_but_data_changes_are_not(self):
        original = self.root / 'original.gz'
        restored = self.root / 'restored.gz'
        with gzip.open(original, 'wb') as f:
            f.write(b'  `value` varchar(50) COLLATE utf8mb4_bin DEFAULT NULL,\nINSERT INTO `test` VALUES (1);\n')
        with gzip.open(restored, 'wb') as f:
            f.write(b'  `value` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,\nINSERT INTO `test` VALUES (1);\n')
        self.assertEqual(content_digest(original), content_digest(restored))
        with gzip.open(restored, 'ab') as f: f.write(b'INSERT INTO `test` VALUES (2);\n')
        self.assertNotEqual(content_digest(original), content_digest(restored))


class RedeployTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.revision = 'd' * 40
        self.release = self.root / 'prod' / 'releases' / self.revision
        self.release.mkdir(parents=True)
        (self.root / 'deploy.lock').touch()
        (self.root / 'database-seed.json').write_text('{"status":"complete"}')
        self.journal = self.release / 'database-promotion.json'
        patches = [patch.object(promotion, 'STATE', self.root),
                   patch.object(promotion.os, 'fstat', return_value=(self.root / 'deploy.lock').stat()),
                   patch.object(promotion.fcntl, 'flock'),
                   patch.object(promotion, 'current', return_value=self.release),
                   patch.object(promotion, 'start'), patch.object(promotion, 'exchange')]
        for patcher in patches:
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_successful_same_commit_does_not_replace_database(self):
        self.journal.write_text('{"status":"complete"}')
        promotion.deploy(self.revision, self.release)
        promotion.exchange.assert_not_called()
        promotion.start.assert_called_once_with('prod', self.release)

    def test_interrupted_write_blocks_another_replacement(self):
        self.journal.write_text('{"status":"replacing"}')
        with self.assertRaises(RuntimeError): promotion.deploy(self.revision, self.release)
        promotion.exchange.assert_not_called()
        promotion.start.assert_not_called()

    def test_previously_deployed_older_commit_is_rejected(self):
        self.journal.write_text('{"status":"complete"}')
        promotion.current.return_value = self.root / 'different-release'
        with self.assertRaises(RuntimeError): promotion.deploy(self.revision, self.release)
        promotion.exchange.assert_not_called()
        promotion.start.assert_not_called()

    def test_missing_initial_seed_blocks_production_copy(self):
        (self.root / 'database-seed.json').unlink()
        with self.assertRaises(RuntimeError): promotion.deploy(self.revision, self.release)
        promotion.exchange.assert_not_called()

    def test_incomplete_different_commit_also_blocks_database_replacement(self):
        older = self.release.parent / ('e' * 40)
        older.mkdir()
        (older / 'database-promotion.json').write_text('{"status":"recovery_failed"}')
        with self.assertRaises(RuntimeError): promotion.deploy(self.revision, self.release)
        promotion.exchange.assert_not_called()
        promotion.start.assert_not_called()


if __name__ == '__main__':
    unittest.main()
