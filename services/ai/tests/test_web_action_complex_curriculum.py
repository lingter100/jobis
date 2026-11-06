import unittest

from modeling.form_agent.web_action_complex_curriculum import definitions, render


class ComplexCurriculumTest(unittest.TestCase):
    def test_existing_family_split_and_observable_structure(self):
        cases = definitions()
        self.assertEqual(14, len(cases))
        train = {case['family'] for case in cases if case['split'] == 'train'}
        dev = {case['family'] for case in cases if case['split'] == 'dev'}
        self.assertEqual({'contact', 'education', 'employment', 'membership', 'conference', 'supplier'}, train)
        self.assertEqual({'grant'}, dev)
        self.assertFalse(train & dev)
        self.assertEqual({2, 3}, {case['complex_count'] for case in cases})
        for case in cases:
            current = case['complex_count']-1
            self.assertTrue(case['expected'][f'complex-{current}-current'])
            self.assertEqual('', case['expected'][f'complex-{current}-end'])
            self.assertTrue(case['expected'][f'complex-{current}-start'])

    def test_original_save_restores_repeated_groups(self):
        body = render(definitions()[1])
        self.assertIn('while(complexCount<=last)addComplexRow()', body)
        self.assertIn('row.complexToggle()', body)
        self.assertIn('id="complex-add"', body)
        self.assertIn('id="save"', body)
        self.assertNotIn('__COMPLEX__', body)
        self.assertNotIn('__CONFIG__', body)

    def test_variants_change_structure_and_reuse_initial_cases(self):
        previous = {case['id']: case for case in definitions()}
        expanded = definitions(8)
        self.assertEqual(56, len(expanded))
        for case in expanded:
            if case['id'] in previous:
                self.assertEqual(previous[case['id']], case)
        shape = {(case.get('complex_structure', 'fieldset'), case.get('complex_initial_rows', 1),
                  case['complex_count']) for case in expanded if case['family'] == 'education'}
        self.assertEqual(8, len(shape))


if __name__ == '__main__':
    unittest.main()
