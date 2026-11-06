import json
import unittest
from pathlib import Path

from modeling.form_agent.file_purpose import file_purpose_evidence, language_evidence_status, validate_file_purpose


class FilePurposeParityTest(unittest.TestCase):
    def test_other_language_evidence_never_relabels_registered_category(self):
        fixtures = json.loads((Path(__file__).parent/'fixtures/web_action_file_purpose_cases.json').read_text(encoding='utf-8'))
        for case in fixtures:
            with self.subTest(field=case['field'], title=case['title']):
                item = {'purpose': case['purpose'], 'label': case['title'], 'filename': case.get('filename')}
                original = dict(item)
                self.assertEqual(case['status'], language_evidence_status(case['field']))
                proof = file_purpose_evidence(item)
                self.assertEqual(case['purpose'], proof['original_purpose'])
                self.assertEqual(case['derived'], proof['derived_purpose'].upper() if proof['derived_purpose'] else None)
                if case['allowed']:
                    validate_file_purpose({'label': case['field']}, item)
                else:
                    with self.assertRaises(ValueError):
                        validate_file_purpose({'label': case['field']}, item)
                self.assertEqual(original, item)


if __name__ == '__main__':
    unittest.main()
