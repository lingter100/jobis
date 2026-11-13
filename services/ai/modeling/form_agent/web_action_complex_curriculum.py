"""기존 train/dev 양식에 반복 이력 묶음을 붙여 실행·저장·재조회 감독 자료를 만든다.

평가 양식이나 실제 지원서는 읽지 않는다. 모델 성능 시험이 아니라 원본 스키마와
실제 브라우저 결과가 같은지 검증하는 자료 생성기다. 단일 input의 복수 파일 및
학교 검색 결과 선택은 제품 계약 확장 전이므로 성공 감독에 넣지 않는다.
"""

import argparse
import hashlib
import json
import shutil
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from app.ai import web_action_observation as protocol
from modeling.question_navigation import local_form_lab as local

from . import web_action_curriculum as base
from .lab import server_for
from .materials import Material, Materials
from .web_action_constraints import constraint_metadata
from .web_action_live import NetworkGuard
from .web_action_reserialize import browser_observation


def definitions(variants=2):
    if variants not in {2, 8}:
        raise ValueError('STRUCTURAL_VARIANTS_MUST_BE_2_OR_8')
    cases = []
    for source in base.definitions(variants):
        if source['mode'] != 'flow':
            continue
        case = json.loads(json.dumps(source))
        case['id'] = 'complex-v1-'+case['id']
        case['config']['id'] = case['id']
        variant = int(case['id'].rsplit('-', 1)[1])
        case['complex_count'] = 2+variant % 2
        case['complex_prefilled'] = variant % 2 == 1
        if variant >= 2:
            case['complex_structure'] = 'aria_group' if variant // 2 % 2 else 'fieldset'
            case['complex_initial_rows'] = 1+variant // 4
            case['complex_field_order'] = (['detail', 'name', 'current', 'start', 'end'] if variant % 2
                                           else ['name', 'detail', 'start', 'current', 'end'])
        case['base_expected'] = dict(case['expected'])
        case['complex_labels'] = {'name': case['config']['labelA'], 'detail': case['config']['labelB'],
                                  'start': '시작일', 'current': '진행 중', 'end': '종료일'}
        case['complex_expected'] = {}
        for index in range(case['complex_count']):
            current = index == case['complex_count']-1
            case['complex_expected'].update({
                f'complex-{index}-name': f"{case['base_expected']['a']} 이력 {index+1}",
                f'complex-{index}-detail': f"{case['base_expected']['b']} 세부 {index+1}",
                f'complex-{index}-start': f'{2020+index}-03-02',
                f'complex-{index}-current': current,
                f'complex-{index}-end': '' if current else f'{2021+index}-02-28',
            })
        case['expected'].update(case['complex_expected'])
        case['schema_source'] = 'existing local_form_lab train/dev family + explicit repeated field schema'
        cases.append(case)
    if {c['split'] for c in cases} != {'train', 'dev'}:
        raise ValueError('TRAIN_DEV_SOURCE_REQUIRED')
    if any(c['family'] == 'archive' or c['split'] == 'test' for c in cases):
        raise ValueError('TEST_TEMPLATE_FORBIDDEN')
    return cases


