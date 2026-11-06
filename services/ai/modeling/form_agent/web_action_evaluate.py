"""고정 공개 DOM의 다음 행동을 실제 모델로 채점한다. 실사이트 저장 성공과 구분한다."""
import argparse
import hashlib
import json
import statistics
import time
import urllib.request
from pathlib import Path

from .web_actions import action_schema, validate_action


def infer(endpoint, model, messages):
    body = json.dumps({'model': model, 'messages': messages, 'temperature': 0, 'max_tokens': 96,
                      'chat_template_kwargs': {'enable_thinking': False},
                      'response_format': {'type': 'json_schema', 'json_schema': {
                          'name': 'web_action', 'strict': True, 'schema': action_schema()}}}).encode()
    request = urllib.request.Request(endpoint.rstrip('/')+'/chat/completions', data=body,
                                     headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=90) as response:
        data = json.load(response)
    return data['choices'][0]['message']['content'], data.get('usage')


def evaluate(source, out, endpoint, model, model_ref):
    out.mkdir(parents=True, exist_ok=False)
    raw = source.read_bytes()
    rows = [json.loads(line) for line in raw.decode('utf-8').splitlines()]
    manifest = {'model_ref': model_ref, 'source_sha256': hashlib.sha256(raw).hexdigest(), 'rows': len(rows),
                'source_verification': 'source_annotation_only', 'site_execution': False, 'temperature': 0,
                'max_tokens': 96, 'output_schema': 'web-action.v1', 'started_at_unix': time.time()}
    (out/'manifest.json').write_text(json.dumps(manifest, indent=2))
    results = []
    with (out/'results.jsonl').open('x', encoding='utf-8') as stream:
        for row in rows:
            start = time.perf_counter()
            r = {'id': row['id'], 'website': row['website'], 'gold': row['gold']}
            try:
                raw_output, usage = infer(endpoint, model, row['messages'])
                r.update(raw=raw_output, usage=usage)
                r['predicted'] = validate_action(json.loads(raw_output), row['observation'])
            except Exception as exc:  # noqa: BLE001 -- 평가 경계에서 실패 행도 보존한다.
                r['error'] = type(exc).__name__ + ':' + str(exc)[:160]
            r['seconds'] = time.perf_counter()-start
            r['exact'] = r.get('predicted') == row['gold']
            r['element_correct'] = r.get('predicted', {}).get('element_ref') == row['gold']['element_ref']
            results.append(r)
            stream.write(json.dumps(r, ensure_ascii=False)+'\n')
            stream.flush()
    latencies = sorted(r['seconds'] for r in results)
    report = {**manifest, 'exact': sum(r['exact'] for r in results), 'element_correct': sum(r['element_correct'] for r in results),
              'errors': sum('error' in r for r in results), 'p50_seconds': statistics.median(latencies),
              'p95_seconds': latencies[min(len(latencies)-1, int(len(latencies)*.95))], 'total_seconds': sum(latencies),
              'by_action': {a: {'count': sum(r['gold']['action'] == a for r in results),
                               'correct': sum(r['gold']['action'] == a and r['exact'] for r in results)}
                            for a in sorted({r['gold']['action'] for r in results})}}
    (out/'report.json').write_text(json.dumps(report, indent=2))
    return report


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--endpoint', default='http://127.0.0.1:8893/v1')
    p.add_argument('--model', default='jobis-dom4b')
    p.add_argument('--model-ref', required=True)
    args = p.parse_args()
    print(json.dumps(evaluate(args.source, args.out, args.endpoint, args.model, args.model_ref)))
