"""검토한 흐름 범위 안에서 매 동작을 재관찰하는 CPU 제어기. 최종 제출 경로는 없다."""

from dataclasses import dataclass

from .dom import META, observe, signature
from .executor import execute
from .matching import eligible_candidates
from .policy import proposal
from .scope import Slot, Target

# DOM은 위치 근거일 뿐 권한 공급자가 아니다. 행의 순서만 믿지 않고 생존 핸들도 대조한다.
CONTEXT = r"""e=>{
 const region=e.closest('[role=region][aria-label]');
 const group=e.closest('fieldset,[role=group][aria-label]');
 const label=n=>n?.tagName==='FIELDSET'?(n.querySelector(':scope > legend')?.textContent||'').trim():
   (n?.getAttribute('aria-label')||'');
 const peers=group?[...group.parentElement.children].filter(n=>
   n.matches('fieldset,[role=group][aria-label]')&&label(n)===label(group)):[];
 return {step:region?.getAttribute('aria-label')||'',group:label(group),
   row:group?peers.indexOf(group):null};
}"""


@dataclass(frozen=True)
class Repeat:
    label: str
    entries: tuple[str, ...]
    add_label: str

    def __post_init__(self):
        if not self.label or not self.entries or len(self.entries) != len(set(self.entries)):
            raise ValueError("REPEAT_PLAN_INVALID")


@dataclass(frozen=True)
class Step:
    name: str
    repeats: tuple[Repeat, ...] = ()


@dataclass(frozen=True)
class ExpectedField:
    slot: Slot
    label: str
    kind: str


@dataclass(frozen=True)
class FlowPlan:
    url: str
    target: Target
    steps: tuple[Step, ...]
    required_fields: tuple[ExpectedField, ...]
    max_actions: int = 100

    def __post_init__(self):
        if not self.steps or len({s.name for s in self.steps}) != len(self.steps):
            raise ValueError("FLOW_PLAN_INVALID")
        if not 1 <= self.max_actions <= 256:
            raise ValueError("ACTION_BUDGET_INVALID")
        if not self.required_fields or len(self.required_fields) != len(set(self.required_fields)):
            raise ValueError('FIELD_COVERAGE_PLAN_INVALID')
        if any(f.slot.step not in {s.name for s in self.steps} for f in self.required_fields):
            raise ValueError('FIELD_COVERAGE_STEP_INVALID')
        for step in self.steps:
            if not step.name or len({r.label for r in step.repeats}) != len(step.repeats):
                raise ValueError("STEP_PLAN_INVALID")


def observe_flow(page, allowed):
    snapshot = observe(page, allowed)
    try:
        contexts = {ref: handle.evaluate(CONTEXT) for ref, handle in snapshot.handles.items()}
        keys = [(*contexts[r['ref']].values(), r['label'], r['kind'])
                for r in snapshot.data['elements'] if r['kind'] != 'button']
        if len(keys) == len(set(keys)):
            snapshot.data['unread_reasons'] = [v for v in snapshot.data['unread_reasons']
                                               if v != 'DUPLICATE_CONTROL_CONTEXT']
        elif 'DUPLICATE_CONTROL_CONTEXT' not in snapshot.data['unread_reasons']:
            snapshot.data['unread_reasons'].append('DUPLICATE_CONTROL_CONTEXT')
        snapshot.data['contexts'] = contexts
        return snapshot
    except Exception:
        snapshot.close()
        raise


def current_value(handle, row):
    if row['kind'] in {'checkbox', 'radio'}:
        return handle.is_checked()
    if row['kind'] == 'select':
        return handle.evaluate('e=>e.selectedOptions[0]?.label')
    if row['kind'] == 'file':
        return handle.evaluate('e=>[...e.files].map(f=>({name:f.name,size:f.size}))')
    return handle.evaluate('e=>e.isContentEditable?e.innerText:e.value')


