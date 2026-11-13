import unittest

from modeling.form_agent.web_action_audit import coverage_summary, privacy_flags
from modeling.form_agent.web_action_affordance_audit import alternatives


class ContentFlagTests(unittest.TestCase):
    def test_phone_and_payment_identifiers_flag_without_printing_them(self):
        self.assertIn('phone_pattern', privacy_flags({'goal': 'Call 212-555-0186', 'elements': []}))
        self.assertIn('card_pattern', privacy_flags({'goal': 'Use 4111 1111 1111 1111', 'elements': []}))

    def test_ref_and_date_are_not_phone_numbers(self):
        self.assertEqual(privacy_flags({'elements': [{'ref': 'e12345', 'value': '2026-11-04'}]}), [])
        self.assertEqual(privacy_flags({'elements': [{'name': '2026 2025 2024 2023 2022'}]}), [])

    def test_authentication_and_sensitive_context_are_flagged(self):
        self.assertIn('email_or_password_context', privacy_flags({'goal': 'Reset password'}))
        self.assertIn('sensitive_context', privacy_flags({'goal': 'Enter passport number'}))

    def test_uncovered_actions_remain_in_source_denominator(self):
        audit = {'by_split': {'test': {'source_rows': 10, 'observer_covered': 8, 'ranker_covered': 5, 'eligible': 4, 'selected': 2}},
                 'by_website': {'a': {'source_rows': 6}, 'b': {'source_rows': 4}}}
        rows = [{'id': 'one', 'website': 'a', 'exact': True}, {'id': 'two', 'website': 'b', 'exact': False}]
        result = coverage_summary(rows, audit)
        self.assertEqual(result['conditional_action_accuracy'], .5)
        self.assertEqual(result['confirmed_correct_per_source_row'], .1)
        self.assertEqual(result['unmeasured_source_rows'], 8)
        with self.assertRaises(ValueError):
            coverage_summary([rows[0], rows[0]], audit)

    def test_generic_role_extension_is_separate_from_readable_region(self):
        groups, _, reasons = alternatives('<div backend_node_id="1" role="searchbox" aria_label="Find school"></div>'
                                          '<span backend_node_id="2">School result</span>'
                                          '<div backend_node_id="3" role="searchbox" disabled>Disabled</div>')
        self.assertIn('1', groups['affordance'][1])
        self.assertNotIn('2', groups['affordance'][1])
        self.assertIn('2', groups['readable_region'][1])
        self.assertNotIn('3', groups['affordance'][1])
        self.assertEqual(reasons['1'], 'html_aria_affordance')


if __name__ == '__main__':
    unittest.main()
