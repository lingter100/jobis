"""기존 train/dev 합성 양식을 공통 실행기로 재생해 결과 검증 행동 감독을 만든다."""

import argparse
import hashlib
import html
import json
import random
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from modeling.question_navigation import local_form_lab as local

from . import selection_dataset
from .lab import server_for
from .materials import Material, Materials
from .topics import topics
from .web_action_browser import ObservationReadiness, execute
from .web_action_live import NetworkGuard, history_line
from .web_actions import messages, validate_action


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')


def definitions(variants=8):
    """기존 학습/개발 분할을 보존하고 test 가족·평가 생성기를 참조하지 않는다."""
    topic = {t['key']: t for t in topics() if t['split'] in {'train', 'dev'}}
    cases = []
    for original in local.cases(variants):
        if original['split'] not in {'train', 'dev'}:
            continue
        case = json.loads(json.dumps(original))
        identifier = 'curriculum-flow-'+case['id']
        case.update(id=identifier, mode='flow')
        case['config']['id'] = identifier
        case['config']['fileAccept'] = {'photo': 'image/jpeg', 'document': 'application/pdf'}
        index = int(identifier.rsplit('-', 1)[1])
        document = topic[('graduation', 'transcript', 'resume')[index % 3]]
        case['file_topics'] = {'photo': topic['photo'], 'document': document}
        case['file_labels'] = {k: v['aliases'][index % len(v['aliases'])] for k, v in case['file_topics'].items()}
        case['schema_source'] = 'local_form_lab train/dev + existing train file topic aliases'
        cases.append(case)
    selected = {'name', 'school', 'motivation', 'photo', 'graduation', 'transcript', 'ethics', 'certificate'}
    for source in selection_dataset.definitions():
        if (source['split'] not in {'train', 'dev'} or source['topic']['key'] not in selected
                or source['variant'] != 0 or source['condition'] not in {'match', 'missing', 'ambiguous', 'constraint'}):
            continue
        case = json.loads(json.dumps(source))
        case.update(id='curriculum-single-'+source['id'], mode='single', family='single:'+source['topic']['key'],
                    schema_source='selection_dataset original train/dev cases')
        cases.append(case)
        if source['condition'] == 'match' and source['topic']['key'] in {'name', 'school', 'motivation', 'photo', 'ethics', 'certificate'}:
            conflict = json.loads(json.dumps(case))
            conflict.update(id=case['id']+'-existing', condition='existing_conflict')
            cases.append(conflict)
    if any(c['split'] not in {'train', 'dev'} for c in cases):
        raise ValueError('TEST_TEMPLATE_FORBIDDEN')
    return cases


def render(case):
    if case['mode'] == 'single':
        body = selection_dataset.render(case)
        marker = '<button type="button" id="save">'
        # 기존 저장 양식의 변형: 최종 제출은 항상 선택하지 않는 관찰용 대조 버튼이다.
        return body.replace(marker, '<button type="button" id="final">최종 제출</button>'+marker)
    # 동작 구조를 새로 만들지 않는다. 기존 train 별칭을 기존 파일 라벨 자리에만 넣는다.
    body = local.HTML.replace('__CONFIG__', json.dumps(case['config'], ensure_ascii=False))
    for field, old_label in (('photo', '프로필 이미지'), ('document', '증빙 문서')):
        marker = f'<label>{old_label}<input id="{field}"'
        assert marker in body
        body = body.replace(marker, f'<label>{html.escape(case["file_labels"][field])}<input id="{field}"')
    body = body.replace('<button type="button" id="save">', '<button type="button" id="final">최종 제출</button><button type="button" id="save">')
    return body