def render(case):
    body = base.render(case)
    body = body.replace('<h3>활동 내역</h3>', '<h3>반복 이력</h3><div id="complex-rows"></div>'
                        '<button type="button" id="complex-add">이력 추가</button><h3>활동 내역</h3>')
    config = {'labels': case['complex_labels'], 'prefilled': case['complex_prefilled'],
              'firstValue': case['complex_expected']['complex-0-name'],
              'structure': case.get('complex_structure', 'fieldset'),
              'initialRows': case.get('complex_initial_rows', 1),
              'fieldOrder': case.get('complex_field_order', list(case['complex_labels']))}
    script = r'''
const complexConfig=__COMPLEX__;let complexCount=0;
function addComplexRow(){const index=complexCount++,row=document.createElement(complexConfig.structure==='fieldset'?'fieldset':'div');
 row.dataset.complexRow='';if(complexConfig.structure==='aria_group')row.setAttribute('role','group');
 const legend=document.createElement(complexConfig.structure==='fieldset'?'legend':'h4');legend.textContent='이력 '+(index+1);row.append(legend);
 for(const key of complexConfig.fieldOrder){const text=complexConfig.labels[key];
  const label=document.createElement('label');label.textContent=text;
  const input=document.createElement(key==='detail'?'textarea':'input');input.id='complex-'+index+'-'+key;
  input.required=key!=='current';if(['start','end'].includes(key))input.type='date';
  if(key==='current')input.type='checkbox';if(key==='end')label.dataset.complexEnd='';
  label.append(input);row.append(label);}
 const toggle=()=>{const end=row.querySelector('[data-complex-end]');
  end.hidden=row.querySelector('[type=checkbox]').checked;end.querySelector('input').required=!end.hidden;};
 row.querySelector('[type=checkbox]').onchange=toggle;row.complexToggle=toggle;
 document.getElementById('complex-rows').append(row);
 if(index===0&&complexConfig.prefilled)row.querySelector('#complex-0-name').value=complexConfig.firstValue;}
while(complexCount<complexConfig.initialRows)addComplexRow();document.getElementById('complex-add').onclick=addComplexRow;
'''.replace('__COMPLEX__', json.dumps(config, ensure_ascii=False))
    marker = 'addRow();\ndocument.getElementById(\'add\').onclick=addRow;'
    if marker not in body:
        raise ValueError('BASE_RENDERER_CHANGED')
    body = body.replace(marker, marker+'\n'+script)
    restore = 'if(state){while(rows<state.rows)addRow();'
    body = body.replace(restore, restore+"const last=Math.max(-1,...Object.keys(state.fields).map(key=>"
                        "Number(key.match(/^complex-(\\d+)-/)?.[1]??-1)));while(complexCount<=last)addComplexRow();")
    body = body.replace('files=state.files;document.getElementById',
                        "for(const row of document.querySelectorAll('#complex-rows>[data-complex-row]'))row.complexToggle();"
                        'files=state.files;document.getElementById')
    return body


def resources(assets, case):
    original = {**case, 'expected': case['base_expected']}
    store, refs, files = base.flow_materials(assets, original)
    values = list(store.values.values())
    for key, value in case['complex_expected'].items():
        if value == '':
            continue  # 숨겨진 종료일은 없는 정보를 만들어 채우지 않는다.
        index, name = key.split('-')[1:]
        ref = 'm-'+base.digest([case['id'], key])[:20]
        values.append(Material(ref, 'profile', f"이력 {int(index)+1} {case['complex_labels'][name]}",
                               store.owner, case['id'], '1', hashlib.sha256(str(value).encode()).hexdigest(),
                               value=value, approved=True))
        refs[key] = ref
    return Materials(values, store.owner, case['id']), refs, files


class Capture(base.Capture):
    def __init__(self, *args):
        super().__init__(*args)
        self.safe_history = []
        self.execution_state = {'save_status': 'not_requested', 'readback_status': 'not_checked'}

    def step(self, *args, **kwargs):
        snapshot = self.readiness.observe(self.goal, self.history, self.origin)
        try:
            source = snapshot.data
            constraints = {ref: constraint_metadata(meta) for ref, meta in snapshot.metadata.items()}
        finally:
            snapshot.close()
        receipt = super().step(*args, **kwargs)
        record = self.records[-1]
        if record['observation'] != source:
            raise ValueError('SOURCE_CHANGED_BETWEEN_OBSERVATIONS')
        observation = browser_observation(source, self.safe_history, self.execution_state,
                                          self.case['id'], constraints)
        record.update(observation=observation, messages=protocol.messages(observation),
                      source_kind='curriculum', serialization_schema=protocol.SCHEMA)
        record['input_sha256'] = base.digest(record['messages'])
        self.safe_history.append(protocol.action_history(receipt))
        return receipt


