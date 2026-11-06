import unittest

from modeling.form_agent.web_action_dev_admissible import admissible_metrics


class AdmissibleMetricsTest(unittest.TestCase):
    def test_only_original_explicit_order_alternatives_count(self):
        gold = {'action': 'fill', 'element_ref': 'e0'}
        alternate = {'action': 'fill', 'element_ref': 'e1'}
        source = [{'id': 'x', 'gold': gold, 'admissible_actions': [gold, alternate],
                   'observation': {'elements': [{'ref': 'e0'}, {'ref': 'e1'}]}}]
        predictions = [{'id': 'x', 'gold': gold, 'predicted': alternate}]
        result = admissible_metrics(source, predictions)
        self.assertEqual((result['strict_correct'], result['admissible_correct']), (0, 1))
        source[0].pop('admissible_actions')
        self.assertEqual(admissible_metrics(source, predictions)['admissible_correct'], 0)

    def test_cannot_replace_gold_or_operation(self):
        gold = {'action': 'fill', 'element_ref': 'e0'}
        source = [{'id': 'x', 'gold': gold, 'admissible_actions': [gold, {'action': 'click', 'element_ref': 'e1'}],
                   'observation': {'elements': [{'ref': 'e0'}, {'ref': 'e1'}]}}]
        with self.assertRaisesRegex(ValueError, 'ADMISSIBLE_OPERATION_CHANGED'):
            admissible_metrics(source, [{'id': 'x', 'gold': gold, 'predicted': gold}])


if __name__ == '__main__':
    unittest.main()
