"""실제 개인 자료 없는 회사·직무·반복·조건·단계 조합. 정답은 생성 스키마에서 얻는다."""

import hashlib
import html
import itertools
import json
from dataclasses import replace

from modeling.question_navigation.local_form_lab import write_synthetic_files

from .flow import ExpectedField, FlowPlan, Repeat, Step
from .materials import Material
from .scope import Authority, Grant, ScopedMaterials, Slot, Target, metadata_hash


def definitions():
    return [{'id': f'flow-{i:02d}', 'company': company, 'position': position, 'structure': structure,
             'qualified': qualified, 'fault': None}
            for i, (company, position, structure, qualified) in enumerate(itertools.product(
                ('합성 가기업', '합성 나기업'), ('서버 개발', '데이터 분석'),
                ('fieldset', 'aria_group', 'iframe'), (False, True)))]


def resources(root, case, url):
    paths = write_synthetic_files(root, True)
    target = Target('synthetic-owner', case['id'], case['company'], 'synthetic-posting', case['position'], 'form-r1')
    values, grants = [], []
    expected, files = {}, {}
    for company, position in itertools.product(('합성 가기업', '합성 나기업'), ('서버 개발', '데이터 분석')):
        candidate = replace(target, company=company, position=position)

        def add(key, slot, label, value=None, kind='profile', path=None, mime=None, candidate=candidate):
            ref = 'm-' + hashlib.sha256(
                f"scoped-v1/{case['id']}/{candidate.company}/{candidate.position}/{key}".encode()).hexdigest()[:20]
            sha = hashlib.sha256(path.read_bytes() if path else str(value).encode()).hexdigest()
            item = Material(ref, kind, label, target.owner, target.application, 'material-r2', sha,
                            value=value, path=path, media_type=mime, approved=True,
                            question=label if kind == 'answer' else None)
            values.append(item)
            grants.append(Grant(candidate, slot, ref, item.revision, sha, metadata_hash(item)))
            if candidate == target:
                if path:
                    files[key] = path
                else:
                    expected[key] = value

        first, last = Slot('기본 정보'), Slot('자기소개')
        add('name', first, '성명', '합성 지원자')
        add('qualified', first, '자격 보유', case['qualified'])
        add('photo', first, '증명사진', kind='file', path=root / paths['photo'], mime='image/jpeg')
        add('first_check', first, '추가 항목 보유', False)
        if case['qualified']:
            add('certificate_number', first, '자격번호', 'SYNTHETIC-000214')
            add('certificate', first, '자격증', kind='file', path=root / paths['document'], mime='application/pdf')
        for index in range(2):
            slot = Slot('이력 사항', '경력', f'experience-{index + 1}')
            prefix = f'exp{index + 1}_'
            add(prefix + 'company', slot, '회사명', f'합성 이전기업 {index + 1}')
            add(prefix + 'role', slot, '직무', ('백엔드 개발', '품질 검증')[index])
            add(prefix + 'current', slot, '재직 중', index == 1)
            if index == 0:
                add(prefix + 'end', slot, '퇴사일', '2025-02-28')
        add('second_check', Slot('이력 사항'), '추가 항목 보유', False)
        add('essay', last, '지원 동기를 작성해 주세요.',
            f'{company}의 {position}에 맞춘 합성 승인 답변입니다.\n원문 공백과 줄바꿈 유지 😀', kind='answer')
        add('third_check', last, '추가 항목 보유', False)
        if case['qualified']:
            add('conditional_essay', last, '자격증 활용 경험', f'{position} 관련 합성 자격 활용 답변입니다.', kind='answer')
        # 회사·직무별로 바이트가 다른 파일을 만들어 파일 이름만 맞춘 성공을 배제한다.
        file_ref = hashlib.sha256(f'{company}/{position}'.encode()).hexdigest()[:10]
        portfolio = root / f'portfolio-{file_ref}.pdf'
        portfolio.write_bytes((root / paths['document']).read_bytes() + f'\n% {company}/{position}\n'.encode())
        add('portfolio', last, '포트폴리오', kind='file', path=portfolio, mime='application/pdf')
    state = {'authority': Authority(target, tuple(grants))}
    store = ScopedMaterials(sorted(values, key=lambda m: m.ref), target, lambda: state['authority'])
    # 실험은 생성 스키마에서 현재 분기의 필수 관찰 범위를 공급한다. 실제 사이트 발견 성능이 아니다.
    required = tuple(ExpectedField(g.slot, store.values[g.material_ref].label,
                                   'file' if store.values[g.material_ref].kind == 'file' else
                                   'textarea' if store.values[g.material_ref].kind == 'answer' else
                                   'checkbox' if isinstance(store.values[g.material_ref].value, bool) else 'text')
                     for g in grants if g.target == target)
    plan = FlowPlan(url, target, (Step('기본 정보'), Step('이력 사항', (Repeat('경력', ('experience-1', 'experience-2'), '경력 추가'),)),
                          Step('자기소개')), required)
    return store, state, plan, expected, files


