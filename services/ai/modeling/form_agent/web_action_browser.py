"""로컬 격리 평가용 공통 DOM 관찰·실행. 사이트별 정답 위치나 순서는 받지 않는다."""

import hashlib
import json
import re
import time
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from .dom import META, frame_origin, origin
from .file_purpose import file_purpose_evidence, validate_file_purpose
from .mind2web_actions import rank_candidates
from .web_action_combobox import STATE, select_combobox
from .web_actions import validate_action

SELECTOR = ('input,textarea,select,button,a[href],summary,[contenteditable="true"],'
            '[role="button"],[role="link"],[role="combobox"],[role="option"],'
            '[role="menuitem"],[role="tab"],[role="checkbox"],[role="radio"]')
OBSERVABLE_SELECTOR = ':is('+SELECTOR+'):visible,input[type="file"]'
VISIBLE = """e => e.checkVisibility({visibilityProperty:true,opacityProperty:true}) ||
 e.type==='file' && [...(e.labels||[])].some(label=>label.checkVisibility({visibilityProperty:true,opacityProperty:true}))"""
DETAIL = """e => {
 const base=(""" + META + """)(e);
 const text=n=>(n?.innerText||n?.textContent||'').replace(/\\s+/g,' ').trim();
 const root=e.getRootNode(), get=id=>root.getElementById?.(id)||e.ownerDocument.getElementById(id);
 const described=(e.getAttribute('aria-describedby')||'').split(/\\s+/).map(id=>text(get(id))).filter(Boolean).join(' ');
 const fieldset=e.closest('fieldset'), context=fieldset?text(fieldset.querySelector(':scope > legend')):
   text(e.closest('[role="group"]')?.querySelector('legend,h1,h2,h3,h4,[role="heading"]'));
 const parentText=(()=>{const p=e.parentElement?.cloneNode(true);p?.querySelectorAll('input,textarea,select,button,script,style').forEach(n=>n.remove());return text(p)})().slice(0,160);
 const label=base.label||e.getAttribute('placeholder')||e.getAttribute('title')||
   (['a','summary'].includes(e.tagName.toLowerCase())||e.getAttribute('role')==='option'?text(e):'')||parentText;
 const role=e.getAttribute('role')||'';
 const value=e.isContentEditable?e.innerText:e.type==='file'?[...e.files].map(f=>({name:f.name,size:f.size})):e.value??e.getAttribute('aria-valuetext')??'';
 return {...base,label,tag:e.tagName.toLowerCase(),role,context:context||parentText,description:described||base.description,
   value,href:e.getAttribute('href')||'',expanded:e.getAttribute('aria-expanded'),multiple:!!e.multiple,
   selected:e.tagName==='SELECT'?[...e.selectedOptions].map(o=>o.label):[],
   min:e.getAttribute('min'),max:e.getAttribute('max'),step:e.getAttribute('step'),pattern:e.getAttribute('pattern'),
   min_length:e.hasAttribute('minlength')?Number(e.getAttribute('minlength')):null};
}"""
RISK = re.compile(r'최종\s*(?:제출|지원)|제출|지원\s*완료|결제|삭제|동의|서약|\bsubmit\b|\bpurchase\b|\bcheckout\b|\bdelete\b|\bconsent\b|\baccept all\b', re.IGNORECASE)
SAVE = re.compile(r'임시\s*저장|\bsave\s+(?:a\s+)?draft\b', re.IGNORECASE)


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def local_origin(value):
    parsed = urlsplit(value)
    if parsed.scheme != 'http' or parsed.hostname not in {'localhost', '127.0.0.1', '::1'} or parsed.username or parsed.password:
        raise ValueError('LOCAL_EVALUATION_ONLY')
    return origin(value)


@dataclass
class Observation:
    data: dict
    handles: dict = field(repr=False)
    metadata: dict = field(repr=False)
    frames: dict = field(repr=False)
    urls: dict = field(repr=False)
    page_url: str = ''
    total_elements: int = 0
    omitted_elements: int = 0
    used: bool = False

    def close(self):
        for handle in self.handles.values():
            handle.dispose()
        self.handles.clear()
        self.used = True


class ObservationReadinessError(ValueError):
    """관찰 준비 실패는 모델 판단 오류와 구분한다."""


