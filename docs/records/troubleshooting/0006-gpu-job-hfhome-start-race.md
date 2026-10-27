# TS-0006: GPU 작업 재시작 후 모델 로드 실패와 동시 시작 메모리 경합

- **상태:** 해결
- **날짜:** 2026-10-26
- **영역:** ai
- **관련:** EXP-0010·0011·0014·0015, S15P31B103-131, 코드 `feature/posting-extract-training` 46ce766(`gpu_wait.sh`)

## 증상

두 가지 실패가 같은 밤에 겹쳤다.

1. 동시 시작 메모리 경합(2026-10-25 21:20, 2026-10-26 01:10, 09:33). 학습·평가 스크립트 여러 개가 Device0를 나눠 쓰는데, 한 작업이 끝난 직후 대기 중이던 작업 둘 이상이 함께 시작하면 vLLM 엔진이 뜨지 않았다.
   ```
   ValueError: Free memory on device cuda:0 (27.85/139.81 GiB) on startup is less than desired GPU memory utilization (0.3, 41.94 GiB). Decrease GPU memory utilization or reduce GPU memory used by other processes.
   ValueError: No available memory for the cache blocks. Try increasing `gpu_memory_utilization` when initializing the engine ...
   RuntimeError: Engine core initialization failed. See root cause above.
   ```
   EXP-0010 D 평가(목록 정보 없음)와 EXP-0011 Soup 평가가 두 번 시도 모두 실패했고, EXP-0014 F 평가는 두 번째 시도에서 성공했다.
2. 모델 로드 실패(2026-10-26 09:13). 아침에 노트북에서 EXP-0015 8B 학습을 띄우자 6초 만에 끝났다.
   ```
   huggingface_hub.errors.LocalEntryNotFoundError: Cannot find the requested files in the disk cache and outgoing traffic has been disabled.
   OSError: We couldn't connect to 'https://huggingface.co' to load the files, and couldn't find them in the cached files.
   [exp0015] 2026-10-26 09:13:30 학습 실패
   ```
   같은 조건에서 학습한 체크포인트(`ckpt/4b-v32-e2/merged`, 로컬 경로)는 정상으로 불러왔다.

## 환경

SSAFY 공용 GPU 서버(Jupyter), H200 NVL Device0 공용, vLLM 0.32.0+cu129, transformers 5.19.0, huggingface_hub(가상환경 `envs/vllm`). 작업은 노트북 커널에서 `setsid nohup bash exp00NN_*.sh &`로 띄운다. 스크립트는 `HF_HUB_OFFLINE=1`을 쓴다. 모델 캐시는 `~/jobis-gpu/cache/huggingface`에 있다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 다른 사용자가 Device0를 많이 써서 평가가 실패했다 | 실패 시각 로그에서 같은 Device0 작업 확인. 21:18~21:20 EXP-0010·0011 학습 종료 → 각각 평가·다음 학습이 몇 초 차이로 시작 | 틀림(자기 작업끼리 경합) |
| 2 | `wait_mem`이 남은 메모리만 보고 통과시켜, 여러 작업이 같은 순간 같은 여유분을 자기 몫으로 본다 | `gpu_wait.sh`에 잠금·간격이 없음. vLLM은 시작 시 남은 메모리를 확인하는데, 먼저 뜬 작업이 메모리를 잡는 데 수십 초 걸린다 | 맞음 |
| 3 | 8B 모델 캐시가 지워졌다 | `~/jobis-gpu/cache/huggingface/hub`에 `models--Qwen--Qwen3-VL-8B-Instruct` 있음 | 틀림 |
| 4 | 커널을 다시 시작하면서 커널 환경 변수 `HF_HOME`이 빠졌다 | 스크립트 중 `HF_HOME`을 설정하는 것은 초기 환경 설정 1개뿐이고, 실험 스크립트들은 커널에서 물려받은 값에 기대고 있었다. 새 커널 환경에 `HF_HOME`을 넣고 다시 띄우자 정상 로드 | 맞음 |

## 근본 원인

1. `wait_mem`이 "확인"과 "시작" 사이를 보호하지 않았다. 남은 메모리를 보고 통과한 작업이 실제로 메모리를 잡기 전에 다른 작업도 같은 값을 보고 통과했다.
2. 실험 스크립트가 모델 캐시 위치를 스스로 정하지 않고, 노트북 커널의 환경 변수에 의존했다. 브라우저를 닫은 뒤 커널이 다시 시작되면서 그 값이 사라졌고, `HF_HUB_OFFLINE=1`이라 기본 캐시 위치에서 찾다가 실패했다. 로컬 경로 체크포인트는 캐시를 쓰지 않아 증상이 일부 모델에만 나타났다.

## 해결

- 46ce766: `gpu_wait.sh`
  - `HF_HOME`이 비어 있으면 `~/jobis-gpu/cache/huggingface`로 채운다.
  - `wait_mem`에서 확인·시작 기록을 `flock` 잠금 안에서 하고, 직전 작업 시작 후 150초가 지나야 다시 확인한다.
- 실패한 평가 2건(D 목록 정보 없음, Soup)은 2026-10-26 09:02 같은 조건으로 다시 돌려 결과를 얻었다. EXP-0015는 09:33에 다시 시작했다.

## 재발 방지

- 모든 실험 스크립트가 `gpu_wait.sh`를 source하므로, 새 스크립트도 자동으로 두 조치를 받는다.
- 노트북에서 백그라운드 작업을 띄운 뒤에는 로그 첫 줄만 보지 말고, 1~2분 뒤 진행률(학습 단계·평가 진행)과 GPU 메모리 사용을 다시 확인한다. 이번 8B 실패는 로그 첫 줄("학습 예시 2605건")만 보고 시작됐다고 판단해 20분 늦게 발견했다.

## 배운 점

- 공용 GPU에서 대기열 방식으로 작업을 이어 붙일 때, "남은 메모리 확인"은 잠금 없이는 안전하지 않다.
- 장시간 무인 작업의 환경 변수는 스크립트 안에서 정한다. 대화형 커널의 상태에 기대지 않는다.