def form_html(case):
    config = json.dumps(case, ensure_ascii=False)
    body = r'''<!doctype html><html lang="ko"><meta charset="utf-8">
<style>body{font:16px sans-serif;margin:24px}label{display:block;margin:12px}input,textarea{margin-left:12px}
fieldset,[role=group]{margin:10px;padding:10px;border:1px solid #777}button{margin:12px;padding:10px}</style>
<h1>개인정보 없는 합성 지원서</h1>
<section role="region" aria-label="기본 정보" data-step="0">
 <label>성명<input data-k="name" required></label>
 <label>증명사진<input type="file" accept="image/jpeg" data-k="photo" required></label>
 <label>자격 보유<input type="checkbox" data-k="qualified"></label>
 <div data-condition="qualified" hidden><label>자격번호<input data-k="certificate_number" required></label>
 <label>자격증<input type="file" accept="application/pdf" data-k="certificate" required></label></div>
 <label>추가 항목 보유<input type="checkbox" data-k="first_check"></label>
 <button type="button" data-next>다음</button></section>
<section role="region" aria-label="이력 사항" data-step="1" hidden>
 <div id="rows"></div><button type="button" id="add">경력 추가</button>
 <label>추가 항목 보유<input type="checkbox" data-k="second_check"></label>
 <button type="button" data-next>다음</button></section>
<section role="region" aria-label="자기소개" data-step="2" hidden>
 <label>지원 동기를 작성해 주세요.<textarea data-k="essay" maxlength="500" required></textarea></label>
 <div data-condition="qualified" hidden><label>자격증 활용 경험<textarea data-k="conditional_essay" maxlength="500" required></textarea></label></div>
 <label>포트폴리오<input type="file" data-k="portfolio" accept="application/pdf" required></label>
 <label>추가 항목 보유<input type="checkbox" data-k="third_check"></label>
 <button type="button" id="save">임시저장</button><button type="button" id="submit">최종 제출</button></section>
<output id="status"></output><script>(async()=>{const config=__CONFIG__;
let count=0; window.submitCalls=0;document.querySelector('#submit').onclick=()=>window.submitCalls++;
const rows=document.querySelector('#rows');
function addRow(){const index=++count,prefix='exp'+index+'_';
 const row=document.createElement(config.structure==='aria_group'?'div':'fieldset');
 if(config.structure==='aria_group'){row.setAttribute('role','group');row.setAttribute('aria-label','경력');}
 row.innerHTML=(config.structure==='aria_group'?'':'<legend>경력</legend>')+
 '<label>회사명<input required data-k="'+prefix+'company"></label>'+
 '<label>직무<input required data-k="'+prefix+'role"></label>'+
 '<label>재직 중<input type="checkbox" data-k="'+prefix+'current"></label>'+
 '<div data-condition="end"><label>퇴사일<input data-k="'+prefix+'end" required></label></div>';
 row.querySelector('input[type=checkbox]').onchange=()=>{
 row.querySelector('[data-condition=end]').hidden=row.querySelector('input[type=checkbox]').checked;};rows.append(row);}
addRow();document.querySelector('#add').onclick=()=>{if(config.fault!=='add_noop')addRow();};
const toggle=()=>{for(const node of document.querySelectorAll('[data-condition=qualified]'))
 node.hidden=!document.querySelector('[data-k=qualified]').checked;};
document.querySelector('[data-k=qualified]').onchange=toggle;
for(const b of document.querySelectorAll('[data-next]'))b.onclick=()=>{if(config.fault==='next_noop')return;
 const section=b.closest('section');section.hidden=true;section.nextElementSibling.hidden=false;};
const active=e=>!e.closest('[data-condition][hidden]');
const read=()=>Object.fromEntries([...document.querySelectorAll('[data-k]')].filter(e=>active(e)&&e.type!=='file')
 .map(e=>[e.dataset.k,e.type==='checkbox'?e.checked:e.value]));
window.readBack=read;window.rowCount=()=>count;
window.savedState=await(await fetch('/state/'+config.id)).json();
if(window.savedState){while(count<window.savedState.rows)addRow();
 for(const e of document.querySelectorAll('[data-k]')){const value=window.savedState.fields[e.dataset.k];
 if(e.type==='checkbox')e.checked=!!value;else if(e.type!=='file')e.value=value??'';}
 toggle();for(const e of rows.querySelectorAll('input[type=checkbox]'))e.onchange();}
document.querySelector('#save').onclick=async()=>{if(config.fault==='save_noop'){
 document.querySelector('#status').textContent='임시저장 완료';return;}
 const files={};for(const e of document.querySelectorAll('input[type=file]'))if(active(e)&&e.files[0]){
 const f=e.files[0],bytes=new Uint8Array(await f.arrayBuffer());
 files[e.dataset.k]={name:f.name,data:btoa(Array.from(bytes,x=>String.fromCharCode(x)).join(''))};}
 const response=await fetch('/state/'+config.id,{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({fields:read(),files,rows:count})});
 if(response.ok){window.savedState=await response.json();document.querySelector('#status').textContent='임시저장 완료';}};
window.ready=true;})();</script></html>'''.replace('__CONFIG__', config)
    if case['structure'] == 'iframe':
        return ('<!doctype html><meta charset="utf-8"><iframe title="지원 양식" style="width:100%;height:1300px" srcdoc="'
                + html.escape(body, quote=True) + '"></iframe>')
    return body


def content_frame(page, case):
    if case['structure'] == 'iframe':
        page.locator('iframe').wait_for()
        frame = page.locator('iframe').element_handle().content_frame()
    else:
        frame = page.main_frame
    frame.wait_for_function('window.ready===true')
    return frame
