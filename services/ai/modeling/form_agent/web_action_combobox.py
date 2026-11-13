"""승인 원문과 ARIA로 연결된 단일 검색 결과를 선택한다. 정답 위치는 받지 않는다."""

import time

STATE = "e=>e.isContentEditable?e.innerText:(e.value??e.getAttribute('aria-valuetext')??'')"
OPTION = r"""e=>({label:(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim(),
 disabled:!!e.disabled||e.getAttribute('aria-disabled')==='true'})"""
LINKED = r"""(option,control)=>{const list=option.closest('[role="listbox"]');
 return !!list?.id&&list.getAttribute('aria-multiselectable')!=='true'&&
 ['aria-controls','aria-owns'].some(name=>(control.getAttribute(name)||'').split(/\s+/).includes(list.id));} """


def select_combobox(page, handle, frame, meta, text, check, timeout_ms=5000):
    """PC 실행기와 같은 연결·정확 일치·안정화 조건만 사용한다.

    표시값을 확인하며, 실제 외부 채용사의 서버 내부 코드 의미까지 증명하지 않는다.
    check는 매 실행 전에 관찰 연결과 승인 원문 해시를 다시 검증한다.
    """
    if meta['role'] != 'combobox' or meta['multiple'] or not isinstance(text, str):
        raise ValueError('FIELD_NOT_SELECTABLE')
    check()
    if (meta['kind'] == 'editor' or meta['tag'] in {'input', 'textarea'} and not meta['readonly']) and meta['value'] == '':
        handle.fill(text, timeout=5000)
    else:
        handle.click(timeout=5000)
    deadline = time.perf_counter()+timeout_ms/1000
    previous, since = None, 0
    while time.perf_counter() < deadline:
        check()
        handles = frame.locator('[role="option"]').element_handles()
        try:
            if len(handles) > 512:
                raise ValueError('OPTION_SET_TOO_LARGE')
            related = [(item, item.evaluate(OPTION)) for item in handles
                       if item.evaluate(LINKED, handle) and item.is_visible()]
            matches = [(item, state) for item, state in related if not state['disabled'] and state['label'] == text]
            if len(matches) > 1:
                raise ValueError('OPTION_AMBIGUOUS_OR_MISSING')
            fingerprint = [(state['label'], state['disabled']) for _, state in related]
            if len(matches) == 1 and fingerprint == previous and time.perf_counter()-since >= .12:
                check()
                item, state = matches[0]
                if not item.is_visible() or item.evaluate(OPTION) != state:
                    raise ValueError('OPTION_CHANGED')
                item.click(timeout=5000)
                if handle.evaluate(STATE) != text:
                    raise ValueError('OPTION_SELECTION_MISMATCH')
                return {'label_verified': True, 'server_code_verified': False}
            if fingerprint != previous:
                previous, since = fingerprint, time.perf_counter()
        finally:
            for item in handles:
                item.dispose()
        page.wait_for_timeout(40)
    raise ValueError('OPTION_REQUIRES_USER')
