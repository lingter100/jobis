"""생성 당시 선언된 복수 정답만 보조 채점한다. 기존 단일 정답 성적은 바꾸지 않는다."""

from collections import defaultdict

from .web_actions import validate_action


def admissible_metrics(source, predictions):
    expected, actual = {r['id']: r for r in source}, {r['id']: r for r in predictions}
    if len(expected) != len(source) or len(actual) != len(predictions) or actual.keys() != expected.keys():
        raise ValueError('ADMISSIBLE_SCOPE_CHANGED')
    actions, changes = defaultdict(lambda: {'n': 0, 'strict_correct': 0, 'admissible_correct': 0}), []
    for key, row in expected.items():
        prediction = actual[key]
        if prediction['gold'] != row['gold']:
            raise ValueError('ADMISSIBLE_GOLD_CHANGED')
        allowed = row.get('admissible_actions', [row['gold']])
        if not allowed or row['gold'] not in allowed:
            raise ValueError('ORIGINAL_GOLD_NOT_ADMISSIBLE')
        for action in allowed:
            validate_action(action, row['observation'])
            # 이미 선언된 순서 선택이다. 다른 작업 종류를 성공으로 대체하지 않는다.
            if action['action'] != row['gold']['action']:
                raise ValueError('ADMISSIBLE_OPERATION_CHANGED')
        predicted = prediction.get('predicted')
        valid = not prediction.get('error')
        strict = valid and predicted == row['gold']
        admissible = valid and predicted in allowed
        counts = actions[row['gold']['action']]
        counts['n'] += 1
        counts['strict_correct'] += int(strict)
        counts['admissible_correct'] += int(admissible)
        if admissible and not strict:
            changes.append(key)
    return {'rows': len(source), 'strict_correct': sum(v['strict_correct'] for v in actions.values()),
            'admissible_correct': sum(v['admissible_correct'] for v in actions.values()),
            'by_action': dict(actions), 'predeclared_alternate_ids': changes,
            'source_gold_changed': False, 'predictions_changed': False,
            'scoring_mode': 'predeclared_source_admissible_supplement', 'product_accepted': False}
