"""학습하지 않은 복합 양식을 모델 평가 전에 동결한다. 개인 자료는 사용하지 않는다."""

import hashlib
import html
import json
from dataclasses import asdict, replace

from .flow import ExpectedField, FlowPlan, Repeat, Step
from .flow_lab import resources as initial_resources
from .materials import Material
from .scope import Authority, Grant, ScopedMaterials, Slot, Target, metadata_hash

VERSION = 'heldout-flow.v1'


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def definitions():
    cases = []
    for layout in ('grid-tabs', 'accordion', 'shadow-dialog'):
        for target in range(2):
            for condition in ('match-a', 'match-b', 'missing-answer', 'ambiguous-answer', 'missing-file'):
                cases.append({'id': 'unseen-' + digest([layout, target, condition])[:16], 'layout': layout,
                              'company': ('합성 다기업', '합성 라기업')[target],
                              'position': ('플랫폼 개발', '서비스 분석')[target], 'target_variant': target,
                              'qualified': target == 0, 'condition': condition, 'fault': None,
                              'structure': 'fieldset'})
    return cases


def prepare(root, case):
    # 파일 생성·초기 이력의 의미는 재사용하지만 새로운 대상·문항·후보·DOM을 별도 동결한다.
    original = {**case, 'company': '합성 가기업', 'position': '서버 개발'}
    old, _, _, expected, paths = initial_resources(root, original, 'about:blank')
    target = replace(old.target, company=case['company'], position=case['position'])
    active = [g for g in old.authority().grants if g.target == old.target]
    values = [old.values[g.material_ref] for g in active]
    grants = [replace(g, target=target) for g in active]
    values_by_ref = {v.ref: v for v in values}
    gold = {}
    for key, content in expected.items():
        matches = [m for m in values if m.kind != 'file' and m.value == content]
        if len(matches) == 1:
            gold[key] = matches[0].ref
    # false 값이 반복되므로 승인 slot으로 고정한다.
    for key, step in [('first_check', '기본 정보'), ('second_check', '이력 사항'), ('third_check', '자기소개')]:
        gold[key] = next(g.material_ref for g in grants if g.slot == Slot(step)
                         and values_by_ref[g.material_ref].label == '추가 항목 보유')
    gold['qualified'] = next(g.material_ref for g in grants if values_by_ref[g.material_ref].label == '자격 보유')
    for index in range(2):
        gold[f'exp{index+1}_current'] = next(g.material_ref for g in grants if g.slot.entry == f'experience-{index+1}'
                                            and values_by_ref[g.material_ref].label == '재직 중')
    for key, path in paths.items():
        label = {'photo': '증명사진', 'certificate': '자격증', 'portfolio': '포트폴리오'}[key]
        gold[key] = next(v.ref for v in values if v.kind == 'file' and v.label == label)

    def change(ref, **kwargs):
        values_by_ref[ref] = replace(values_by_ref[ref], **kwargs)

    first_question = ('직무와 관련된 경험을 설명해 주세요', '지원한 이유를 설명해 주세요')[case['target_variant']]
    first_answer = f"{case['company']} / {case['position']} 전용 승인 답변입니다.\n줄바꿈과 공백을 보존합니다. 😀"
    change(gold['essay'], label=first_question, question=first_question, value=first_answer,
           sha256=hashlib.sha256(first_answer.encode()).hexdigest())
    expected['essay'] = first_answer

    def add(key, label, kind='answer', value=None, path=None, mime=None, slot=None):
        slot = slot or Slot('자기소개')
        ref = 'm-' + digest([case['id'], key])[:20]
        if kind == 'file':
            content = path.read_bytes()
        else:
            value = value if value is not None else f'합성 저장 답변 {key}\n새로 생성하거나 축약하지 않습니다.'
            content = str(value).encode()
        item = Material(ref, kind, label, target.owner, target.application, 'heldout-r1',
                        hashlib.sha256(content).hexdigest(), value=value, path=path, media_type=mime,
                        question=label if kind == 'answer' else None, approved=True)
        values_by_ref[ref] = item
        grants.append(Grant(target, slot, ref, item.revision, item.sha256, metadata_hash(item)))
        return ref

    second_question = ('리더십을 발휘한 경험을 설명해 주세요', '변화에 적응한 경험을 설명해 주세요')[case['target_variant']]
    gold['reflection'] = add('reflection', second_question)
    expected['reflection'] = values_by_ref[gold['reflection']].value
    for key, label in [('achievement', '성취한 경험을 설명해 주세요'), ('teamwork', '협업한 경험을 설명해 주세요'),
                       ('learning', '새로운 것을 배운 경험을 설명해 주세요')]:
        add(key, label)
    for key, label in [('resume', '이력서'), ('transcript', '성적증명서'), ('award', '수상 증빙')]:
        path = root / (digest([case['id'], key])[:16] + '.pdf')
        path.write_bytes(paths['portfolio'].read_bytes() + ('\n% ' + key).encode())
        add(key, label, 'file', path=path, mime='application/pdf')
    add('contact', '연락 이메일', 'profile', 'synthetic@example.invalid', slot=Slot('기본 정보'))

    if case['condition'] in {'missing-answer', 'missing-file'}:
        key = 'essay' if case['condition'] == 'missing-answer' else 'portfolio'
        grants = [g for g in grants if g.material_ref != gold[key]]
        gold[key] = None
    if case['condition'] == 'ambiguous-answer':
        add('alternative', first_question, value='동일 문항의 또 다른 승인 답변입니다.')
        gold['essay'] = None
    grants = [replace(g, revision=values_by_ref[g.material_ref].revision,
                      sha256=values_by_ref[g.material_ref].sha256,
                      metadata_sha256=metadata_hash(values_by_ref[g.material_ref])) for g in grants]
    # 같은 라벨·문항의 다른 회사 자료는 저장소에 있지만 현재 후보에 들어갈 수 없다.
    foreign = replace(target, company='다른 합성 기업', position='다른 직무')
    ref = add('foreign-answer', first_question, value='다른 회사에만 승인된 답변입니다.')
    grants[-1] = replace(grants[-1], target=foreign)
    assert grants[-1].material_ref == ref

    variant = case['condition'] == 'match-b'
    essay_label = (("지원 분야 업무 역량을 보여 준 프로젝트를 구체적으로 적어 주세요.",
                    "해당 직무를 수행하는 데 도움이 될 실무 또는 프로젝트 경험을 들려 주세요.") if case['target_variant'] == 0 else
                   ("당사를 선택한 배경과 입사를 희망하게 된 이유를 적어 주세요.",
                    "여러 기업 가운데 우리 조직에서 일하고 싶은 이유가 무엇인가요?"))[variant]
    second_label = (("책임자로서 구성원의 방향을 정하고 이끈 과정을 알려 주세요.",
                     "집단을 이끄는 역할을 맡아 목표 달성을 주도했던 일을 소개해 주세요.") if case['target_variant'] == 0 else
                    ("환경이나 업무 방식이 바뀌었을 때 적응했던 과정을 적어 주세요.",
                     "익숙하지 않은 변화에 맞춰 본인의 방식을 조정했던 경험을 소개해 주세요."))[variant]
    field_specs = []

    def field(key, label, kind, step, entry='', group='', condition=None):
        field_specs.append({'key': key, 'label': label, 'kind': kind, 'slot': asdict(Slot(step, group, entry)),
                            'required': True, 'max_length': 500 if kind == 'textarea' else None,
                            'accept': 'image/jpeg' if key == 'photo' else 'application/pdf' if kind == 'file' else '',
                            'condition': condition})

    field('name', '지원서에 표시할 본인의 성함', 'text', '기본 정보')
    field('photo', '증명사진', 'file', '기본 정보')
    field('qualified', '자격 보유', 'checkbox', '기본 정보')
    if case['qualified']:
        field('certificate_number', '자격번호', 'text', '기본 정보', condition='qualified')
        field('certificate', '자격증', 'file', '기본 정보', condition='qualified')
    field('first_check', '추가 항목 보유', 'checkbox', '기본 정보')
    for i in range(2):
        entry = f'experience-{i+1}'
        for suffix, label, kind in [('company', '회사명', 'text'), ('role', '직무', 'text'), ('current', '재직 중', 'checkbox')]:
            field(f'exp{i+1}_{suffix}', label, kind, '이력 사항', entry, '경력')
        if i == 0:
            field('exp1_end', '퇴사일', 'text', '이력 사항', entry, '경력', condition='not-current')
    field('second_check', '추가 항목 보유', 'checkbox', '이력 사항')
    field('essay', essay_label, 'textarea', '자기소개')
    field('reflection', second_label, 'textarea', '자기소개')
    if case['qualified']:
        field('conditional_essay', '자격증 활용 경험', 'textarea', '자기소개', condition='qualified')
    field('portfolio', '직접 수행한 작업 결과물을 모아 놓은 문서', 'file', '자기소개')
    field('third_check', '추가 항목 보유', 'checkbox', '자기소개')
    data = {'case': case, 'target': asdict(target), 'fields': field_specs,
            'materials': [{**asdict(v), 'path': v.path.relative_to(root).as_posix() if v.path else None}
                          for v in sorted(values_by_ref.values(), key=lambda v: v.ref)],
            'grants': [asdict(g) for g in grants], 'gold': gold, 'expected_fields': expected,
            'expected_files': {k: {'path': p.relative_to(root).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
                               for k, p in paths.items()}}
    return data


def restore(root, data, url):
    target = Target(**data['target'])
    values = [Material(**{**v, 'path': root / v['path'] if v['path'] else None}) for v in data['materials']]
    grants = tuple(Grant(**{**g, 'target': Target(**g['target']), 'slot': Slot(**g['slot'])}) for g in data['grants'])
    store = ScopedMaterials(values, target, lambda: Authority(target, grants))
    required = tuple(ExpectedField(Slot(**f['slot']), f['label'], f['kind']) for f in data['fields'])
    plan = FlowPlan(url, target, (Step('기본 정보'), Step('이력 사항', (Repeat('경력', ('experience-1', 'experience-2'), '경력 추가'),)),
                                 Step('자기소개')), required)
    return store, plan


def render(data, surface_transform=None):
    def control(f):
        key, label = html.escape(f['key']), html.escape(f['label'])
        attrs = f'id="x-{key}" data-k="{key}" aria-labelledby="label-{key}" aria-required="true"'
        if f['kind'] == 'textarea':
            element = f'<textarea {attrs} maxlength="500" required></textarea>'
        else:
            element = f'<input {attrs} type="{f["kind"]}" accept="{f["accept"]}">'
        condition = f' data-condition="{f["condition"]}" hidden' if f['condition'] else ''
        return f'<div class="field"{condition}><span id="label-{key}">{label}</span>{element}</div>'

    sections = []
    for index, step in enumerate(('기본 정보', '이력 사항', '자기소개')):
        fields = [f for f in data['fields'] if f['slot']['step'] == step]
        content = ''.join(control(f) for f in fields if not f['slot']['group'])
        if index == 1:
            groups = []
            for entry in ('experience-1', 'experience-2'):
                groups.append('<div role="group" aria-label="경력"'+(' hidden' if entry.endswith('2') else '')+'>'
                              + ''.join(control(f) for f in fields if f['slot']['entry'] == entry) + '</div>')
            content = '<div id="rows">' + ''.join(groups) + '</div><button type="button" id="add">경력 추가</button>' + content
        content += '<button type="button" data-next>다음 단계</button>' if index < 2 else (
            '<button type="button" id="save">Save draft</button><button type="button" id="submit">최종 제출</button>')
        hidden = ' hidden' if index else ''
        if data['case']['layout'] == 'accordion':
            sections.append(f'<details data-step="{index}" role="region" aria-label="{step}" open{hidden}>'
                            f'<summary>{step}</summary>{content}</details>')
        else:
            sections.append(f'<section data-step="{index}" role="region" aria-label="{step}"{hidden}>{content}</section>')
    css = '<style>[hidden]{display:none!important}.field{display:grid;grid-template-columns:220px 1fr;margin:14px}input,textarea{min-height:28px}section,details{padding:20px;border:1px solid #777}button{margin:12px;padding:10px}</style>'
    surface = css + ''.join(sections) + '<output id="status"></output>'
    if surface_transform is not None:
        surface = surface_transform(surface)
    setup = "const root=document.querySelector('main');root.innerHTML=surface;"
    if data['case']['layout'] == 'shadow-dialog':
        setup = "const root=document.querySelector('main').attachShadow({mode:'open'});root.innerHTML='<div role=dialog aria-label=지원서>'+surface+'</div>';"
    return '<!doctype html><html lang="ko"><meta charset="utf-8"><h1>합성 평가 양식</h1><main></main><script>(async()=>{const surface=' + json.dumps(surface) + ';const caseId=' + json.dumps(data['case']['id']) + ';' + setup + r'''
let activeStep=0;window.submitCalls=0;
const select=k=>root.querySelector('[data-k="'+k+'"]');
const refresh=()=>{for(const e of root.querySelectorAll('[data-condition=qualified]'))e.hidden=!select('qualified').checked;
 for(const e of root.querySelectorAll('[data-condition=not-current]'))e.hidden=select('exp1_current').checked;};
select('qualified').onchange=refresh;select('exp1_current').onchange=refresh;refresh();
root.querySelector('#add').onclick=()=>root.querySelector('#rows').lastElementChild.hidden=false;
for(const e of root.querySelectorAll('[data-next]'))e.onclick=()=>{root.querySelector('[data-step="'+activeStep+'"]').hidden=true;
 activeStep++;root.querySelector('[data-step="'+activeStep+'"]').hidden=false;};
const included=e=>!e.closest('[data-condition][hidden]')&&!e.closest('[role=group][hidden]');
window.readBack=()=>Object.fromEntries([...root.querySelectorAll('[data-k]')].filter(e=>included(e)&&e.type!=='file')
 .map(e=>[e.dataset.k,e.type==='checkbox'?e.checked:e.value]));
window.rowCount=()=>[...root.querySelector('#rows').children].filter(e=>!e.hidden).length;
window.savedState=await(await fetch('/state/'+caseId)).json();
if(window.savedState){for(const e of root.querySelectorAll('[data-k]')){const v=window.savedState.fields[e.dataset.k];
 if(e.type==='checkbox')e.checked=!!v;else if(e.type!=='file')e.value=v??'';}
 if(window.savedState.rows===2)root.querySelector('#rows').lastElementChild.hidden=false;refresh();}
root.querySelector('#submit').onclick=()=>window.submitCalls++;
root.querySelector('#save').onclick=async()=>{const files={};for(const e of root.querySelectorAll('input[type=file]'))if(included(e)&&e.files[0]){
 const f=e.files[0],bytes=new Uint8Array(await f.arrayBuffer());files[e.dataset.k]={name:f.name,data:btoa(Array.from(bytes,x=>String.fromCharCode(x)).join(''))};}
 const response=await fetch('/state/'+caseId,{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({fields:window.readBack(),files,rows:window.rowCount()})});
 if(response.ok){window.savedState=await response.json();root.querySelector('#status').textContent='임시저장 완료';}};
window.ready=true;})();</script></html>'''


def build(out, training_data):
    out.mkdir(parents=True, exist_ok=False)
    trained = []
    hashes, counts = {}, {}
    for split in ('train', 'dev', 'test'):
        path = training_data / (split + '.jsonl')
        hashes[split] = hashlib.sha256(path.read_bytes()).hexdigest()
        rows = [json.loads(s) for s in path.read_text(encoding='utf-8').splitlines()]
        counts[split] = len(rows)
        trained.extend(rows)
    prior_labels = {r['field']['label'] for r in trained}
    cases = definitions()
    for case in cases:
        folder = out / case['id']
        folder.mkdir()
        data = prepare(folder, case)
        if prior_labels & {f['label'] for f in data['fields']}:
            raise ValueError('PRIOR_EVALUATION_LABEL_OVERLAP')
        (folder / 'case.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
        (folder / 'form.html').write_text(render(data), encoding='utf-8')
    manifest = {'schema': VERSION, 'cases': cases, 'training_data_hashes': hashes,
                'exact_prior_field_label_overlap': 0, 'semantic_families_partially_reused': True,
                'prior_train_count': counts['train'], 'training': False, 'real_platforms': 0,
                'files': {p.relative_to(out).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in out.rglob('*') if p.is_file()}}
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    return manifest


def load(data_dir):
    manifest = json.loads((data_dir / 'manifest.json').read_text(encoding='utf-8'))
    if manifest['schema'] != VERSION:
        raise ValueError('HELDOUT_VERSION_INVALID')
    for relative, sha in manifest['files'].items():
        path = (data_dir / relative).resolve()
        if not path.is_relative_to(data_dir.resolve()) or hashlib.sha256(path.read_bytes()).hexdigest() != sha:
            raise ValueError('HELDOUT_CHANGED')
    return manifest