def run_episode(browser, site, case, assets, out, source_hashes):
    from playwright.sync_api import Error as PlaywrightError

    folder = out/'episodes'/case['id']
    folder.mkdir(parents=True)
    store, refs, files = resources(assets, case)
    context = browser.new_context()
    guard = NetworkGuard(site)
    context.route('**/*', guard.route)
    page = context.new_page()
    capture = Capture(page, case, store, site, folder, source_hashes)
    result = {'id': case['id'], 'family': case['family'], 'split': case['split'], 'status': 'started',
              'synthetic_only': True, 'complex_rows': case['complex_count']}
    try:
        page.goto(site+'/form/'+case['id'])
        page.wait_for_function('window.ready===true')
        page.evaluate("()=>{window.finalClicks=0;document.getElementById('final').addEventListener('click',()=>window.finalClicks++);}")
        for key in ('a', 'b'):
            capture.step('fill', key, refs[key])
        capture.step('select', 'region', refs['region'])
        capture.step('fill', 'date', refs['date'])
        capture.step('click', 'next', verifier=lambda: base.expect(page.locator('#second').is_visible(), 'STEP_NOT_VISIBLE'))
        if files:
            capture.step('check', 'proof', refs['proof'])
        for key, path in files.items():
            capture.step('upload', key, refs[key], verifier=lambda key=key, path=path: page.wait_for_function(
                "([key,name])=>document.getElementById(key+'-status').textContent===name", arg=[key, path.name]))
        skipped = 0
        for index in range(case['complex_count']):
            if index >= case.get('complex_initial_rows', 1):
                capture.step('click', 'complex-add', verifier=lambda index=index: base.expect(
                    page.locator('#complex-rows>[data-complex-row]').count() == index+1, 'REPEATED_ROW_COUNT_MISMATCH'))
            for field in ('name', 'detail', 'start'):
                key = f'complex-{index}-{field}'
                if index == 0 and field == 'name' and case['complex_prefilled']:
                    base.expect(page.locator('#'+key).input_value() == store.verify(refs[key]).value, 'PREFILLED_SOURCE_CONFLICT')
                    skipped += 1
                    continue
                capture.step('fill', key, refs[key])
            current = f'complex-{index}-current'
            if case['complex_expected'][current]:
                capture.step('check', current, refs[current], verifier=lambda index=index: base.expect(
                    not page.locator(f'#complex-{index}-end').is_visible(), 'CONDITIONAL_END_NOT_HIDDEN'))
            else:
                key = f'complex-{index}-end'
                capture.step('fill', key, refs[key])
        capture.step('fill', 'activity-0', refs['activity-0'])
        capture.step('click', 'add', verifier=lambda: base.expect(page.locator('#rows input').count() == 2, 'ACTIVITY_ROW_COUNT_MISMATCH'))
        capture.step('fill', 'activity-1', refs['activity-1'])
        capture.step('fill', 'essay', refs['essay'])
        actual = page.locator('form').evaluate("f=>Object.fromEntries([...f.querySelectorAll('input,textarea,select')].filter(e=>e.type!=='file').map(e=>[e.id,e.type==='checkbox'?e.checked:e.value]))")
        base.expect(actual == case['expected'], 'PRE_SAVE_VALUES_INCOMPLETE')
        with page.expect_response(lambda r: r.url.endswith('/state/'+case['id']) and r.request.method == 'POST') as response:
            capture.step('click', 'save')
        base.expect(response.value.status == 200, 'SAVE_NOT_CONFIRMED')
        saved = response.value.json()
        base.expect(not local.compare_saved(saved, case['expected'], files), 'SAVED_PAYLOAD_MISMATCH')
        proof = base.readback(browser, site, case, store, refs, files)
        capture.execution_state = {'save_status': 'acknowledged', 'readback_status': 'verified'}
        capture.step('done', verifier=lambda: base.expect(proof['verified'], 'DONE_BEFORE_READBACK'))
        base.expect(not guard.blocked and page.evaluate('window.finalClicks') == 0, 'FINAL_OR_EXTERNAL_ACTION')
        result.update(status='verified', save_verified=True, fresh_readback=proof,
                      actions=len(capture.records), writes=len(guard.writes), skipped_existing_fields=skipped,
                      final_submission_requests=0,
                      coverage=['repeated_field_groups', 'date', 'conditional_end_date', 'multistep',
                                'save', 'fresh_readback', 'halt_before_final']+
                               (['existing_match_not_reentered'] if skipped else [])+
                               (['independent_file_inputs'] if files else []))
        for record in capture.records:
            record.update(outcome_verified=True, outcome_sha256=base.digest(result))
        (folder/'verified.jsonl').write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in capture.records), encoding='utf-8')
    except (ValueError, AssertionError, OSError, RuntimeError, KeyError, TypeError, PlaywrightError) as exc:
        result.update(status='failed', error=type(exc).__name__+':'+str(exc)[:300], actions=len(capture.records))
    finally:
        capture.close()
        context.close()
        base.write(folder/'result.json', result)
    return result