class FlowController:
    """신뢰한 호출 계층의 단계/반복 계획을 실행한다. 계획 자동 발견·중앙 승인 연결은 별도다."""

    def __init__(self, plan, materials, allowed_origins, matcher=None):
        if plan.target != materials.target:
            raise ValueError('PLAN_TARGET_MISMATCH')
        self.plan, self.materials, self.allowed = plan, materials, allowed_origins
        self.matcher = matcher
        self.step = 0
        self.actions = 0
        self.completed = {}
        self.groups = {}
        self.pending = None
        self.saved = False

    def close(self):
        for value in self.completed.values():
            value['handle'].dispose()
        for handle in self.groups.values():
            handle.dispose()
        self.completed.clear()
        self.groups.clear()

    def slot(self, context):
        step = self.plan.steps[self.step]
        if context['step'] != step.name:
            raise ValueError('STEP_CHANGED')
        if not context['group']:
            return Slot(step.name)
        groups = [r for r in step.repeats if r.label == context['group']]
        if len(groups) != 1 or context['row'] is None or context['row'] >= len(groups[0].entries):
            raise ValueError('ROW_BINDING_MISSING')
        return Slot(step.name, groups[0].label, groups[0].entries[context['row']])

    def verify_completed(self):
        # 권한 철회, 이전 단계의 비동기 값 변경도 다음 이동/저장 전에 다시 확인한다.
        for item in self.completed.values():
            material = self.materials.for_slot(item['slot']).verify(item['material_ref'])
            handle = item['handle']
            if not handle.evaluate('e=>e.isConnected'):
                raise ValueError('COMPLETED_FIELD_DETACHED')
            if handle.evaluate(CONTEXT) != item['context']:
                raise ValueError('COMPLETED_CONTEXT_CHANGED')
            if signature(handle.evaluate(META)) != signature(item['row']):
                raise ValueError('COMPLETED_METADATA_CHANGED')
            expected = ([{'name': material.path.name, 'size': material.path.stat().st_size}]
                        if material.kind == 'file' else material.value)
            if current_value(handle, item['row']) != expected:
                raise ValueError('COMPLETED_VALUE_CHANGED')

    def advance(self, page):
        if self.saved:
            raise ValueError('SAVE_ALREADY_REQUESTED')
        if self.actions >= self.plan.max_actions:
            raise ValueError('ACTION_BUDGET_EXHAUSTED')
        if page.url != self.plan.url:
            raise ValueError('TARGET_URL_CHANGED')
        if self.plan.target != self.materials.target:
            raise ValueError('PLAN_TARGET_MISMATCH')
        self.materials.authority()
        self.verify_completed()
        snapshot = observe_flow(page, self.allowed)
        try:
            if snapshot.data['unread_reasons']:
                raise ValueError('OBSERVATION_INCOMPLETE')
            rows, contexts = snapshot.data['elements'], snapshot.data['contexts']
            steps = {contexts[r['ref']]['step'] for r in rows}
            if len(steps) != 1 or '' in steps:
                raise ValueError('STEP_CONTEXT_AMBIGUOUS')
            name = next(iter(steps))
            if self.pending and self.pending[0] == 'next':
                expected = self.plan.steps[self.step + 1].name
                if name != expected:
                    raise ValueError('STEP_DID_NOT_ADVANCE')
                self.step += 1
                self.pending = None
            if name != self.plan.steps[self.step].name:
                raise ValueError('STEP_CHANGED')
            counts = {}
            for row in rows:
                context = contexts[row['ref']]
                if context['group']:
                    slot = self.slot(context)
                    counts.setdefault(slot.group, set()).add(context['row'])
                    group_key = (slot.step, slot.group, slot.entry)
                    handle = snapshot.handles[row['ref']]
                    old = self.groups.get(group_key)
                    if old is not None and not handle.evaluate(
                            "(e,old)=>e.closest('fieldset,[role=group][aria-label]')===old", old):
                        raise ValueError('ROW_IDENTITY_CHANGED')
                    if old is None:
                        self.groups[group_key] = handle.evaluate_handle("e=>e.closest('fieldset,[role=group][aria-label]')")
            if self.pending and self.pending[0] == 'add_row':
                _, group, previous = self.pending
                if len(counts.get(group, ())) != previous + 1:
                    raise ValueError('ROW_DID_NOT_ADVANCE')
                self.pending = None
            # 확인 안 된 기존 값이 조건 변경으로 숨는 것도 막는다.
            for row in rows:
                if row['kind'] in {'button', 'checkbox', 'radio'} or not row['has_value']:
                    continue
                slot = self.slot(contexts[row['ref']])
                key = (slot, row['frame'], row['label'], row['kind'])
                if key not in self.completed:
                    raise ValueError('EXISTING_VALUE_REQUIRES_REVIEW')
            for row in rows:
                if row['kind'] == 'button':
                    continue
                context, handle = contexts[row['ref']], snapshot.handles[row['ref']]
                slot = self.slot(context)
                key = (slot, row['frame'], row['label'], row['kind'])
                if key in self.completed:
                    if not handle.evaluate('(e,old)=>e===old', self.completed[key]['handle']):
                        raise ValueError('FIELD_IDENTITY_CHANGED')
                    continue
                view = self.materials.for_slot(slot)
                candidates = eligible_candidates(row, view.catalog())
                exact = [m for m in candidates if row['label'] in {m['label'], m.get('question')}]
                if len(exact) > 1:
                    raise ValueError('MATERIAL_AMBIGUOUS')
                selected = exact[0]['material_ref'] if exact else (
                    self.matcher.select(row, candidates) if self.matcher and candidates else None)
                if selected is None:
                    raise ValueError('MATERIAL_MISSING')
                if selected not in {m['material_ref'] for m in candidates}:
                    raise ValueError('SELECTION_OUTSIDE_SCOPE')
                operation = {'file': 'upload', 'select': 'select', 'checkbox': 'check', 'radio': 'check'}.get(row['kind'], 'fill')
                if handle.evaluate(CONTEXT) != context:
                    raise ValueError('FIELD_CONTEXT_CHANGED')
                receipt = execute(page, snapshot, proposal(snapshot, operation, row['ref'], selected), view, self.allowed)
                self.completed[key] = {'handle': handle.evaluate_handle('e=>e'), 'row': row, 'context': context,
                                       'slot': slot, 'material_ref': selected}
                record = self.receipt(snapshot, receipt, slot)
                record['selection'] = {'field': row, 'candidates': candidates, 'material_ref': selected}
                return record
            for repeat in self.plan.steps[self.step].repeats:
                count = len(counts.get(repeat.label, ()))
                if count < len(repeat.entries):
                    row = self.button(rows, 'add_row', repeat.add_label)
                    self.pending = ('add_row', repeat.label, count)
                    return self.click(page, snapshot, row, 'add_row')
            coverage = {ExpectedField(key[0], key[2], key[3]) for key in self.completed}
            required = {f for f in self.plan.required_fields if f.slot.step == name}
            if not required.issubset(coverage):
                # 비동기 조건부 필드가 아직 나타나지 않았거나 사라지면 완료로 간주하지 않는다.
                raise ValueError('REQUIRED_FIELD_NOT_OBSERVED')
            operation = 'next' if self.step + 1 < len(self.plan.steps) else 'save_draft'
            if operation == 'save_draft' and any(r.get('allowed_action') == 'next' for r in rows):
                raise ValueError('UNPLANNED_NEXT_STEP')
            row = self.button(rows, operation)
            self.verify_completed()
            if operation == 'next':
                self.pending = ('next',)
            receipt = self.click(page, snapshot, row, operation)
            if operation == 'save_draft':
                self.saved = True  # 저장 요청일 뿐, 성공은 별도 서버 응답·새 context 재조회로 판단한다.
            return receipt
        finally:
            snapshot.close()

    @staticmethod
    def button(rows, operation, label=None):
        choices = [r for r in rows if r.get('allowed_action') == operation and (label is None or r['label'] == label)]
        if len(choices) != 1:
            raise ValueError('FLOW_BUTTON_AMBIGUOUS')
        return choices[0]

    def click(self, page, snapshot, row, operation):
        self.materials.authority()
        if snapshot.handles[row['ref']].evaluate(CONTEXT) != snapshot.data['contexts'][row['ref']]:
            raise ValueError('FIELD_CONTEXT_CHANGED')
        receipt = execute(page, snapshot, proposal(snapshot, operation, row['ref']), self.materials, self.allowed)
        return self.receipt(snapshot, receipt)

    def receipt(self, snapshot, receipt, slot=None):
        self.actions += 1
        return {'observation': snapshot.data, 'receipt': receipt, 'slot': vars(slot) if slot else None}
