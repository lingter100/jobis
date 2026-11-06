import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from modeling.form_agent import web_action_dev_candidates as audit
from modeling.form_agent.mind2web_actions import REVISION, compact_html, convert


def source_row(website, uid, html, target='1'):
    return {'website': website, 'action_uid': uid, 'task_id': 'task-'+uid,
            'source_revision': REVISION, 'source_split': 'train',
            'input': {'goal': 'Continue through the form', 'history': [], 'observation': {'html': html}},
            'target': {'node_id': target, 'operation': 'CLICK'}}


class DevCandidateTests(unittest.TestCase):
    def test_candidates_do_not_force_gold_and_estimate_is_not_filter(self):
        html = ''.join(f'<button backend_node_id="{n}">Choice {n}</button>' for n in range(35))
        row = source_row('aa', 'one', html, '34')
        elements, mapping = compact_html(html)
        _, small = audit.compare_observation(row, elements, mapping, 32)
        self.assertFalse(small['candidate_covered'])
        item, large = audit.compare_observation(row, elements, mapping, 64)
        self.assertTrue(large['candidate_covered'])
        self.assertFalse(item['training_ready'])
        row['input']['goal'] = 'Navigate safely. '*600
        _, long = audit.compare_observation(row, elements, mapping, 64)
        self.assertGreater(long['estimated_tokens_chars_div4'], 1536)
        self.assertTrue(long['draft_eligible'])

    def test_test_html_is_not_parsed_or_written_and_v2_is_preserved(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root/'source'
            source.mkdir()
            v2 = root/'fixed-v2'
            v2.mkdir()
            rows = [source_row('aa', 'train-one', '<button backend_node_id="1">Continue</button>'),
                    source_row('kayak', 'dev-one', '<button backend_node_id="1">Continue</button>'),
                    source_row('ebay', 'heldout-one', 'DO_NOT_PARSE_THIS_TEST_HTML')]
            raw = ''.join(json.dumps(row)+'\n' for row in rows).encode()
            path = source/'quarantine.jsonl'
            path.write_bytes(raw)
            digest = hashlib.sha256(raw).hexdigest()
            (source/'report.json').write_text(json.dumps({'output_sha256': digest}))
            proof = {'source_sha256': digest, 'source_revision': REVISION, 'splits': {}}
            originals = {}
            for split, row in zip(('train', 'dev'), rows):
                converted, error = convert(row)
                self.assertIsNone(error)
                value = (json.dumps(converted)+'\n').encode()
                originals[split] = value
                (v2/(split+'.jsonl')).write_bytes(value)
                proof['splits'][split] = {'sha256': hashlib.sha256(value).hexdigest()}
            (v2/'report.json').write_text(json.dumps(proof))
            def observed(html):
                self.assertNotIn('DO_NOT_PARSE_THIS_TEST_HTML', html)
                return compact_html(html)
            with patch.object(audit, 'compact_html', side_effect=observed) as parser:
                report = audit.build(path, v2, root/'draft')
            self.assertEqual(parser.call_count, 2)
            self.assertEqual(report['internal_test_rows_skipped'], 1)
            self.assertEqual(report['internal_test_html_parsed'], 0)
            self.assertFalse(report['fixed_test_opened'])
            self.assertFalse(any('test' in p.name for p in (root/'draft').rglob('*')))
            for split in ('train', 'dev'):
                self.assertEqual((v2/(split+'.jsonl')).read_bytes(), originals[split])
                self.assertEqual(report['v2_comparison'][split]['exact_k32_prompt_and_gold'], 1)
                for limit in audit.LIMITS:
                    self.assertEqual(report['results'][split][limit]['source_rows'], 1)


if __name__ == '__main__':
    unittest.main()
