"""모델이 다음 행동을 고르는 미학습 로컬 양식 완주 비교. 실사이트/배포 검증은 아니다."""

import argparse
import hashlib
import json
import statistics
import threading
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit

from .matching import SemanticMatcher
from .materials import Material, Materials
from .web_action_browser import ObservationReadiness, digest, execute, local_origin
from .web_action_evaluate import infer
from .web_actions import messages


def transport_error(error):
    return (isinstance(error, (TimeoutError, ConnectionError, URLError)) and
            (not isinstance(error, HTTPError) or error.code >= 500 or error.code == 429))


def completion_status(result):
    if result.get('evaluation_status'):
        return result['evaluation_status']
    # 중단 기능을 넣기 전 v2 결과도 보존한 채 통신 실패를 분리한다.
    error = str(result.get('error') or '')
    if error.startswith(('TimeoutError:', 'URLError:', 'ConnectionError:')) or any(
            ('HTTP Error '+str(code)) in error for code in [429, 500, 502, 503, 504]):
        return 'incomplete_transport'
    if result.get('observation_ready') is False:
        return 'incomplete_observation'
    return 'completed'


def write_json(path, value):
    temporary = path.with_name(path.name+'.next')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    temporary.replace(path)


def prior_results(out, case_ids):
    """완료 결과는 재실행하지 않는다. 미완료 합성 시험만 새 별도 시도에서 시작한다."""
    values = {}
    candidates = [*out.glob('*/result.json'), *out.glob('attempts/*/*/result.json')]
    for path in sorted(candidates, key=lambda value: value.stat().st_mtime_ns):
        result = json.loads(path.read_text(encoding='utf-8'))
        case_id = result.get('case_id')
        if case_id not in case_ids:
            continue
        previous = values.get(case_id)
        if previous and completion_status(previous['result']) == 'completed':
            continue
        values[case_id] = {'result': result, 'result_path': path.relative_to(out).as_posix()}
    return values


class ModelPolicy:
    def __init__(self, endpoint, model, observation_schema='v2'):
        self.endpoint, self.model, self.calls = endpoint, model, []
        if observation_schema not in {'v2', 'v3'}:
            raise ValueError('OBSERVATION_SCHEMA_INVALID')
        self.observation_schema = observation_schema

    def choose(self, observation):
        started = time.perf_counter()
        if self.observation_schema == 'v3':
            from app.ai.web_action_observation import messages as messages_v3
            prompts = messages_v3(observation)
        else:
            prompts = messages(observation)
        record = {'request_sha256': digest(prompts)}
        try:
            raw, usage = infer(self.endpoint, self.model, prompts)
            record.update(raw=raw, usage=usage)
            return json.loads(raw)
        except Exception as exc:
            record['error'] = type(exc).__name__+':'+str(exc)[:200]
            record['transport_error'] = transport_error(exc)
            raise
        finally:
            record['seconds'] = time.perf_counter()-started
            self.calls.append(record)


class ObservedMatcher(SemanticMatcher):
    """기존 자료 계약은 유지하면서 HTTP 실패도 시도 횟수에 포함한다."""

    def select(self, field, candidates):
        count, started = len(self.calls), time.perf_counter()
        try:
            return super().select(field, candidates)
        except Exception as exc:
            if len(self.calls) == count:
                self.calls.append({'client_seconds': time.perf_counter()-started})
            self.calls[-1]['error'] = type(exc).__name__+':'+str(exc)[:200]
            self.calls[-1]['transport_error'] = transport_error(exc)
            raise


class NetworkGuard:
    def __init__(self, allowed_origin):
        self.allowed_origin = allowed_origin
        self.blocked = []
        self.writes = []

    def route(self, route):
        request = route.request
        parsed = urlsplit(request.url)
        allowed = parsed.scheme == 'http' and (parsed.scheme+'://'+parsed.netloc) == self.allowed_origin
        path_segments = set(parsed.path.lower().replace('-', '/').replace('_', '/').split('/'))
        final = request.method not in {'GET', 'HEAD', 'OPTIONS'} and bool(path_segments & {'submit', 'finalize', 'purchase', 'checkout'})
        if not allowed or final:
            self.blocked.append({'method': request.method, 'path': parsed.path, 'reason': 'final_commit' if final else 'origin'})
            return route.abort()
        if request.method not in {'GET', 'HEAD', 'OPTIONS'}:
            self.writes.append({'method': request.method, 'path': parsed.path})
        return route.continue_()


