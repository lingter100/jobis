import unittest

from modeling.form_agent.web_action_curriculum import definitions, render


class CurriculumDefinitionTests(unittest.TestCase):
    def test_existing_families_stay_in_one_split_without_test_templates(self):
        cases = definitions(8)
        self.assertEqual(len(cases), 94)
        self.assertEqual(len({case['id'] for case in cases}), len(cases))
        train = {case['family'] for case in cases if case['split'] == 'train'}
        dev = {case['family'] for case in cases if case['split'] == 'dev'}
        self.assertFalse(train & dev)
        self.assertEqual({case['split'] for case in cases}, {'train', 'dev'})
        self.assertNotIn('archive', train | dev)
        self.assertTrue(all(topic['split'] == 'train' for c in cases if c['mode'] == 'flow'
                            for topic in c['file_topics'].values()))

    def test_same_form_supports_conditional_files_and_final_stop_observation(self):
        cases = definitions(2)
        flow = next(c for c in cases if c['mode'] == 'flow' and c['provided_files'])
        page = render(flow)
        self.assertIn('id="proof"', page)
        self.assertIn('id="next"', page)
        self.assertIn('id="add"', page)
        self.assertIn('id="final">최종 제출', page)
        self.assertIn(flow['file_labels']['photo'], page)
        single = next(c for c in cases if c['mode'] == 'single')
        self.assertIn('id="final">최종 제출', render(single))
        self.assertEqual(sum(c.get('condition') == 'existing_conflict' for c in cases), 6)


if __name__ == '__main__':
    unittest.main()
