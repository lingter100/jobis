import asyncio
import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from app.ai import web_action_compact as compact
from app.ai import web_action_formatter as formatter
from app.ai.web_action_protocol import Observation, messages
from app.ai.web_action_service import Backend, configured_backend, configured_material_backend, propose
from modeling.form_agent.web_action_format_binding import prove


class ActionFormatterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.observation = {'schema_version': 'web-action.model-observation.v3',
                            'goal': '승인된 원문 입력', 'history': [], 'elements': [
                                {'ref': 'e0', 'tag': 'input', 'role': '', 'name': '이름',
                                 'type': 'text', 'valuePresent': None}]}
        self.source = self.root/'dev.jsonl'
        row = {'split': 'dev', 'observation': self.observation,
               'messages': compact.messages(self.observation)}
        self.source.write_text(json.dumps(row, ensure_ascii=False)+'\n', encoding='utf-8')
        self.out = self.root/'proof'
        result = prove(self.source, hashlib.sha256(self.source.read_bytes()).hexdigest(), 'model-epoch-1', self.out)
        self.env = {'WEB_ACTION_MODEL_FORMAT': 'v4', 'WEB_ACTION_FORMAT_MANIFEST': str(self.out/'binding.json'),
                    'WEB_ACTION_FORMAT_MANIFEST_SHA256': result['manifest_sha256']}

    def test_default_keeps_existing_v3_and_legacy_messages(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(formatter.messages_for_model('another-model', self.observation), messages(self.observation))
            legacy = {key: value for key, value in self.observation.items() if key != 'schema_version'}
            self.assertEqual(formatter.messages_for_model('another-model', legacy), messages(legacy))

    def test_exact_model_binding_and_evidence_are_required(self):
        with patch.dict(os.environ, self.env, clear=True):
            self.assertEqual(formatter.messages_for_model('model-epoch-1', self.observation),
                             compact.messages(self.observation))
            with self.assertRaises(formatter.FormatterUnavailable):
                formatter.messages_for_model('model-epoch-2', self.observation)
            (self.out/'parity.json').write_text('{}', encoding='utf-8')
            with self.assertRaises(formatter.FormatterUnavailable):
                formatter.messages_for_model('model-epoch-1', self.observation)

    def test_separate_action_backend_requires_its_own_exact_v4_evidence(self):
        env = {**self.env, 'WEB_ACTION_MODEL_ENDPOINT': 'http://127.0.0.1:8894/v1',
               'WEB_ACTION_MODEL': 'action-only', 'WEB_ACTION_MODEL_REF': 'model-epoch-1',
               'MATERIAL_MATCH_ENDPOINT': 'http://127.0.0.1:8893/v1',
               'MATERIAL_MATCH_MODEL': 'material-only', 'MATERIAL_MATCH_MODEL_REF': 'old-material'}
        with patch.dict(os.environ, env, clear=True):
            self.assertEqual(configured_backend().model_ref, 'model-epoch-1')
            self.assertEqual(configured_material_backend().model_ref, 'old-material')
        with patch.dict(os.environ, {**env, 'WEB_ACTION_MODEL_REF': 'model-epoch-2'}, clear=True):
            with self.assertRaises(formatter.FormatterUnavailable):
                configured_backend()
            self.assertEqual(configured_material_backend().model_ref, 'old-material')

    def test_source_code_change_invalidates_previous_binding(self):
        with patch.dict(os.environ, self.env, clear=True), patch.object(
                formatter, 'formatter_sha256', return_value='a'*64), self.assertRaises(formatter.FormatterUnavailable):
            formatter.configured_format('model-epoch-1')

    def test_manifest_hash_and_unknown_format_fail_closed(self):
        for update in ({'WEB_ACTION_FORMAT_MANIFEST_SHA256': '0'*64}, {'WEB_ACTION_MODEL_FORMAT': 'v5'}):
            with patch.dict(os.environ, {**self.env, **update}, clear=True), self.assertRaises(formatter.FormatterUnavailable):
                formatter.configured_format('model-epoch-1')

    def test_legacy_observation_is_not_silently_promoted_for_v4(self):
        with patch.dict(os.environ, self.env, clear=True):
            legacy = {key: value for key, value in self.observation.items() if key != 'schema_version'}
            with self.assertRaises(formatter.FormatterUnavailable):
                formatter.messages_for_model('model-epoch-1', legacy)

    def test_invalid_roundtrip_observation_is_a_pre_model_failure(self):
        invalid = {**self.observation, 'elements': self.observation['elements'] * 2}
        with patch.dict(os.environ, self.env, clear=True), self.assertRaises(formatter.FormatterUnavailable):
            formatter.messages_for_model('model-epoch-1', invalid)

    def test_same_v4_bytes_reach_tokenizer_and_generation_but_validation_uses_v3_refs(self):
        calls = []

        def respond(request):
            calls.append((request.url.path, json.loads(request.content)))
            if request.url.path == '/tokenize':
                return httpx.Response(200, json={'count': 100, 'max_model_len': 8192})
            return httpx.Response(200, json={'choices': [{'finish_reason': 'stop', 'message': {
                'content': '{"action":"fill","element_ref":"e0"}'}}]})

        async def run():
            async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
                return await propose(client, Backend('http://127.0.0.1:8893/v1', 'test', 'model-epoch-1'),
                                     Observation.model_validate(self.observation))

        with patch.dict(os.environ, self.env, clear=True):
            self.assertEqual(asyncio.run(run()), {'action': 'fill', 'element_ref': 'e0'})
        self.assertEqual([path for path, _ in calls], ['/tokenize', '/v1/chat/completions'])
        self.assertEqual(calls[0][1]['messages'], calls[1][1]['messages'])
        self.assertEqual(calls[0][1]['messages'], compact.messages(self.observation))

    def test_mismatch_never_calls_tokenizer_or_generation(self):
        calls = []

        async def run():
            async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: calls.append(request))) as client:
                await propose(client, Backend('http://127.0.0.1:8893/v1', 'test', 'wrong-model'),
                              Observation.model_validate(self.observation))

        with patch.dict(os.environ, self.env, clear=True), self.assertRaises(formatter.FormatterUnavailable):
            asyncio.run(run())
        self.assertEqual(calls, [])


if __name__ == '__main__':
    unittest.main()
