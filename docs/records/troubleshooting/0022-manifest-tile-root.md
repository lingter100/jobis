# TS-0022: 입력 목록만 다른 폴더로 옮긴 재분석이 이미지를 못 찾고 중단됨

- **상태:** 해결
- **날짜:** 2026-10-29
- **영역:** ai
- **관련:** EXP-0052, S15P31B103-225, `services/ai/notebooks/posting_extract/exp0052_reanalyze.sh`

## 증상

EXP-0052에서 2026-10-26 서비스 입력(`data/serving/posting_extract/20261026/manifest_serving.jsonl`)을 새 폴더 `20261026_8b-g1-500/`에 복사해 8B로 다시 분석했다. 그러자 첫 묶음 전처리에서 vLLM이 멈추고, 같은 오류로 두 번 연속 중단됐다. 출력 파일은 0줄이었다.

```
(EngineCore pid=3178013) ERROR 10-29 10:17:47 [core.py:2056] RuntimeError: cannot schedule new futures after shutdown
  File ".../vllm/entrypoints/common/offline.py", line 218, in _preprocess_chat
    _, engine_inputs = renderer.render_chat(
[exp0052b] 2026-10-29 10:17:50 분석 중단, 이어서 다시 시도
```

## 환경

- GPU 서버 Device0, vLLM 0.32.0
- `run_teacher.py --extract-module extract_v35 --batch 64 --gpu-mem 0.25`, 모델 `ckpt/8b-g1-500/merged`
- 입력 목록: 같은 행을 담은 복사본(`manifest_eval_first.jsonl`, `manifest_serving.jsonl`)

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 8B 모델이나 GPU 메모리 문제 | 같은 모델·설정의 속도 측정(평가 입력)은 바로 전에 실패 0으로 끝남 | 틀림 |
| 2 | 입력 목록 내용이 깨졌다 | 원본에서 id로 걸러 만든 행이고 줄 수(4,075)가 맞음 | 틀림 |
| 3 | 이미지 조각 경로를 못 찾는다 | `run_teacher.py`가 `tile_root = a.manifest.parent`로 이미지 기준 폴더를 정하고 `allowed_local_media_path`로 넘긴다. 원본 폴더에는 `tiles/`가 있지만 새 폴더에는 없었다 | 맞음 |

## 근본 원인

- 입력 목록의 이미지 조각 경로는 **입력 목록 파일이 있는 폴더 기준 상대 경로**다.
- 목록 파일만 다른 폴더로 복사하면, 이미지가 들어 있는 공고를 처리할 때 파일을 찾지 못한다. 그 순간 vLLM 엔진이 종료되고, 같은 묶음의 나머지 요청은 `cannot schedule new futures after shutdown`으로 실패한다.
- 실제 원인(파일 없음)은 앞쪽 줄에 있고, 겉으로 많이 보이는 오류는 뒤따라 난 것이다.

## 해결

- 서버에서 원본 `tiles/`를 새 폴더에 하드 링크로 연결했다(`cp -al 20261026/tiles 20261026_8b-g1-500/`). 같은 디스크라 추가 용량이 없고, 실제 경로가 허용 폴더 안에 있다(심볼릭 링크는 허용 폴더 밖으로 풀릴 수 있어 쓰지 않았다).
- 연결한 뒤 분석은 정상으로 돌았다. 다만 스크립트의 평가용 행 재시도 3번이 이미 모두 실패한 뒤여서, 스크립트가 전체 목록(원래 순서)으로 넘어가 있었다. 10:26에 스크립트를 다시 실행해 평가용 행부터 분석하게 했다. 이미 끝난 64행은 보존됐다.
- `exp0052_reanalyze.sh`가 새 폴더를 만들 때 `tiles/`를 함께 연결하도록 고쳤다.

## 같은 날 겪은 관련 문제: 대기 중 스크립트 종료가 미뤄짐

- 측정이 끝나기를 기다리던 이전 재분석 스크립트를 `kill`로 종료했다. 그런데 이미 분석 프로세스를 띄운 뒤라 bash가 자식이 끝날 때까지 신호 처리를 미뤘다.
- 그사이 이전 분석 프로세스(부모가 init으로 바뀐 고아 프로세스)가 같은 출력 파일에 쓸 뻔했다. 분석 프로세스와 vLLM 엔진을 직접 종료해 해결했다. 출력은 비어 있었다.
- 재발 방지: 실행 중인 스크립트를 바꿀 때는 자식 프로세스(`run_teacher.py`, `VLLM::EngineCore`)까지 종료됐는지 `ps`로 확인한 뒤 새 스크립트를 시작한다.

## 재발 방지

- 입력 목록을 다른 폴더에 둘 때는 `tiles/`를 같이 연결하거나, 목록을 원본 폴더에 두고 출력만 새 폴더로 보낸다.
- 오류가 많이 찍히면 첫 `ERROR`·`Traceback`부터 본다.

## 배운 점

- 경로 기준이 "목록 파일 위치"인 도구는 목록만 복사하면 조용히 깨진다. 스크립트가 경로 기준을 함께 옮겨야 한다.