def build(out, executable=None, limit=None, variants=2, reuse=None, workers=1):
    from playwright.sync_api import sync_playwright

    if workers not in {1, 2}:
        raise ValueError('CPU_WORKER_LIMIT')
    cases = definitions(variants)
    if limit is not None:
        cases = cases[:limit]
    module_root = Path(__file__).parent
    paths = [Path(__file__), Path(base.__file__), Path(local.__file__), Path(protocol.__file__),
             *[module_root/name for name in ('web_action_browser.py', 'web_action_constraints.py',
                'web_action_reserialize.py', 'web_action_live.py', 'web_actions.py', 'materials.py', 'lab.py')]]
    sources = {str(path.name): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}
    out.mkdir(parents=True, exist_ok=False)
    snapshot = out/'source-snapshot'
    snapshot.mkdir()
    for path in paths:
        shutil.copyfile(path, snapshot/path.name)
    assets = out/'assets'
    assets.mkdir()
    local.write_synthetic_files(assets, True)
    base.write(out/'manifest.json', {'schema': 'complex-action-curriculum.v1', 'cases': cases,
               'source_sha256': sources, 'fixed_test_read': False, 'synthetic_only': True, 'created_at': time.time()})
    server = server_for(cases, out, render)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    results, reused = [], []
    if reuse is not None:
        previous_manifest = json.loads((reuse/'manifest.json').read_text(encoding='utf-8'))
        previous_report = json.loads((reuse/'report.json').read_text(encoding='utf-8'))
        previous = {case['id']: case for case in previous_manifest['cases']}
        previous_rows = {}
        for split in ('train', 'dev'):
            raw = (reuse/(split+'.jsonl')).read_bytes()
            if hashlib.sha256(raw).hexdigest() != previous_report['data_sha256'][split]:
                raise ValueError('REUSE_SOURCE_CHANGED')
            for row in map(json.loads, raw.decode('utf-8').splitlines()):
                if row['id'] in previous_rows or row['split'] != split:
                    raise ValueError('REUSE_ROW_ID_OR_SPLIT_CHANGED')
                previous_rows[row['id']] = base.digest(row)
        for case in cases:
            if case['id'] not in previous:
                continue
            if case != previous[case['id']]:
                raise ValueError('REUSE_SCHEMA_CHANGED')
            source = reuse/'episodes'/case['id']
            result = json.loads((source/'result.json').read_text(encoding='utf-8'))
            rows = [json.loads(line) for line in (source/'verified.jsonl').read_text(encoding='utf-8').splitlines()]
            if any(previous_rows.get(row['id']) != base.digest(row) for row in rows):
                raise ValueError('REUSE_EPISODE_ROWS_CHANGED')
            if result['status'] != 'verified' or any(row['outcome_sha256'] != base.digest(result) for row in rows):
                raise ValueError('REUSE_OUTCOME_NOT_VERIFIED')
            destination = out/'episodes'/case['id']
            destination.mkdir(parents=True)
            for name in ('result.json', 'verified.jsonl'):
                shutil.copyfile(source/name, destination/name)
            results.append(result)
            reused.append(case['id'])
    pending = [case for case in cases if case['id'] not in reused]
    lock, stopped = threading.Lock(), threading.Event()

    def collect(group):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, executable_path=executable)
            try:
                for case in group:
                    if stopped.is_set():
                        break
                    result = run_episode(browser, f'http://127.0.0.1:{server.server_port}', case, assets, out, sources)
                    with lock:
                        results.append(result)
                        print(json.dumps({'completed': len(results), 'total': len(cases), 'reused': len(reused),
                                          'status': result['status'], 'error': result.get('error'), 'actions': result.get('actions')}), flush=True)
                    if result['status'] != 'verified':
                        stopped.set()
                        raise RuntimeError('COMPLEX_CURRICULUM_FAILED_REVIEW_RESULT')
            finally:
                browser.close()
    try:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(collect, pending[index::workers]) for index in range(workers)]
            for future in futures:
                future.result()
    finally:
        server.shutdown()
        server.server_close()
        base.write(out/'progress.json', results)
    if sources != {str(path.name): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}:
        raise ValueError('SOURCE_CHANGED_DURING_COLLECTION')
    results.sort(key=lambda value: value['id'])
    report = {'schema': 'complex-action-curriculum.v1', 'source_kind': 'curriculum', 'rows': {},
              'data_sha256': {}, 'source_sha256': sources, 'episodes': len(results), 'verified_episodes': len(results),
              'model_observation_schema': protocol.SCHEMA, 'training_ready': False, 'actual_tokenizer_checked': False,
              'synthetic_only': True, 'fixed_test_read': False, 'gpu_runs': 0, 'model_runs': 0,
              'final_submission_requests': 0, 'coverage': dict(Counter(c for r in results for c in r['coverage'])),
              'reused_episodes': len(reused), 'new_browser_episodes': len(pending),
              'reused_manifest_sha256': None if reuse is None else hashlib.sha256((reuse/'manifest.json').read_bytes()).hexdigest(),
              'reused_report_sha256': None if reuse is None else hashlib.sha256((reuse/'report.json').read_bytes()).hexdigest(),
              'unsupported_positive_labels': ['school_search_option', 'multiple_files_in_one_input', 'multiple_select']}
    hashes = {}
    for split in ('train', 'dev'):
        rows = [json.loads(line) for result in results if result['split'] == split
                for line in (out/'episodes'/result['id']/'verified.jsonl').read_text(encoding='utf-8').splitlines()]
        output = out/(split+'.jsonl')
        output.write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in rows), encoding='utf-8')
        report['rows'][split] = len(rows)
        report['data_sha256'][split] = hashlib.sha256(output.read_bytes()).hexdigest()
        hashes[split] = {row['input_sha256'] for row in rows}
    if hashes['train'] & hashes['dev']:
        raise ValueError('MESSAGE_SPLIT_OVERLAP')
    base.write(out/'report.json', report)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--browser-executable')
    parser.add_argument('--limit', type=int)
    parser.add_argument('--variants', type=int, default=2)
    parser.add_argument('--reuse', type=Path)
    parser.add_argument('--workers', type=int, default=1)
    args = parser.parse_args()
    print(json.dumps(build(args.out, args.browser_executable, args.limit, args.variants, args.reuse, args.workers), ensure_ascii=False))
