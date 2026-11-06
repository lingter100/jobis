"""모델의 임시 선택 참조를 원래 승인 자료 ID로 되돌리는 실험용 변환."""

from .matching import selection_schema


class ShortReferenceMatcher:
    def __init__(self, delegate):
        self.delegate = delegate

    @property
    def calls(self):
        return self.delegate.calls

    def select(self, field, candidates):
        selection_schema(candidates)
        reverse = {f'r{i}': c['material_ref'] for i, c in enumerate(candidates)}
        encoded = [{**c, 'material_ref': f'r{i}'} for i, c in enumerate(candidates)]
        selected = self.delegate.select(field, encoded)
        if selected is None:
            return None
        if selected not in reverse:
            raise ValueError('TEMPORARY_REFERENCE_UNKNOWN')
        return reverse[selected]
