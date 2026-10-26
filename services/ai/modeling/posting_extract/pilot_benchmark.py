"""사용자가 승인한 30건에 한정된 추론 비교. 학습·외부 API 경로는 없다.

agent reference는 독립 human gold가 아니며 일반 teacher의 승인 게이트를 변경하지 않는다.
실행: python -m modeling.posting_extract.pilot_benchmark ROOT {8b,32b}
"""
import argparse
import hashlib
import importlib.metadata
import json
import os
import subprocess
import threading
import time
from datetime import UTC, datetime
from pathlib import Path

from .contract import Extraction, candidate_review_reasons, validate_label
from .teacher import GPU0_UUID, build_messages, run_fingerprint, verify_images

PILOT_IDS = [1029, 1030, 1034, 1065, 1073, 1101, 1110, 1125, 1784, 1786,
             1940, 1943, 2032, 2066, 2100, 2282, 15060, 15232, 15366, 15469,
             14579, 14612, 14663, 14697, 497, 15028, 17149, 17422, 17594, 17608]
REVISIONS = {'8b': '0c351dd01ed87e9c1b53cbc748cba10e6187ff3b',
             '32b': '0cfaf48183f594c314753d30a4c4974bc75f3ccb'}
VERSIONS = {'vllm': '0.32.0+cu129', 'torch': '2.13.0+cu129', 'transformers': '5.19.0'}
BENCHMARK_RULES = """
필드 의미와 규칙:
- title=공고 제목, company_name=채용 회사, company_type=명시된 기업 유형.
- jobs는 본 공고의 모집 직무들이다. 주변 추천 공고를 섞지 않는다.
- career_level=신입/경력/신입·경력/무관; employment_type=정규직/계약직/인턴 등 고용 형태.
- location=근무 장소, headcount=모집 인원. 지원자 수나 회사 전체 인원이 아니다.
- start/end는 지원 접수 시작/마감 일시다. 본문의 처음/끝 문장이나 입사 후 근무 기간이 아니다.
- application_url=실제 지원을 받는 URL. 소개글·일반 회사 홈페이지를 지원 URL로 단정하지 않는다.
- Fact는 원문에 명시된 값이면 {value:실제값,state:"known",evidence_ids:["e1"]}.
- 모르는 값은 반드시 {value:null,state:"unknown",evidence_ids:[]}이다. 문자열 "unknown",0,false로 대신하지 않는다.
- coverage partial은 문서 일부가 미확인이라는 뜻이며 읽힌 사실까지 unknown으로 만들라는 뜻이 아니다.
- 권리 검토 blocked_reasons는 사실 추출 내용의 확실성과 무관한 운영 메타데이터다.
- 충돌은 value:null,state:"conflicting", 상충하는 evidence id 둘 이상을 남긴다.
- evidence_ids는 evidence 배열 안의 id를 참조한다. document_id와 혼동하지 않는다.
- 텍스트 evidence: kind:"text", document_id:입력 문서 id, 정확한 quote와 Unicode start/end, box:null.
- 이미지 evidence: kind:"image", document_id:타일 id, quote:보이는 문구, start:null,end:null,box:[x1,y1,x2,y2].
- 필요 사실을 지지하는 짧은 근거를 인용한다. 문서 전체를 evidence quote로 복제하지 않는다.
- questions.items는 실제 지원자에게 답변을 요청하는 자소서 질문만. 소개·업무·자격 요건을 질문으로 만들지 않는다.
- 보이는 질문이 없으면 questions={status:"partial",scope:"posting",items:[]}. 지원 폼에 없다는 결론은 금지.
- start/end raw가 unknown이면 precision:"unknown", timezone도 명시되지 않으면 unknown이다.
- 날짜가 있으면 원문 그대로 보존하고 date/datetime/until_filled/rolling 중 실제 정밀도를 고른다.
- requirements/preferred에는 각각 필수/우대 조건을 보존한다. 전환 심사·수습 등 고용 조건을 생략하지 않는다.
다음 JSON Schema의 모든 필드를 출력한다. JSON만 출력한다.
"""


