"""WAL 스냅샷·파일 경계·부분 설치와 서비스 실패 복구의 합성 검증."""

from contextlib import ExitStack, closing
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

import collector_promotion as promotion


class PromotionTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='jobis-collector-test-')
        self.root = Path(self.temporary.name)
        self.source = self.root / 'source'
        self.target = self.root / 'target'
        for root, count in ((self.source, 3), (self.target, 1)):
            root.mkdir()
            with closing(sqlite3.connect(root / 'jobs.db')) as con:
                con.execute('CREATE TABLE postings (id INTEGER PRIMARY KEY, raw BLOB)')
                con.executemany('INSERT INTO postings VALUES (?, ?)', [(i, b'\x00\xff') for i in range(count)])
                con.execute('CREATE TABLE posting_analysis (posting_id INTEGER PRIMARY KEY, label TEXT)')
                con.execute("INSERT INTO posting_analysis VALUES (0, '합성 분석')")
                con.commit()
            (root / 'image_cache').mkdir()
            (root / 'image_cache' / 'public.png').write_bytes(bytes([count]))
            (root / 'models').mkdir()
            (root / 'models' / 'model.bin').write_bytes(b'model')

    def tearDown(self):
        self.temporary.cleanup()

    def test_wal_only_rows_and_blobs_survive_backup_and_restore(self):
        with closing(sqlite3.connect(self.source / 'jobs.db')) as writer:
            writer.execute('PRAGMA journal_mode=WAL')
            writer.execute('INSERT INTO postings VALUES (20, ?)', (b'WAL row',))
            writer.commit()
            writer.execute('BEGIN IMMEDIATE')
            source = promotion.snapshot(self.source, self.root / 'backup')
            restored = promotion.snapshot(self.root / 'backup', self.root / 'restored')
            self.assertEqual(source, restored)
            self.assertEqual(source['database']['tables']['postings'], 4)
            writer.rollback()

    def test_public_symlink_and_escaping_model_link_are_rejected(self):
        (self.source / 'image_cache' / 'secret').symlink_to(self.target / 'jobs.db')
        with self.assertRaises(ValueError):
            promotion.snapshot(self.source, self.root / 'bad')
        (self.source / 'models' / 'escape').symlink_to(self.target / 'jobs.db')
        with self.assertRaises(ValueError):
            promotion.tree_manifest(self.source / 'models', model_links=True)

    def test_corrupted_restored_asset_is_detected(self):
        before = promotion.snapshot(self.source, self.root / 'backup')
        promotion.snapshot(self.root / 'backup', self.root / 'restored')
        (self.root / 'restored/image_cache/public.png').write_bytes(b'changed')
        self.assertNotEqual(before, promotion.payload_manifest(self.root / 'restored'))

    def test_partial_install_restores_original_and_keeps_local_state(self):
        local = self.target / 'collector_operations'
        local.mkdir()
        (local / 'owner.json').write_text('environment-local')
        (self.source / 'recommend_central_facts.json').write_text('{}')
        before = promotion.payload_manifest(self.target)
        names = [name for name in promotion.PAYLOAD + promotion.SIDECARS if (self.target / name).exists()]
        promotion.snapshot(self.source, self.root / 'prepared')
        replace = Path.replace

        def fail_second(source, target):
            if source == self.root / 'prepared/image_cache':
                raise OSError('합성 부분 설치 실패')
            return replace(source, target)

        with patch.object(Path, 'replace', fail_second):
            with self.assertRaises(OSError):
                promotion.apply_payload(self.target, self.root / 'prepared', self.root / 'parked')
        promotion.restore_parked(self.target, self.root / 'parked', self.root / 'failed', names)
        self.assertEqual(before, promotion.payload_manifest(self.target))
        self.assertEqual((local / 'owner.json').read_text(), 'environment-local')

    def environment(self, health):
        state = self.root / 'state'
        for env, revision in (('dev', 'a' * 40), ('prod', 'b' * 40)):
            release = state / env / 'releases' / revision
            release.mkdir(parents=True)
            (state / env / 'current').symlink_to(release)
        calls = []

        def run(args):
            calls.append(args)
            if args[:2] == ['docker', 'inspect']:
                return json.dumps([{
                    'Name': name, 'State': {'Running': True},
                    'Config': {'Labels': {'com.docker.compose.project': 'jobis-' + name.split('-')[1],
                                          'com.docker.compose.service': name.split('-')[2]}},
                    'Mounts': [{'Name': 'jobis-' + name.split('-')[1] + '_ai-data', 'Destination': '/app/data'}]
                } for name in promotion.CONTAINERS])
            return ''

        stack = ExitStack()
        stack.enter_context(patch.object(promotion, 'STATE', state))
        stack.enter_context(patch.object(promotion, 'volume_root', lambda env: self.source if env == 'dev' else self.target))
        stack.enter_context(patch.object(promotion, 'run', run))
        stack.enter_context(patch.object(promotion, 'service_state', lambda name: 'active' if name.endswith('.timer') else 'inactive'))
        stack.enter_context(patch.object(promotion, 'verify_health', health))
        return stack, state, calls

    def test_service_failure_restores_db_files_and_timers(self):
        before = promotion.payload_manifest(self.target)
        attempts = []

        def health(env, revision):
            attempts.append(env)
            if len(attempts) == 1:
                raise RuntimeError('합성 서비스 실패')

        stack, state, calls = self.environment(health)
        with stack, self.assertRaises(RuntimeError):
            promotion.promote('a' * 40, 'b' * 40)
        self.assertEqual(before, promotion.payload_manifest(self.target))
        journal = json.loads(next((state / 'prod/collector-promotions').glob('*/journal.json')).read_text())
        self.assertEqual(journal['status'], 'rolled_back')
        for timer in promotion.TIMERS:
            self.assertIn(['systemctl', 'start', timer], calls)

    def test_success_copies_full_data_but_not_collector_owner(self):
        (self.source / 'collector_operations').mkdir()
        (self.source / 'collector_operations/owner.json').write_text('source-only')
        before = promotion.payload_manifest(self.source)
        stack, state, calls = self.environment(lambda env, revision: None)
        with stack:
            promotion.promote('a' * 40, 'b' * 40)
        self.assertEqual(before, promotion.payload_manifest(self.target))
        self.assertFalse((self.target / 'collector_operations').exists())
        journal = json.loads(next((state / 'prod/collector-promotions').glob('*/journal.json')).read_text())
        self.assertEqual(journal['status'], 'complete')


if __name__ == '__main__':
    unittest.main()