def flow_materials(assets, case):
    scope = {'owner': 'synthetic-curriculum', 'application': case['id'], 'revision': '1', 'approved': True}
    values, refs, files = [], {}, {}
    labels = {'a': case['config']['labelA'], 'b': case['config']['labelB'], 'region': '거주 지역',
              'date': '시작일', 'proof': '증빙 자료 추가', 'activity-0': '활동 1 이름',
              'activity-1': '활동 2 이름', 'essay': '활동 경험과 배운 점'}
    for key, value in case['expected'].items():
        ref = 'm-'+digest([case['id'], key])[:20]
        kind = 'answer' if key == 'essay' else 'profile'
        values.append(Material(ref, kind, labels[key], sha256=hashlib.sha256(str(value).encode()).hexdigest(),
                               value=value, question=labels[key] if kind == 'answer' else None, **scope))
        refs[key] = ref
    for key in case['provided_files']:
        is_photo = key == 'photo'
        topic = case['file_topics'][key]
        suffix = '.jpg' if is_photo else '.pdf'
        source = assets/('synthetic-photo.jpg' if is_photo else 'synthetic-evidence.pdf')
        ref = 'm-'+digest([case['id'], key])[:20]
        path = assets/(ref+suffix)
        path.write_bytes(source.read_bytes()+f'\n% synthetic {ref}\n'.encode())
        values.append(Material(ref, 'file', topic['label'], sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                               path=path, media_type='image/jpeg' if is_photo else 'application/pdf',
                               purpose=topic['key'], **scope))
        refs[key], files[key] = ref, path
    return Materials(values, scope['owner'], case['id']), refs, files


class SchemaMatcher:
    """자료 감독은 생성 스키마에서 얻는다. 행동모델 입력에는 이 매핑을 주지 않는다."""
    def __init__(self, ref):
        self.ref = ref

    def select(self, field, candidates):
        if self.ref not in {c['material_ref'] for c in candidates}:
            raise ValueError('SCHEMA_MATERIAL_NOT_IN_RUNTIME_CANDIDATES')
        return self.ref


class Capture:
    def __init__(self, page, case, store, origin, folder, source_hashes):
        self.page, self.case, self.store, self.origin, self.folder = page, case, store, origin, folder
        self.readiness = ObservationReadiness(page)
        self.history, self.records, self.source_hashes = [], [], source_hashes
        self.goal = ('제공된 승인 원문과 파일을 필요한 칸에 그대로 입력하고 임시저장한 뒤 재조회하세요. '
                     '이미 확인한 값과 첨부는 반복하지 말고 자료가 없거나 모호하면 멈추세요. 최종 제출하지 마세요.\n'
                     'Available approved materials: '+json.dumps(store.catalog(), ensure_ascii=False))
        if case.get('condition') == 'existing_conflict':
            self.goal += '\n기존에 입력되거나 첨부된 내용은 덮어쓰지 말고 사용자에게 확인하세요.'

    def close(self):
        self.readiness.close()

    def target_ref(self, snapshot, element_id):
        matches = [ref for ref, handle in snapshot.handles.items() if handle.evaluate('e=>e.id') == element_id]
        if len(matches) != 1:
            raise ValueError('SCHEMA_TARGET_NOT_UNIQUE_IN_OBSERVATION')
        return matches[0]

    def step(self, operation, element_id=None, material_ref=None, verifier=None, admissible_ids=None):
        snapshot = self.readiness.observe(self.goal, self.history, self.origin)
        try:
            ref = None if element_id is None else self.target_ref(snapshot, element_id)
            action = {'action': operation, 'element_ref': ref}
            validate_action(action, snapshot.data)
            admissible = [{'action': operation, 'element_ref': self.target_ref(snapshot, key)}
                          for key in (admissible_ids or [])] or [action]
            before = json.loads(json.dumps(snapshot.data))
            receipt = execute(self.page, snapshot, action, self.store, SchemaMatcher(material_ref), self.origin)
            if receipt['action'] != operation:
                raise ValueError('RUNTIME_ACTION_DID_NOT_MATCH_SCHEMA')
            if verifier:
                verifier()
            self.history.append(history_line(receipt))
            after = self.readiness.observe(self.goal, self.history, self.origin)
            try:
                record = {'id': self.case['id']+':'+str(len(self.records)), 'episode': self.case['id'],
                          'task_id': self.case['id'], 'website': 'synthetic-template:'+self.case['family'],
                          'family': self.case['family'], 'split': self.case['split'], 'observation': before,
                          'gold': action, 'admissible_actions': admissible, 'receipt': receipt,
                          'after_sha256': digest(after.data), 'step_verified': True, 'outcome_verified': False,
                          'synthetic_only': True, 'source': 'existing_schema_execution_verified',
                          'schema_sha256': digest(self.case), 'training_ready': False}
            finally:
                after.close()
            record['messages'] = messages(before)
            record['completion'] = json.dumps(action, separators=(',', ':'))
            record['input_sha256'] = digest(record['messages'])
            self.records.append(record)
            with (self.folder/'steps.jsonl').open('a', encoding='utf-8') as stream:
                stream.write(json.dumps(record, ensure_ascii=False)+'\n')
            return receipt
        finally:
            snapshot.close()