def benchmark_messages(item):
    messages = build_messages(item)
    messages[0]['content'] += BENCHMARK_RULES + json.dumps(Extraction.model_json_schema(), ensure_ascii=False)
    return messages


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_frozen(root):
    freeze = json.loads((root / 'freeze.json').read_text())
    for name in ('reference-v1.json', 'manifest-reviewed-v1.jsonl'):
        if digest(root / name) != freeze[name]:
            raise ValueError('frozen_input_changed:' + name)
    reference = json.loads((root / 'reference-v1.json').read_text())
    items = [json.loads(x) for x in (root / 'manifest-reviewed-v1.jsonl').read_text().splitlines()]
    if [x['id'] for x in items] != PILOT_IDS or [x['id'] for x in reference['records']] != PILOT_IDS:
        raise ValueError('only_the_authorized_30_pilot_items_are_allowed')
    if reference['independent_human_gold'] or reference['training_eligible']:
        raise ValueError('agent_review_must_not_be_promoted_to_human_gold_or_training')
    for item in items:
        if item.get('benchmark_authorization') != 'user-scoped-local-inference-20261022; no training, no rights assertion':
            raise ValueError('missing_scoped_authorization')
        if item['coverage'] != 'partial' or item['scope'] != 'posting':
            raise ValueError('review_scope_changed')
        if item['blocked_reasons'] != ['evaluation_rights_unconfirmed']:
            raise ValueError('unexpected_blocker')
        if not item['review']['input_reviewed']:
            raise ValueError('missing_agent_source_review')
        verify_images(item)
    return items, freeze


def gpu_snapshot():
    def query(option):
        result = subprocess.run(['nvidia-smi', '-i', GPU0_UUID, option, '--format=csv,noheader,nounits'],
                                capture_output=True, text=True, timeout=15, check=True)
        return result.stdout.strip()
    row = query('--query-gpu=memory.used,memory.free,utilization.gpu').split(',')
    processes = query('--query-compute-apps=pid,used_gpu_memory,process_name')
    return {'at': datetime.now(UTC).isoformat(), 'monotonic': time.monotonic(),
            'used_mib': int(row[0]), 'free_mib': int(row[1]), 'util_percent': int(row[2]),
            'processes': processes}


class Telemetry:
    def __init__(self, path):
        self.path, self.phase, self.samples = path, 'startup', []
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self.collect, daemon=True)

    def collect(self):
        with self.path.open('x', encoding='utf-8') as stream:
            while not self.stop.is_set():
                try:
                    sample = gpu_snapshot()
                    sample['phase'] = self.phase
                    self.samples.append(sample)
                except Exception as error:  # noqa: BLE001 -- 계측 실패를 보존하고 추론과 분리한다.
                    sample = {'phase': self.phase, 'error': repr(error), 'at': datetime.now(UTC).isoformat()}
                stream.write(json.dumps(sample) + '\n')
                stream.flush()
                self.stop.wait(0.5)

    def close(self):
        self.stop.set()
        self.thread.join(timeout=35)


