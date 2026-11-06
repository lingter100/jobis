"""완료한 합성 양식은 재입력하지 않고 원본 renderer의 DOM 제약만 읽는다."""

import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

from .web_action_browser import DETAIL, SELECTOR


def constraint_metadata(meta):
    options = meta.get('options', [])
    return {'accept': [value.strip().lower() for value in meta.get('accept', '').split(',') if value.strip()],
            'multiple': meta.get('multiple'), 'disabled': meta.get('disabled'),
            'min': meta.get('min'), 'max': meta.get('max'), 'step': meta.get('step'),
            'pattern': meta.get('pattern'), 'minLength': meta.get('min_length'),
            'limits': [] if meta.get('max_length') is None else [
                {'unit': 'UTF16', 'max': meta['max_length'], 'basis': 'native'}],
            'options': [item['label'] for item in options],
            'disabledOptions': [index for index, item in enumerate(options) if item.get('disabled')]}


def metadata_key(element):
    return json.dumps([element['tag'], element.get('type', ''), element.get('name', '')[:90]], ensure_ascii=False)


def recover(source, out, executable):
    from playwright.sync_api import sync_playwright

    manifest = json.loads((source/'manifest.json').read_text(encoding='utf-8'))
    frozen = source/'source-snapshot/web_action_curriculum.py'
    if hashlib.sha256(frozen.read_bytes()).hexdigest() != manifest['source_sha256']['web_action_curriculum.py']:
        raise ValueError('FROZEN_RENDERER_CHANGED')
    spec = importlib.util.spec_from_file_location('modeling.form_agent._frozen_constraints', frozen)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    for dependency in (module.local, module.selection_dataset):
        path = Path(dependency.__file__)
        if hashlib.sha256(path.read_bytes()).hexdigest() != manifest['source_sha256'][path.name]:
            raise ValueError('RENDERER_DEPENDENCY_CHANGED')
    cases = {case['id']: case for case in manifest['cases']}
    if any(case['split'] not in {'train', 'dev'} for case in cases.values()):
        raise ValueError('TEST_TEMPLATE_FORBIDDEN')
    writes, records = [], {}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=str(executable))
        context = browser.new_context()
        def route(request_route):
            request = request_route.request
            if request.method != 'GET':
                writes.append(request.method)
                return request_route.abort()
            key = request.url.rsplit('/', 1)[-1]
            if '/state/' in request.url:
                return request_route.fulfill(content_type='application/json', body='null')
            if key not in cases:
                return request_route.abort()
            return request_route.fulfill(content_type='text/html; charset=utf-8', body=module.render(cases[key]))
        context.route('**/*', route)
        page = context.new_page()
        try:
            for identifier in cases:
                page.goto('http://127.0.0.1:49152/form/'+identifier)
                page.wait_for_function('window.ready===true')
                values = {}
                for frame in page.frames:
                    for handle in frame.locator(SELECTOR).element_handles():
                        try:
                            meta = handle.evaluate(DETAIL)
                            key = metadata_key({'tag': meta['tag'], 'type': meta['type'], 'name': meta['label']})
                            value = constraint_metadata(meta)
                            if key in values and values[key] != value:
                                raise ValueError('CONSTRAINT_METADATA_AMBIGUOUS')
                            values[key] = value
                        finally:
                            handle.dispose()
                records[identifier] = values
        finally:
            context.close()
            browser.close()
    if writes:
        raise ValueError('READONLY_CONSTRAINT_CAPTURE_WROTE')
    result = {'schema': 'frozen-renderer-constraints.v1', 'episodes': len(records),
              'cases': records, 'source_manifest_sha256': hashlib.sha256((source/'manifest.json').read_bytes()).hexdigest(),
              'source_renderer_sha256': manifest['source_sha256']['web_action_curriculum.py'],
              'reader_sha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
              'write_requests': 0, 'input_actions': 0, 'uploads': 0, 'saves': 0, 'test_read': False}
    with out.open('x', encoding='utf-8') as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2)
    print(json.dumps({key: value for key, value in result.items() if key != 'cases'}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--browser', type=Path, required=True)
    args = parser.parse_args()
    recover(args.source, args.out, args.browser)