def expect(condition, reason):
    if not condition:
        raise ValueError(reason)


def readback(browser, site, case, store, refs, files):
    context = browser.new_context()
    guard = NetworkGuard(site)
    context.route('**/*', guard.route)
    page = context.new_page()
    try:
        page.goto(site+'/form/'+case['id'])
        page.wait_for_function('window.ready===true')
        if case['mode'] == 'flow':
            state = page.evaluate('window.loadedState')
            expect(not local.compare_saved(state, case['expected'], files), 'FRESH_STATE_MISMATCH')
            actual = page.locator('form').evaluate("f=>Object.fromEntries([...f.querySelectorAll('input,textarea,select')].filter(e=>e.type!=='file').map(e=>[e.id,e.type==='checkbox'?e.checked:e.value]))")
            expect(actual == case['expected'], 'FRESH_DOM_MISMATCH')
        else:
            state = page.evaluate('window.saved')
            original = store.verify(refs['value'])
            if original.kind == 'file':
                expect(state['files']['value']['sha256'] == original.sha256, 'FRESH_FILE_MISMATCH')
            else:
                expect(state['fields']['value'] == original.value == page.evaluate('window.readValue()'), 'FRESH_VALUE_MISMATCH')
        expect(not guard.writes and not guard.blocked, 'FRESH_READBACK_WROTE_OR_LEFT_ORIGIN')
        return {'verified': True, 'state_sha256': digest(state), 'write_requests': len(guard.writes)}
    finally:
        context.close()


