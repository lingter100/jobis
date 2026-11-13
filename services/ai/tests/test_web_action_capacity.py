import unittest

from modeling.form_agent.web_action_capacity import compact_messages, exact_token_count, pack_rows, token_ids


class CapacityPackingTest(unittest.TestCase):
    def test_tokenizer_mapping_and_single_batch_count_input_ids_not_keys(self):
        class Tokenizer:
            def apply_chat_template(self, messages, *, tokenize, **kwargs):
                return {'input_ids': [[11, 12, 13, 14]], 'attention_mask': [[1, 1, 1, 1]]} if tokenize else 'rendered'

            def encode(self, text, *, add_special_tokens):
                if text != 'rendered' or add_special_tokens:
                    raise AssertionError('TEMPLATE_CONTRACT_CHANGED')
                return [11, 12, 13, 14]
        self.assertEqual(4, exact_token_count(Tokenizer(), []))
        self.assertEqual([1, 2, 3], token_ids({'input_ids': [1, 2, 3], 'attention_mask': [1, 1, 1]}))
        with self.assertRaises(ValueError):
            token_ids([[1], [2]])

    def test_known_false_and_unknown_null_remain_distinct(self):
        rows = [{'ref': 'e0', 'required': False, 'options': ['A', 'B'], 'checked': None},
                {'ref': 'e1', 'required': False, 'options': ['A', 'B'], 'checked': False},
                {'ref': 'e2', 'required': None, 'options': ['A', 'B'], 'checked': True}]
        defaults, sparse = pack_rows(rows)
        self.assertEqual(rows, [{**defaults, **row} for row in sparse])
        self.assertEqual(['A', 'B'], defaults['options'])
        self.assertIsNone(sparse[-1]['required'])
        mixed = [{'state': False}, {'state': False}, {'state': 0}]
        defaults, sparse = pack_rows(mixed)
        self.assertIs(type(sparse[-1]['state']), int)
        self.assertIs(type(defaults['state']), bool)

    def test_large_options_are_never_truncated(self):
        observation = {'goal': 'synthetic', 'history': [], 'elements': [
            {'ref': 'e0', 'tag': 'select', 'role': '', 'name': '학교명', 'options': ['학교'+str(index) for index in range(256)],
             'selected_indices': [255], 'disabledOptions': [254], 'multiple': False}], 'materials': None}
        result = compact_messages(observation)
        self.assertIn('학교255', result[1]['content'])
        self.assertIn('254', result[1]['content'])
        table = compact_messages(observation, context_table=True)
        self.assertIn('context_table', table[1]['content'])
        self.assertIn('학교255', table[1]['content'])


if __name__ == '__main__':
    unittest.main()