class ObservationReadiness:
    """탐색 전 등록해 데이터 로딩과 실제 보이는 요소의 안정 상태를 함께 기다린다."""

    def __init__(self, page):
        self.page, self.pending = page, set()
        self.started = lambda request: self.pending.add(id(request)) if request.resource_type in {'document', 'xhr', 'fetch'} else None
        self.finished = lambda request: self.pending.discard(id(request))
        page.on('request', self.started)
        page.on('requestfinished', self.finished)
        page.on('requestfailed', self.finished)

    def close(self):
        self.page.remove_listener('request', self.started)
        self.page.remove_listener('requestfinished', self.finished)
        self.page.remove_listener('requestfailed', self.finished)

    def observe(self, goal, history, allowed_origin, timeout_ms=5000, stable_ms=150):
        from playwright.sync_api import Error

        deadline = time.perf_counter()+timeout_ms/1000
        last_signature, stable_since, ever_visible = None, None, False
        while time.perf_counter() < deadline:
            snapshot = None
            try:
                snapshot = observe(self.page, goal, history, allowed_origin)
                ever_visible = ever_visible or snapshot.total_elements > 0
                ready = snapshot.total_elements > 0 and not self.pending and self.page.evaluate(
                    "document.readyState !== 'loading' && !document.querySelector('[aria-busy=\"true\"]')")
                signature = digest([snapshot.page_url, snapshot.data['elements'], snapshot.total_elements])
                if ready:
                    if signature != last_signature:
                        last_signature, stable_since = signature, time.perf_counter()
                    elif time.perf_counter()-stable_since >= stable_ms/1000:
                        return snapshot
                else:
                    last_signature, stable_since = None, None
            except Error as exc:
                if 'Execution context was destroyed' not in str(exc):
                    raise
                last_signature, stable_since = None, None
            if snapshot is not None:
                snapshot.close()
            # 이벤트를 처리하는 짧은 폴링이며 고정된 페이지 로딩 지연을 가정하지 않는다.
            self.page.wait_for_timeout(40)
        raise ObservationReadinessError('OBSERVATION_NOT_SETTLED' if ever_visible else 'OBSERVATION_EMPTY')


def observe(page, goal, history, allowed_origin):
    if local_origin(page.url) != allowed_origin:
        raise ValueError('PAGE_ORIGIN_CHANGED')
    elements, handles, metadata, frames, urls = [], {}, {}, {}, {}
    try:
        for frame in page.frames:
            if frame_origin(frame) != allowed_origin:
                raise ValueError('FRAME_ORIGIN_NOT_ALLOWED')
            candidates = frame.locator(OBSERVABLE_SELECTOR).element_handles()
            if len(candidates) > 512:
                for h in candidates:
                    h.dispose()
                raise ValueError('OBSERVATION_TOO_LARGE')
            for handle in candidates:
                if not handle.evaluate(VISIBLE):
                    handle.dispose()
                    continue
                meta = handle.evaluate(DETAIL)
                if meta['type'] in {'hidden', 'password', 'reset'} or meta['disabled']:
                    handle.dispose()
                    continue
                ref = 'e'+str(len(elements))
                row = {'ref': ref, 'tag': meta['tag'], 'role': meta['role'], 'name': meta['label'][:90]}
                if meta['type']:
                    row['type'] = meta['type']
                if meta['value'] not in ('', None, []):
                    row['value'] = str(meta['value'])[:70]
                if meta['context']:
                    row['context'] = meta['context'][:80]
                if meta['expanded'] is not None:
                    row['expanded'] = meta['expanded']
                if meta['readonly']:
                    row['readonly'] = True
                if meta['required']:
                    row['required'] = True
                if meta['checked'] is not None:
                    row['checked'] = meta['checked']
                if meta['options']:
                    row['options'] = [o['label'] for o in meta['options'] if not o['disabled']]
                if meta['selected']:
                    row['selected'] = meta['selected']
                if meta['max_length'] is not None:
                    row['max_length'] = meta['max_length']
                elements.append(row)
                handles[ref], metadata[ref], frames[ref], urls[ref] = handle, meta, frame, frame.url
        if len(elements) > 256:
            raise ValueError('OBSERVATION_TOO_LARGE')
        selected = rank_candidates(elements, goal, history, limit=32)
        refs = {e['ref'] for e in selected}
        for ref in list(handles):
            if ref not in refs:
                handles.pop(ref).dispose()
                metadata.pop(ref)
                frames.pop(ref)
                urls.pop(ref)
        return Observation({'goal': goal, 'history': history[-4:], 'elements': selected}, handles, metadata, frames, urls,
                           page.url, len(elements), len(elements)-len(selected))
    except Exception:
        for handle in handles.values():
            handle.dispose()
        raise