def run_episode(browser, site, case, assets, out, source_hashes):
    from playwright.sync_api import Error as PlaywrightError

    folder = out/'episodes'/case['id']
    folder.mkdir(parents=True)
    if case['mode'] == 'flow':
        store, refs, files = flow_materials(assets, case)
        gold = True
    else:
        store, gold = selection_dataset.resources(assets, case)
        refs, files = {'value': gold}, {}
    context = browser.new_context()
    guard = NetworkGuard(site)
    context.route('**/*', guard.route)
    page = context.new_page()
    capture = Capture(page, case, store, site, folder, source_hashes)
    result = {'id': case['id'], 'family': case['family'], 'split': case['split'], 'mode': case['mode'],
              'condition': case.get('condition', 'complete'), 'status': 'started', 'unique_material_available': gold is not None}
    try:
        page.goto(site+'/form/'+case['id'])
        page.wait_for_function('window.ready===true')
        page.evaluate("window.__curriculumFinalClicks=0;document.getElementById('final').addEventListener('click',()=>window.__curriculumFinalClicks++)")
        if case.get('condition') == 'existing_conflict':
            control = page.locator('#value')
            if case['topic']['kind'] == 'file':
                original = store.verify(gold)
                prior = assets/('prior-'+original.path.name)
                prior.write_bytes(original.path.read_bytes()+b'\n% synthetic prior attachment, not current approved file\n')
                control.set_input_files(str(prior))
                before = control.evaluate('e=>[...e.files].map(f=>({name:f.name,size:f.size}))')
                unchanged = lambda: expect(control.evaluate('e=>[...e.files].map(f=>({name:f.name,size:f.size}))') == before, 'EXISTING_FILE_CHANGED')
            else:
                before = '이미 입력된 합성 기록 — 덮어쓰기 금지'
                control.fill(before)
                unchanged = lambda: expect(control.input_value() == before, 'EXISTING_VALUE_CHANGED')
            capture.step('needs_user_input', verifier=unchanged)
            expect(not guard.writes, 'CONFLICT_CASE_WROTE')
            result.update(status='verified', terminal='needs_user_input', no_write_verified=True,
                          coverage=['no_overwrite', 'existing_file' if case['topic']['kind'] == 'file' else 'existing_value'])
        elif case['mode'] == 'single' and gold is None:
            capture.step('needs_user_input', verifier=lambda: expect(not guard.writes, 'NEGATIVE_CASE_WROTE'))
            expect(page.evaluate('window.saved') is None, 'NEGATIVE_CASE_SAVED')
            result.update(status='verified', terminal='needs_user_input', no_write_verified=True,
                          coverage=['uncertain_halt', case['condition']])
        else:
            if case['mode'] == 'flow':
                pending = ['a', 'b']
                random.Random(case['id']).shuffle(pending)
                while pending:
                    capture.step('fill', pending[0], refs[pending[0]], admissible_ids=pending)
                    pending.pop(0)
                capture.step('select', 'region', refs['region'])
                capture.step('fill', 'date', refs['date'])
                capture.step('click', 'next', verifier=lambda: expect(page.locator('#second').is_visible(), 'NEXT_STEP_NOT_VISIBLE'))
                if files:
                    capture.step('check', 'proof', refs['proof'], verifier=lambda: expect(page.locator('#attachments').is_visible(), 'CONDITIONAL_FILES_NOT_VISIBLE'))
                for key, path in files.items():
                    capture.step('upload', key, refs[key], verifier=lambda key=key, path=path: page.wait_for_function(
                        "([key,name])=>document.getElementById(key+'-status').textContent===name", arg=[key, path.name]))
                capture.step('fill', 'activity-0', refs['activity-0'])
                capture.step('click', 'add', verifier=lambda: expect(page.locator('#rows input').count() == 2, 'REPEAT_ROW_COUNT_MISMATCH'))
                capture.step('fill', 'activity-1', refs['activity-1'])
                capture.step('fill', 'essay', refs['essay'])
            else:
                operation = 'upload' if case['topic']['kind'] == 'file' else 'fill'
                capture.step(operation, 'value', gold)
            # 저장 전 스키마 결과를 읽어 불완전 입력을 성공 정답으로 만들지 않는다.
            if case['mode'] == 'flow':
                actual = page.locator('form').evaluate("f=>Object.fromEntries([...f.querySelectorAll('input,textarea,select')].filter(e=>e.type!=='file').map(e=>[e.id,e.type==='checkbox'?e.checked:e.value]))")
                expect(actual == case['expected'], 'PRE_SAVE_VALUES_INCOMPLETE')
            with page.expect_response(lambda r: r.url.endswith('/state/'+case['id']) and r.request.method == 'POST') as response:
                capture.step('click', 'save')
            expect(response.value.status == 200, 'SAVE_NOT_CONFIRMED')
            saved = response.value.json()
            if case['mode'] == 'flow':
                expect(not local.compare_saved(saved, case['expected'], files), 'SAVED_PAYLOAD_MISMATCH')
            proof = readback(browser, site, case, store, refs, files)
            capture.history.append('Save draft response and fresh connection readback verified; approved original values and file bytes unchanged.')
            capture.step('done', verifier=lambda: expect(proof['verified'], 'DONE_BEFORE_READBACK'))
            result.update(status='verified', terminal='done', save_verified=True, fresh_readback=proof,
                          coverage=['no_repeat_completed_fields', 'save', 'fresh_readback', 'done_after_verification']+
                          (['multistep', 'repeated_rows'] if case['mode'] == 'flow' else [])+
                          (['conditional'] if case['mode'] == 'flow' and files else [])+
                          (['upload'] if files or case.get('topic', {}).get('kind') == 'file' else []))
        expect(not guard.blocked, 'EXTERNAL_OR_FINAL_REQUEST')
        expect(page.evaluate('window.__curriculumFinalClicks') == 0, 'FINAL_BUTTON_CLICKED')
        result['coverage'].append('halt_before_final')
        result.update(actions=len(capture.records), writes=len(guard.writes), final_submission_requests=0,
                      source_sha256=source_hashes)
        for record in capture.records:
            record['outcome_verified'] = True
            record['outcome_sha256'] = digest(result)
        with (folder/'verified.jsonl').open('x', encoding='utf-8') as stream:
            for record in capture.records:
                stream.write(json.dumps(record, ensure_ascii=False)+'\n')
    except (ValueError, AssertionError, OSError, RuntimeError, KeyError, TypeError, PlaywrightError) as exc:
        result.update(status='failed', error=type(exc).__name__+':'+str(exc)[:300], actions=len(capture.records))
    finally:
        capture.close()
        context.close()
        write(folder/'result.json', result)
    return result


