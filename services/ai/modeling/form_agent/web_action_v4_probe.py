"""고정 dev 두 양식에서 같은 체크포인트의 v3/v4 표현 효과만 비교하는 후속 실행기."""

import argparse
import hashlib
import json
import threading
import time
from dataclasses import asdict
from pathlib import Path

from app.ai.material_match_router import local_endpoint
from app.ai.web_action_observation import messages as v3_messages

from . import web_action_complex_curriculum as complex_forms
from . import web_action_curriculum as curriculum
from . import web_action_observation_v4 as v4
from .lab import server_for
from .web_action_evaluate import infer
from .web_action_live import ModelPolicy, ObservedMatcher, run_case, transport_error
from .web_action_v4_data import sha


class ProbePolicy(ModelPolicy):
    def __init__(self, endpoint, model, version):
        super().__init__(endpoint, model, 'v3')  # 공통 실측 관찰을 만든 뒤 표현만 바꾼다.
        if version not in {'v3', 'v4'}:
            raise ValueError('V4_PROBE_VERSION_INVALID')
        self.version = version

    def choose(self, observation):
        prompts = v3_messages(observation) if self.version == 'v3' else v4.messages(observation)
        record = {'request_sha256': hashlib.sha256(json.dumps(prompts, sort_keys=True).encode()).hexdigest(),
                  'format': self.version}
        started = time.perf_counter()
        try:
            raw, usage = infer(self.endpoint, self.model, prompts)
            record.update(raw=raw, usage=usage)
            return json.loads(raw)
        except Exception as error:
            record.update(error=type(error).__name__, transport_error=transport_error(error))
            raise
        finally:
            record['seconds'] = time.perf_counter()-started
            self.calls.append(record)


def run(probe, out, endpoint, model, model_ref, version, executable):
    """승인된 루트 실행만 호출한다. 새 합성 저장소를 써 원본 저장 결과를 건드리지 않는다."""
    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import sync_playwright

    endpoint = local_endpoint(endpoint)
    manifest = json.loads((probe/'manifest.json').read_text(encoding='utf-8'))
    if manifest['schema'] != 'web-action-v4-dev-probe.v1' or not manifest['same_checkpoint_required']:
        raise ValueError('V4_PROBE_MANIFEST_INVALID')
    for condition, value in manifest['conditions'].items():
        if sha(probe/(condition+'.jsonl')) != value['sha256']:
            raise ValueError('V4_PROBE_SOURCE_CHANGED')
    from .web_action_v4_data import probe_source_files
    if {path.name: sha(path) for path in probe_source_files()} != manifest['code_sha256']:
        raise ValueError('V4_PROBE_CODE_CHANGED')
    cases = manifest['cases']
    if any(case['split'] != 'dev' for case in cases):
        raise ValueError('V4_PROBE_DEV_ONLY')
    out.mkdir(parents=True, exist_ok=False)
    assets = out/'assets'
    assets.mkdir()
    complex_forms.local.write_synthetic_files(assets, True)
    server = server_for(cases, out, renderer=complex_forms.render)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    policy, matcher = ProbePolicy(endpoint, model, version), ObservedMatcher(endpoint, model)
    results = []
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True, executable_path=executable)
            try:
                for case in cases:
                    materials, refs, files = complex_forms.resources(assets, case)
                    adapted = {'id': case['id'], 'goal': manifest['live_goal'],
                               'entry_path': '/form/'+case['id'], 'readback_path': '/state/'+case['id'],
                               'materials': [{**asdict(value), 'path': str(value.path) if value.path else None}
                                             for value in materials.values.values()]}

                    def verify(_case, state, _run_dir, terminal_action=None, metrics=None,
                               expected=case['expected'], expected_files=files):
                        errors = (['DRAFT_NOT_SAVED'] if state is None else
                                  complex_forms.local.compare_saved(state, expected, expected_files))
                        if terminal_action != 'save_draft':
                            errors.append('DRAFT_SAVE_NOT_REACHED')
                        return {'success': not errors, 'errors': errors}

                    site = f'http://127.0.0.1:{server.server_port}'
                    result = run_case(browser, site, adapted, out/case['id'], policy, matcher, verify, out, {}, max_steps=60)
                    result['observation_protocol'] = v4.SCHEMA if version == 'v4' else 'web-action.model-observation.v3'
                    if result['success']:
                        try:
                            # 기존 readonly 재조회 검증을 재사용하며 입력·저장을 반복하지 않는다.
                            result['full_fresh_readback'] = curriculum.readback(browser, site, case, materials, refs, files)
                            result['success'] = result['full_fresh_readback']['verified'] is True
                        except (ValueError, KeyError, AssertionError, OSError, RuntimeError, PlaywrightError) as error:
                            result.update(success=False, fresh_readback_error=type(error).__name__)
                    (out/case['id']/'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
                    results.append(result)
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
    report = {'schema': 'web-action-v4-dev-live-probe.v1', 'version': version, 'model_ref': model_ref,
              'source_manifest_sha256': sha(probe/'manifest.json'), 'results': results,
              'success': sum(result['success'] for result in results), 'total': len(results),
              'dev_only': True, 'test_read': False, 'real_site_tested': False, 'installed_app_tested': False,
              'action_calls': policy.calls, 'material_calls': matcher.calls}
    (out/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--probe', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--endpoint', required=True)
    parser.add_argument('--model', required=True)
    parser.add_argument('--model-ref', required=True)
    parser.add_argument('--version', choices=['v3', 'v4'], required=True)
    parser.add_argument('--browser')
    parser.add_argument('--execute-model-probe', action='store_true', required=True)
    args = parser.parse_args()
    report = run(args.probe, args.out, args.endpoint, args.model, args.model_ref, args.version, args.browser)
    print(json.dumps({key: report[key] for key in ('schema', 'version', 'success', 'total')}))