def run(root, size):
    items, freeze = read_frozen(root)
    if os.environ.get('CUDA_VISIBLE_DEVICES') != GPU0_UUID:
        raise ValueError('select_only_assigned_Device0_by_UUID')
    for package, expected in VERSIONS.items():
        if importlib.metadata.version(package) != expected:
            raise ValueError('engine_version_mismatch:' + package)
    baseline = gpu_snapshot()
    if baseline['processes']:
        raise RuntimeError('Device0_in_use; do_not_interrupt_other_jobs')
    out = root / size
    out.mkdir(exist_ok=False)
    revision = REVISIONS[size]
    model = Path.home() / f'jobis-gpu/cache/huggingface/hub/models--Qwen--Qwen3-VL-{size.upper()}-Instruct/snapshots' / revision
    if not model.is_dir():
        raise FileNotFoundError(str(model))
    config = {'provider': 'local_vllm', 'model_path': str(model), 'model_revision': revision,
              'dtype': 'bfloat16', 'temperature': 0, 'seed': 20261022, 'concurrency': 1,
              'max_model_len': 32768, 'max_output_tokens': 8192, 'gpu_memory_utilization': 0.85,
              'kv_cache_memory_bytes': 12 * 1024**3, 'max_num_seqs': 1, 'max_images': 6,
              'enforce_eager': True, 'enable_prefix_caching': False, 'mm_processor_cache_gb': 0,
              'engine_versions': VERSIONS, 'device_uuid': GPU0_UUID}
    summary = {'size': size, 'config': config, 'frozen': freeze, 'baseline': baseline,
               'runner_sha256': digest(__file__), 'run_sha256': run_fingerprint(config),
               'benchmark_prompt_sha256': hashlib.sha256(benchmark_messages(items[0])[0]['content'].encode()).hexdigest(),
               'started_at': datetime.now(UTC).isoformat(), 'pid': os.getpid(),
               'training_performed': False, 'independent_human_gold': False}
    (out / 'config.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
    telemetry = Telemetry(out / 'gpu-telemetry.jsonl')
    telemetry.thread.start()
    try:
        started = time.perf_counter()
        import torch
        from vllm import LLM, SamplingParams
        from vllm.sampling_params import StructuredOutputsParams
        if torch.cuda.device_count() != 1:
            raise RuntimeError('exactly_one_visible_GPU_required')
        telemetry.phase = 'model_load'
        llm = LLM(model=str(model), dtype='bfloat16', max_model_len=32768,
                  kv_cache_memory_bytes=12 * 1024**3, gpu_memory_utilization=0.85,
                  max_num_seqs=1, enforce_eager=True, enable_prefix_caching=False,
                  mm_processor_cache_gb=0, limit_mm_per_prompt={'image': 6},
                  allowed_local_media_path=str(Path.home() / 'jobis-gpu/pilot-prep-20261022-v1/pilot-v1'),
                  seed=20261022, generation_config='vllm')
        summary['load_seconds_including_imports'] = time.perf_counter() - started
        summary['loaded_gpu'] = gpu_snapshot()
        params = SamplingParams(temperature=0, max_tokens=8192,
                                structured_outputs=StructuredOutputsParams(json=Extraction.model_json_schema()))
        telemetry.phase = 'warmup_text_schema'
        warmup = {'id': 'synthetic-warmup', 'scope': 'posting', 'coverage': 'partial',
                  'blocked_reasons': [], 'documents': [{'id':'body','text':'가상회사에서 개발자를 모집합니다.'}], 'images':[]}
        started = time.perf_counter()
        llm.chat([benchmark_messages(warmup)], sampling_params=params, use_tqdm=False)
        summary['warmup_seconds'] = time.perf_counter() - started
        summary['warmed_gpu'] = gpu_snapshot()
        with (out / 'outputs.jsonl').open('x', encoding='utf-8') as stream:
            for item in items:
                telemetry.phase = 'inference:' + str(item['id'])
                started = time.perf_counter()
                record = {'id': item['id'], 'mode': item['mode'], 'family': item['family'],
                          'started_at': datetime.now(UTC).isoformat(), 'label': None, 'parsed': None,
                          'human_review': 'pending', 'training_eligible': False, 'strict_valid': False,
                          'usable_candidate': False, 'review_reasons': []}
                try:
                    result = llm.chat([benchmark_messages(item)], sampling_params=params, use_tqdm=False)[0]
                    answer = result.outputs[0]
                    record.update(raw=answer.text, finish_reason=answer.finish_reason,
                                  prompt_tokens=len(result.prompt_token_ids or []), output_tokens=len(answer.token_ids))
                    record['inference_seconds'] = time.perf_counter() - started
                    try:
                        record['parsed'] = json.loads(answer.text)
                    except ValueError:
                        pass
                    record['label'] = validate_label(answer.text, item, answer.finish_reason)
                    record['strict_valid'] = True
                    record['review_reasons'] = candidate_review_reasons(record['label'])
                    record['usable_candidate'] = not record['review_reasons']
                    record['error'] = None
                except Exception as error:  # noqa: BLE001 -- 문서별 엔진·검증 실패를 원출력과 함께 보존한다.
                    record['error'] = f'{type(error).__name__}: {str(error)[:3000]}'
                record['elapsed_seconds'] = time.perf_counter() - started
                record['gpu_after'] = gpu_snapshot()
                stream.write(json.dumps(record, ensure_ascii=False) + '\n')
                stream.flush()
                os.fsync(stream.fileno())
                print(json.dumps({k:record.get(k) for k in ('id','mode','inference_seconds','strict_valid','finish_reason','error')},ensure_ascii=False),flush=True)
        summary['completed_count'] = len(items)
        summary['status'] = 'completed'
    except Exception as error:
        summary['status'] = 'failed'
        summary['error'] = repr(error)
        raise
    finally:
        telemetry.close()
        summary['completed_at'] = datetime.now(UTC).isoformat()
        summary['peak_board_mib'] = max((s['used_mib'] for s in telemetry.samples),default=None)
        summary['telemetry_samples'] = len(telemetry.samples)
        (out / 'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('size', choices=REVISIONS)
    args = parser.parse_args()
    run(args.root.resolve(), args.size)