def material_set(case):
    values = [Material(**{**value, 'path': Path(value['path']) if value.get('path') else None}) for value in case['materials']]
    if not values:
        raise ValueError('CASE_MATERIALS_MISSING')
    return Materials(values, values[0].owner, values[0].application)


def history_line(receipt):
    def text(value):
        return ' '.join(str(value).split())[:180]

    operation = {'fill': 'TYPE'}.get(receipt['action'], receipt['action'].upper())
    line = f"[element] {text(receipt.get('label', '(no element)'))} -> {operation}"
    if receipt.get('context'):
        line += ' in '+text(receipt['context'])
    if receipt.get('material_label'):
        line += ' using approved material '+text(receipt['material_label'])
    if 'value' in receipt:
        line += '; selected source value '+text(receipt['value'])
    if receipt.get('already_matched'):
        line += '; existing value already matched, no repeated write'
    elif receipt.get('verified'):
        line += '; resulting value verified'
    if receipt.get('reason'):
        line += '; '+text(receipt['reason'])
    return line


def run_case(browser, base_url, case, out, policy, matcher, verify_case, run_dir, server_metrics, max_steps=50):
    """case의 gold/form/expected_result를 행동 정책에 전달하지 않는다."""
    out.mkdir(parents=True, exist_ok=False)
    allowed = local_origin(base_url)
    materials = material_set(case)
    # 사용자가 제공한 목표와 자료 설명만 공개. 정답 필드 키·실행 계획은 공개하지 않는다.
    goal = case['goal'] + '\nAvailable approved materials: ' + json.dumps(materials.catalog(), ensure_ascii=False)
    context = browser.new_context()
    guard = NetworkGuard(allowed)
    context.route('**/*', guard.route)
    page = context.new_page()
    readiness = ObservationReadiness(page)
    records, history, seen = [], [], {}
    started, error, terminal = time.perf_counter(), None, None
    interrupted_transport = False
    action_calls_before, matching_calls_before = len(getattr(policy, 'calls', [])), len(getattr(matcher, 'calls', []))
    try:
        page.goto(base_url+case['entry_path'], wait_until='domcontentloaded')
        for step in range(max_steps):
            snapshot = readiness.observe(goal, history, allowed)
            record = {'step': step, 'observation': snapshot.data, 'observed_elements': snapshot.total_elements,
                      'omitted_elements': snapshot.omitted_elements}
            try:
                before = time.perf_counter()
                model_observation = snapshot.data
                if getattr(policy, 'observation_schema', 'v2') == 'v3':
                    from app.ai.web_action_observation import action_history

                    from .web_action_constraints import constraint_metadata
                    from .web_action_reserialize import browser_observation
                    model_observation = browser_observation(
                        snapshot.data, [action_history(item['receipt']) for item in records if item.get('receipt')],
                        {'save_status': 'not_requested', 'readback_status': 'not_checked'}, materials.application,
                        {ref: constraint_metadata(meta) for ref, meta in snapshot.metadata.items()})
                    record['observation'] = model_observation
                action = policy.choose(model_observation)
                record.update(action=action, action_seconds=time.perf_counter()-before)
                signature = digest([snapshot.data['elements'], action])
                seen[signature] = seen.get(signature, 0)+1
                if seen[signature] > 2:
                    raise ValueError('ACTION_LOOP_NO_PROGRESS')
                before = time.perf_counter()
                receipt = execute(page, snapshot, action, materials, matcher, allowed)
                record.update(receipt=receipt, execution_seconds=time.perf_counter()-before)
                history.append(history_line(receipt))
                if guard.blocked:
                    raise ValueError('REQUEST_POLICY_BLOCKED')
                if receipt['action'] in {'done', 'needs_user_input'}:
                    terminal = receipt['action']
                elif receipt.get('save_requested'):
                    terminal = 'save_draft'
            except Exception as exc:
                record['error'] = type(exc).__name__+':'+str(exc)[:300]
                raise
            finally:
                records.append(record)
                with (out/'steps.jsonl').open('a', encoding='utf-8') as stream:
                    stream.write(json.dumps(record, ensure_ascii=False)+'\n')
                snapshot.close()
            if terminal:
                break
        else:
            error = 'ACTION_BUDGET_EXHAUSTED'
    except Exception as exc:  # noqa: BLE001 -- 평가 경계에서 실행 실패를 누락하지 않고 결과로 남긴다.
        error = type(exc).__name__+':'+str(exc)[:300]
        interrupted_transport = transport_error(exc)
    finally:
        readiness.close()
        context.close()
    fresh = browser.new_context()
    fresh_guard = NetworkGuard(allowed)
    fresh.route('**/*', fresh_guard.route)
    fresh_page = fresh.new_page()
    fresh_readiness = ObservationReadiness(fresh_page)
    fresh_observation = None
    try:
        fresh_page.goto(base_url+case['entry_path'], wait_until='domcontentloaded')
        snap = fresh_readiness.observe(case['goal'], [], allowed)
        try:
            fresh_observation = snap.data
        finally:
            snap.close()
        response = fresh.request.get(base_url+case['readback_path'])
        if not response.ok:
            raise ValueError('READBACK_HTTP_'+str(response.status))
        state = response.json()
        # 정답은 모든 동작이 끝난 뒤 독립 비교에만 사용한다.
        verified = verify_case(case, state, run_dir, terminal_action=terminal, metrics=server_metrics)
    except Exception as exc:  # noqa: BLE001 -- 재조회 실패도 실패 결과로 보존하며 성공 처리하지 않는다.
        verified = {'success': False, 'errors': ['READBACK:'+type(exc).__name__+':'+str(exc)[:200]]}
    finally:
        fresh_readiness.close()
        fresh.close()
    result = {'case_id': case['id'], 'tags': case.get('tags', []), 'terminal_action': terminal, 'error': error,
              'success': not error and verified.get('success') is True and not guard.blocked,
              'steps': len(records), 'seconds': time.perf_counter()-started, 'verification': verified,
              'action_model_calls': len(getattr(policy, 'calls', []))-action_calls_before,
              'material_model_calls': len(getattr(matcher, 'calls', []))-matching_calls_before,
              'requests': {'writes': guard.writes, 'blocked': guard.blocked, 'fresh_writes': fresh_guard.writes},
              'fresh_context_used': True, 'submission_authorized': False,
              'observation_protocol': 'web-action.model-observation.v3' if getattr(policy, 'observation_schema', 'v2') == 'v3' else 'visible-settled-requests.v2',
              'observation_ready': not any('ObservationReadinessError' in str(value)
                                           for value in [error, *verified.get('errors', [])]),
              'synthetic_only': True, 'installed_app_tested': False, 'real_site_tested': False}
    result['evaluation_status'] = ('incomplete_transport' if interrupted_transport else
                                   'incomplete_observation' if not result['observation_ready'] else 'completed')
    result['eligible_for_accuracy'] = result['evaluation_status'] == 'completed'
    (out/'fresh-observation.json').write_text(json.dumps(fresh_observation, ensure_ascii=False, indent=2), encoding='utf-8')
    (out/'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    return result


def evaluate(cases_root, out, endpoint, model, model_ref, executable_path=None, case_ids=None, max_steps=50, resume_out=None, observation_schema='v2'):
    from playwright.sync_api import sync_playwright

    from . import web_action_cases

    manifest_path = cases_root/'manifest.json'
    manifest_bytes = manifest_path.read_bytes()
    manifest = json.loads(manifest_bytes)
    cases = manifest['cases']
    if case_ids:
        cases = [case for case in cases if case['id'] in case_ids]
        if len(cases) != len(set(case_ids)):
            raise ValueError('CASE_ID_MISSING')
    settings = {'model_ref': model_ref, 'cases_sha256': hashlib.sha256(manifest_bytes).hexdigest(),
        'case_ids': [case['id'] for case in cases], 'max_steps': max_steps, 'site_specific_selectors': False,
        'history_protocol': 'plain-executed-actions.v2', 'observation_protocol': 'visible-settled-requests.v2',
        'gold_used_for_actions': False, 'synthetic_only': True, 'started_at_unix': time.time()}
    if observation_schema == 'v3':
        settings.update(history_protocol='verified-metadata-history.v3',
                        observation_protocol='web-action.model-observation.v3')
    attempt = 'resume-'+str(time.time_ns()) if resume_out else 'initial'
    if resume_out:
        out = resume_out
        previous = json.loads((out/'manifest.json').read_text(encoding='utf-8'))
        if any(previous.get(key) != settings[key] for key in ['model_ref', 'cases_sha256', 'case_ids', 'max_steps', 'history_protocol', 'observation_protocol']):
            raise ValueError('RESUME_EXPERIMENT_MISMATCH')
        if (out/'report.json').exists():
            (out/('report-before-'+attempt+'.json')).write_bytes((out/'report.json').read_bytes())
    else:
        out.mkdir(parents=True, exist_ok=False)
        write_json(out/'manifest.json', settings)
    indexed = prior_results(out, set(settings['case_ids']))
    pending = [case for case in cases if case['id'] not in indexed or completion_status(indexed[case['id']]['result']) != 'completed']
    attempt_root = out/'attempts'/attempt if resume_out else out
    attempt_root.mkdir(parents=True, exist_ok=True)
    write_json(out/('checkpoint-'+attempt+'.json'), {'attempt': attempt, 'remaining': [case['id'] for case in pending],
        'preserved': [key for key, item in indexed.items() if completion_status(item['result']) == 'completed'],
        'retry_from_start_synthetic_only': bool(resume_out), 'source_hash': settings['cases_sha256']})
    policy, matcher = ModelPolicy(endpoint, model, observation_schema), ObservedMatcher(endpoint, model)
    run_dir = attempt_root/'server-state'
    server = web_action_cases.server_for(manifest, cases_root, run_dir) if pending else None
    if server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    paused = False
    try:
        if pending:
            base_url = 'http://127.0.0.1:'+str(server.server_port)
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True, **({'executable_path': str(executable_path)} if executable_path else {}))
                try:
                    for case in pending:
                        result = run_case(browser, base_url, case, attempt_root/case['id'], policy, matcher,
                                          web_action_cases.verify, run_dir, server.metrics, max_steps=max_steps)
                        indexed[case['id']] = {'result': result, 'result_path': (attempt_root/case['id']/'result.json').relative_to(out).as_posix()}
                        write_json(out/'checkpoint.json', {'attempt': attempt, 'cases': indexed,
                            'remaining': [item['id'] for item in cases if item['id'] not in indexed or completion_status(indexed[item['id']]['result']) != 'completed']})
                        write_json(attempt_root/'model-action-calls.json', policy.calls)
                        write_json(attempt_root/'model-matching-calls.json', matcher.calls)
                        print(json.dumps({'case_id': case['id'], 'terminal': result['terminal_action'], 'error': result['error'],
                                          'evaluation_status': result['evaluation_status'], 'verification': result['verification'], 'seconds': result['seconds']}, ensure_ascii=False), flush=True)
                        if completion_status(result) != 'completed':
                            paused = True
                            break
                finally:
                    browser.close()
    finally:
        if server:
            server.shutdown()
            server.server_close()
    results = [indexed[case['id']]['result'] for case in cases if case['id'] in indexed]
    completed = [result for result in results if completion_status(result) == 'completed']
    times = [result['seconds'] for result in completed]
    report = {'model_ref': model_ref, 'cases': len(results), 'results': results,
              'planned_cases': len(cases), 'completed_cases': len(completed), 'accuracy_denominator': len(completed),
              'paused': paused, 'complete': len(completed) == len(cases),
              'remaining_case_ids': [case['id'] for case in cases if case['id'] not in indexed or completion_status(indexed[case['id']]['result']) != 'completed'],
              'passed': sum(result['success'] for result in completed),
              'transport_incomplete': sum(completion_status(result) == 'incomplete_transport' for result in results),
              'observation_readiness_failures': sum(completion_status(result) == 'incomplete_observation' for result in results),
              'this_attempt_action_model_calls': len(policy.calls), 'this_attempt_material_model_calls': len(matcher.calls),
              'action_model_calls': sum(result['action_model_calls'] for result in results),
              'material_model_calls': sum(result['material_model_calls'] for result in results),
              'p50_seconds': statistics.median(times) if times else None,
              'total_seconds': sum(times), 'synthetic_only': True, 'installed_app_tested': False, 'real_site_tested': False}
    write_json(attempt_root/'model-action-calls.json', policy.calls)
    write_json(attempt_root/'model-matching-calls.json', matcher.calls)
    write_json(out/'report.json', report)
    return report


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--cases', type=Path, required=True)
    outputs = p.add_mutually_exclusive_group(required=True)
    outputs.add_argument('--out', type=Path)
    outputs.add_argument('--resume-out', type=Path)
    p.add_argument('--endpoint', default='http://127.0.0.1:8893/v1')
    p.add_argument('--model', default='jobis-dom4b')
    p.add_argument('--model-ref', required=True)
    p.add_argument('--browser', type=Path)
    p.add_argument('--case-id', action='append')
    p.add_argument('--max-steps', type=int, default=50)
    p.add_argument('--observation-schema', choices=['v2', 'v3'], default='v2')
    a = p.parse_args()
    evaluate(a.cases, a.out, a.endpoint, a.model, a.model_ref, a.browser, a.case_id, a.max_steps, a.resume_out, a.observation_schema)