def field_for(meta):
    kind = ('file' if meta['type'] == 'file' else 'checkbox' if meta['type'] in {'checkbox', 'radio'} else
            'select' if meta['tag'] == 'select' or meta['role'] == 'combobox' else 'editor' if meta['kind'] == 'editor' else
            'textarea' if meta['tag'] == 'textarea' else 'text')
    return {'kind': kind, 'label': meta['label'], 'group': meta['context'], 'description': meta['description'],
            'max_length': meta['max_length'], 'required': meta['required'], 'accept': meta['accept'],
            'type': meta['type'], 'options': meta['options']}


def candidates_for(meta, materials):
    multiline = meta['tag'] == 'textarea' or meta['kind'] == 'editor'
    kinds = {'file'} if meta['type'] == 'file' else {'profile', 'answer'} if multiline else {'profile'}
    result = []
    for ref in materials.values:
        material = materials.verify(ref)
        if material.kind not in kinds or multiline and not isinstance(material.value, str):
            continue
        if meta['max_length'] is not None and isinstance(material.value, str) and len(material.value.encode('utf-16-le'))//2 > meta['max_length']:
            continue
        if material.kind == 'file' and meta['accept']:
            accepts = [a.strip().lower() for a in meta['accept'].split(',') if a.strip()]
            suffix, mime = material.path.suffix.lower(), material.media_type or ''
            if not any(a == suffix or a == mime or a.endswith('/*') and mime.startswith(a[:-1]) for a in accepts):
                continue
        result.append(material.catalog())
    return result