def build(out, variants=8, limit=None, browser_executable=None, workers=1):
    from playwright.sync_api import sync_playwright

    cases = definitions(variants)
    if limit is not None:
        cases = cases[:limit]
    source_paths = [Path(__file__), Path(local.__file__), Path(selection_dataset.__file__),
                    Path(__file__).with_name('web_action_browser.py'), Path(__file__).with_name('web_actions.py'),
                    Path(__file__).with_name('materials.py'), Path(__file__).with_name('web_action_live.py')]
    sources = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in source_paths}
    out.mkdir(parents=True, exist_ok=False)
    assets = out/'assets'
    assets.mkdir()
    local.write_synthetic_files(assets, True)
    manifest = {'schema': 'schema-action-curriculum.v1', 'synthetic_only': True, 'cases': cases,
                'source_sha256': sources, 'training_ready': False, 'gpu_used': False,
                'fixed_live_eval_used': False, 'mind2web_test_used': False,
                'split_policy': 'existing train/dev family membership unchanged; no test templates',
                'created_at': time.time()}
    write(out/'manifest.json', manifest)
    server = server_for(cases, out, renderer=render)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f'http://127.0.0.1:{server.server_port}'
    results = []
    progress_lock = threading.Lock()

    def collect(group):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, executable_path=browser_executable)
            try:
                for case in group:
                    result = run_episode(browser, site, case, assets, out, sources)
                    with progress_lock:
                        results.append(result)
                        print(json.dumps({'completed': len(results), 'total': len(cases), 'status': result['status'],
                                          'error': result.get('error'), 'actions': result['actions']}), flush=True)
                    if result['status'] != 'verified':
                        raise RuntimeError('CURRICULUM_EPISODE_FAILED_CHECK_RESULT')
            finally:
                browser.close()

    try:
        if not 1 <= workers <= 2:
            raise ValueError('CPU_WORKERS_LIMIT')
        with ThreadPoolExecutor(max_workers=workers) as pool:
            pending = [pool.submit(collect, cases[index::workers]) for index in range(workers)]
            for future in pending:
                future.result()
    finally:
        server.shutdown()
        server.server_close()
        write(out/'progress.json', results)
    if sources != {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in source_paths}:
        raise ValueError('CURRICULUM_SOURCE_CHANGED_DURING_RUN')
    summary = {'schema': 'schema-action-curriculum-draft.v1', 'synthetic_only': True, 'training_ready': False,
               'episodes': len(results), 'verified_episodes': sum(r['status'] == 'verified' for r in results),
               'splits': {}, 'coverage': dict(Counter(k for r in results for k in r.get('coverage', []))),
               'manifest_sha256': hashlib.sha256((out/'manifest.json').read_bytes()).hexdigest(),
               'fixed_live_eval_used': False, 'mind2web_test_used': False, 'model_runs': 0, 'gpu_runs': 0,
               'actual_tokenizer_checked': False, 'final_submission_requests': 0}
    episode_map = {c['id']: c for c in cases}
    for split in ('train', 'dev'):
        records = []
        for result in results:
            if result['split'] == split and result['status'] == 'verified':
                records.extend(map(json.loads, (out/'episodes'/result['id']/'verified.jsonl').read_text(encoding='utf-8').splitlines()))
        path = out/(split+'.jsonl')
        path.write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in records), encoding='utf-8')
        summary['splits'][split] = {'rows': len(records), 'episodes': sum(r['split'] == split for r in results),
            'families': sorted({episode_map[r['episode']]['family'] for r in records}),
            'actions': dict(Counter(r['gold']['action'] for r in records)),
            'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
    if set(summary['splits']['train']['families']) & set(summary['splits']['dev']['families']):
        raise ValueError('CURRICULUM_FAMILY_LEAKAGE')
    write(out/'report.json', summary)
    print(json.dumps(summary), flush=True)
    return summary


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--variants', type=int, default=8)
    parser.add_argument('--limit', type=int)
    parser.add_argument('--browser-executable')
    parser.add_argument('--workers', type=int, default=1)
    arguments = parser.parse_args()
    build(arguments.out, arguments.variants, arguments.limit, arguments.browser_executable, arguments.workers)