def execute(page, observation, action, materials, matcher, allowed_origin):
    validate_action(action, observation.data)
    if observation.used:
        raise ValueError('STALE_OBSERVATION')
    if page.url != observation.page_url or local_origin(page.url) != allowed_origin:
        raise ValueError('PAGE_CHANGED')
    operation, ref = action['action'], action['element_ref']
    if operation in {'done', 'needs_user_input'}:
        observation.used = True
        return {'action': operation, 'verified': False}
    handle, meta, frame = observation.handles[ref], observation.metadata[ref], observation.frames[ref]
    if frame.url != observation.urls[ref] or not handle.evaluate('e=>e.isConnected') or not handle.evaluate(VISIBLE):
        raise ValueError('ELEMENT_CHANGED')
    current = handle.evaluate(DETAIL)
    if current != meta:
        raise ValueError('ELEMENT_STATE_CHANGED')
    if RISK.search(meta['label'] + ' ' + meta['context']):
        raise ValueError('EXTERNAL_COMMIT_OR_CONSENT_BLOCKED')
    observation.used = True
    requested_operation = operation
    if operation == 'click' and meta['type'] in {'checkbox', 'radio'}:
        operation = 'check'
    if operation == 'click':
        if meta['type'] == 'file':
            raise ValueError('CLICK_REQUIRES_TYPED_ACTION')
        if meta['role'] == 'option' and sum(m['role'] == 'option' and m['label'] == meta['label']
                                          for m in observation.metadata.values()) > 1:
            return {'action': 'needs_user_input', 'label': meta['label'], 'reason': 'AMBIGUOUS_OPTION', 'verified': False}
        if meta['type'] == 'submit' and not SAVE.search(meta['label']):
            raise ValueError('FINAL_SUBMISSION_BLOCKED')
        if meta['href'] and not meta['href'].startswith(('#', '/', '?')) and local_origin(meta['href']) != allowed_origin:
            raise ValueError('LINK_ORIGIN_BLOCKED')
        handle.click(timeout=5000)
        return {'action': operation, 'label': meta['label'], 'context': meta['context'], 'verified': False,
                'save_requested': bool(SAVE.search(meta['label']))}
    if operation == 'fill' and (meta['readonly'] or meta['kind'] not in {'text', 'textarea', 'editor'}):
        raise ValueError('FIELD_NOT_FILLABLE')
    if operation == 'select' and (meta['tag'] != 'select' and meta['role'] != 'combobox' or meta['multiple']):
        raise ValueError('FIELD_NOT_SELECTABLE')
    if operation == 'upload' and meta['type'] != 'file':
        raise ValueError('FIELD_NOT_UPLOADABLE')
    if operation == 'check' and meta['type'] not in {'checkbox', 'radio'}:
        raise ValueError('FIELD_NOT_CHECKABLE')
    candidates = candidates_for(meta, materials)
    if not candidates:
        return {'action': 'needs_user_input', 'label': meta['label'], 'reason': 'APPROVED_MATERIAL_MISSING', 'verified': False}
    selected = matcher.select(field_for(meta), candidates)
    if selected is None:
        return {'action': 'needs_user_input', 'label': meta['label'], 'reason': 'MATERIAL_MATCH_UNCERTAIN', 'verified': False}
    material = materials.verify(selected)
    if selected not in {c['material_ref'] for c in candidates}:
        raise ValueError('MATERIAL_NOT_ELIGIBLE')
    receipt = {'action': operation, 'requested_action': requested_operation, 'label': meta['label'], 'context': meta['context'], 'material_ref': selected,
               'material_label': material.label, 'sha256': material.sha256, 'verified': True, 'already_matched': False}
    if operation == 'upload':
        validate_file_purpose(field_for(meta), material.catalog())
        receipt['file_purpose_validation'] = file_purpose_evidence(material.catalog())
        size = material.path.stat().st_size
        if size > 10*1024*1024:
            raise ValueError('FILE_SIZE_NOT_ALLOWED')
        if meta['value']:
            raise ValueError('EXISTING_FILE_REQUIRES_REVIEW')
        handle.set_input_files(str(material.path), timeout=5000)
        actual = handle.evaluate('e=>[...e.files].map(f=>({name:f.name,size:f.size}))')
        if actual != [{'name': material.path.name, 'size': size}]:
            raise ValueError('UPLOAD_INPUT_MISMATCH')
        receipt['file_input_verified'] = True
    elif operation == 'check':
        if not isinstance(material.value, bool):
            raise ValueError('CHECK_MATERIAL_NOT_BOOLEAN')
        if meta['checked'] and not material.value:
            raise ValueError('EXISTING_VALUE_REQUIRES_REVIEW')
        receipt['already_matched'] = bool(meta['checked']) == material.value
        if not receipt['already_matched']:
            # change로 제어가 재렌더될 수 있다. 클릭은 한 번만 보내고 현재 제어를
            # 다시 읽는다. 전송 후 핸들 오류 때문에 입력을 재시도하지 않는다.
            from playwright.sync_api import Error as PlaywrightError
            try:
                handle.click(timeout=5000)
            except PlaywrightError:
                if handle.evaluate('e=>e.isConnected'):
                    raise
        identity_keys = ('tag', 'role', 'type', 'label', 'context', 'description', 'required', 'readonly')
        identity = {key: meta[key] for key in identity_keys}
        if page.url != observation.page_url or frame.url != observation.urls[ref]:
            raise ValueError('PAGE_CHANGED')
        materials.verify(selected)
        current_handles = frame.locator(OBSERVABLE_SELECTOR).element_handles()
        try:
            matches = [item.evaluate(DETAIL) for item in current_handles if item.evaluate(VISIBLE)]
            matches = [item for item in matches if {key: item[key] for key in identity_keys} == identity]
            if len(matches) != 1 or matches[0]['checked'] != material.value:
                raise ValueError('EXACT_CHECK_MISMATCH')
        finally:
            for item in current_handles:
                item.dispose()
        receipt['value'] = material.value
    else:
        if not isinstance(material.value, str):
            raise ValueError('TEXT_MATERIAL_REQUIRED')
        old_value = meta['selected'][0] if operation == 'select' and meta['selected'] else meta['value']
        if operation == 'select' and meta['role'] == 'combobox':
            if old_value not in ('', material.value):
                raise ValueError('EXISTING_VALUE_REQUIRES_REVIEW')
            def check():
                materials.verify(selected)
                if (page.url != observation.page_url or local_origin(page.url) != allowed_origin or
                        frame.url != observation.urls[ref] or not handle.evaluate('e=>e.isConnected') or
                        not handle.evaluate(VISIBLE) or not handle.is_enabled()):
                    raise ValueError('ELEMENT_CHANGED')
            receipt['selection'] = select_combobox(page, handle, frame, meta, material.value, check)
        elif old_value == material.value:
            receipt['already_matched'] = True
        elif meta['value']:
            raise ValueError('EXISTING_VALUE_REQUIRES_REVIEW')
        elif operation == 'select':
            matches = [o for o in meta['options'] if o['label'] == material.value and not o['disabled']]
            if len(matches) != 1:
                raise ValueError('OPTION_AMBIGUOUS_OR_MISSING')
            handle.select_option(label=material.value, timeout=5000)
        else:
            if meta['type'] in {'date', 'month'} and not re.fullmatch(r'\d{4}-\d{2}' + (r'-\d{2}' if meta['type'] == 'date' else ''), material.value):
                raise ValueError('DATE_FORMAT_REQUIRES_REVIEW')
            handle.fill(material.value, timeout=5000)
        actual = (handle.evaluate('e=>e.selectedOptions[0]?.label') if operation == 'select' and meta['tag'] == 'select' else
                  handle.evaluate(STATE))
        if actual != material.value:
            raise ValueError('EXACT_FILL_MISMATCH')
        if material.kind == 'profile':
            receipt['value'] = material.value
    return receipt
