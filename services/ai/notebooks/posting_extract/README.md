# 작업 기준과 문서 상태

공고 추출 모델·데이터·교사/학생 실험도 Jira에서 업무를 선택해 진행한다. 아래는 develop에 있던 초기 노트북 안내이며 서버의 v3 구현과 동일하다고 보장하지 않는다. 서버 v3는 담당자의 Git 반영 후 이 경로에서 갱신한다. 김태민의 10/22 v2 재현본은 [별도 폴더](../pilot_20261022/README.md)에 보존했다. 현재 기술·서비스 연결 조건은 [작업 계획](../../../../docs/ai-collection-work-plan.md)을 따른다. 이 안내 자체는 새 GPU 실행이나 학습 지시가 아니다.

# 공고 분석 모델 학습 노트북

설계: [`docs/agent-design.md`](../../../../docs/agent-design.md) 4.1·6.1장. 공고를 항목별로 정리하는 작은 모델을 32B 정답으로 학습(증류)한다.

| 파일 | 하는 일 | GPU |
| --- | --- | --- |
| `01_build_dataset.ipynb` | 수집 DB에서 평가 200·예비 30·학습 후보를 나누고 긴 캡처를 자른다 | 안 씀 |
| `extract_v3.py` | 정답 형식(posting-extract.v3), 교사 프롬프트, 생성 강제 스키마, 후처리 | — |
| `extract_v4.py` | 팀 체크포인트용 근무조건 여섯 항목 확장, 기존 v3.5 후처리 재사용 (ADR-0084) | — |
| `run_teacher.py` | 교사(또는 학생) 모델 일괄 실행. 배치마다 저장, 다시 실행하면 이어서 | 32B 약 120GB |
| `train_sft.py` | 교사 라벨로 작은 Qwen3-VL LoRA SFT, 합친 모델 저장 | 2B~8B 수십 GB |
| `compare_labels.py` | 두 라벨 파일(기준·대상)의 항목별 일치율·지어낸 값 비율 | 안 씀 |
| `02_teacher_label.ipynb` | v2 시기 초안. v3에서는 `run_teacher.py`를 쓴다 | — |

## 근무조건 v4 서비스 출력 (2026-10-30)

기존 팀 `ckpt/8b-g1-500/merged`를 그대로 사용한다. 별도 로컬 모델·재학습 없이 `extract_v4`의 생성 스키마와 프롬프트를 사용하며 `jobs[]`에 `salary/work_hours/severance`(문자열 Fact), `insurance/benefits/duties`(Fact 목록)를 추가한다. 자세한 상태·근거 규칙은 [ADR-0084](../../../../docs/adr/0084-posting-work-conditions.md)를 따른다. 실제 GPU 추론 검증은 사용자 요청으로 생략했으며 정확도·처리량은 미측정이다(EXP-0078).

`serve_batch.sh`의 기본 추출 모듈은 v4다. **Git/develop 웹 배포만으로 별도 GPU 작업 폴더가 갱신되지는 않는다.** GPU 서버에 저장소의 `extract_v4.py`, `run_teacher.py`, `serve_batch.sh`를 반영하고 기존 v3~v3.5 모듈을 함께 둔 뒤 다음 실행부터 사용한다. 진행 중인 기존 작업은 중지하지 않는다. 같은 날짜의 v3 결과를 보존하려고 v4 출력은 `data/serving/posting_extract/YYYYMMDD-v4/`에 저장한다. `SERVE_EXTRACT=extract_v35`를 지정하면 기존 날짜별 경로와 v3 계약을 쓴다.

결과 파일을 수집 DB가 있는 환경으로 가져온 뒤 다음 순서로 저장한다. 공유 DB의 다른 표를 덮지 않도록 기존 분석 전용 publish를 쓴다. 실제 결과가 없는 상태에서 합성 결과를 공유 DB에 넣지 않는다.

```bash
# 수집 DB 환경, services/ai에서 실행. 경로는 실제로 가져온 결과 파일이다.
python -m collector.analysis import /path/to/labels_serving.jsonl --manifest /path/to/manifest_serving.jsonl --run YYYYMMDD-v4
python -m collector.shared_db publish --tables posting_analysis
```

import는 실행 기록의 `postprocess_version`을 우선 저장하고, 이전 기록에 없으면 명시 옵션 또는 스키마별 기본값(v3.5/v4.0)을 사용한다. 원문은 기존 수집 표에 보존하고 분석 JSON은 `posting_analysis.label` → `collector_posting_analysis.label`에 저장한다. SQL DDL 변경은 없다. 기존 v3 결과는 그대로 조회하며 새 여섯 항목은 v4로 재분석·저장된 공고부터 채워진다. 조회 요청에서 추론하지 않는다. 이미지 전용 공고는 표 대신 이미지만 보여준다.

## v3 형식을 쓰는 이유 (2026-10-23)

서버 `pilot-prep-20261022-v1`의 v2 형식(Codex 작업)은 모델이 근거의 글자 위치·이미지 좌표를 직접 쓰게 했다. 같은 예비 30건에서 8B·32B 모두 **1건만** 검증을 통과했다. 32B의 인용문 자체는 65%가 원문과 정확히 일치했고, 나머지 대부분은 이미지에서 읽은 문구를 텍스트 근거로 표시한 경우였다.

v3는 v2의 사실·상태·근거 구조를 유지하고 다음만 바꿨다.

- 모델은 근거 **인용문만** 쓰고, 글자 위치는 코드가 원문에서 찾는다(공백 차이 무시). 원문에 없는 인용을 근거로 쓴 사실은 `unknown`으로 강등한다.
- 이미지에서 읽은 인용문은 `verified=False`로 남긴다. OCR 대조는 다음 단계다.
- "값이 있으면 state는 known, known이 아니면 값은 null" 규칙을 vLLM 구조화 출력의 JSON 스키마로 생성 단계에서 강제한다.
- 공고 본문을 JSON 문자열로 감싸지 않고 일반 텍스트로 넣는다. 여러 건을 묶어 처리한다.

결과(예비 30건, 32B): 26건 통과, 근거 390개 중 텍스트 확인 332·이미지 미확인 47·불일치 11(2.8%), 건당 약 5.8초. 실패 4건은 출력 길이 한도(6,144토큰) 초과라 한도를 12,288로 올렸다.

v2 예비 30건과 같은 공고 묶음에 속한 312건(`reserved-dev-groups.jsonl`)과 예비 30건은 01 노트북이 평가·학습에서 뺀다.

## GPU 서버 규칙

- SSAFY 공용 서버, 팀 계정 Jupyter. **배정 GPU는 Device0 하나뿐**이다. 커널이 UUID로 Device0만 보이게 설정돼 있다.
- CPU는 계정당 4개. 오래 걸리는 작업은 노트북 커널이 아니라 백그라운드 프로세스로 돌린다.
- 과거 안내 기준으로 세션은 24시간이며 종료 시 백그라운드 작업이 멈출 수 있다(현재 적용 여부 미확인).
- 32B 작업이 끝나면 **커널을 종료**해 GPU 메모리를 돌려준다.

## 서버에 이미 준비된 것 (2026-10-22)

| 항목 | 위치 |
| --- | --- |
| 기본 환경·커널 "Python (Jobis GPU0)" | `~/.conda/envs/jobis-ai` (torch 2.11 cu128) |
| vLLM 환경·커널 "Python (Jobis vLLM GPU0)" | `~/jobis-gpu/envs/vllm` (vLLM 0.32.0, torch 2.13.0+cu129) |
| 모델 | Qwen3-VL-8B·32B-Instruct, `~/jobis-gpu/cache/huggingface` |
| 설치 기록 노트북 | `~/jobis-gpu/Untitled.ipynb`, 로그 `~/jobis-gpu/logs/` |

### 주의: CUDA 13용 패키지는 동작하지 않는다

서버 드라이버는 CUDA 12.8까지 지원한다. `pip install vllm` 기본 배포판은 CUDA 13용 torch를 함께 설치해 `The NVIDIA driver on your system is too old` 오류가 난다. 아래처럼 CUDA 12.9용으로 맞춘다(12.x끼리는 호환된다).

### 환경을 다시 만들 때

아래는 실제로 실행한 단계를 한 번에 정리한 것이다. 이 순서 그대로 처음부터 실행해 보지는 않았다.

```bash
cd ~/jobis-gpu
UV=~/.conda/envs/jobis-ai/bin/uv
export UV_CACHE_DIR=~/jobis-gpu/cache/uv HF_HOME=~/jobis-gpu/cache/huggingface
$UV venv envs/vllm --python ~/.conda/envs/jobis-ai/bin/python
source envs/vllm/bin/activate
$UV pip install "https://github.com/vllm-project/vllm/releases/download/v0.32.0/vllm-0.32.0+cu129-cp38-abi3-manylinux_2_28_x86_64.whl" --torch-backend cu129
$UV pip install torch==2.13.0 torchvision==0.28.0 torchaudio==2.11.0 torchcodec --torch-backend cu129 \
  --reinstall-package torch --reinstall-package torchvision --reinstall-package torchaudio --reinstall-package torchcodec
$UV pip install transformers peft trl accelerate datasets qwen-vl-utils pillow ipykernel ipywidgets huggingface_hub
python -c "import torch, vllm; print(vllm.__version__, torch.__version__, torch.cuda.is_available())"
hf download Qwen/Qwen3-VL-8B-Instruct
hf download Qwen/Qwen3-VL-32B-Instruct
```

커널 등록: `~/.local/share/jupyter/kernels/jobis-vllm-gpu0/kernel.json`의 `argv`를 `envs/vllm/bin/python -m ipykernel_launcher -f {connection_file}`로, `env`를 `~/jobis-gpu/runtime-env.json` 내용(Device0 UUID, 스레드 4, `HF_HOME`)으로 둔다.

## 데이터

노트북은 `~/jobis-gpu/data/`의 `jobs.db`와 `posting_images/`를 읽는다(`JOBIS_DATA`로 변경 가능). **캡처 이미지는 공유 MySQL로 동기화되지 않는다.** 수집 PC(`services/ai/data/`)에서 묶어 올린다.

```bash
# 수집 PC
cd services/ai/data && tar -cf jobis_data.tar jobs.db posting_images
# Jupyter에 업로드한 뒤 서버 터미널 (정상 크기는 수집 PC의 파일 크기와 같아야 한다)
ls -l ~/jobis-gpu/jobis_data.tar
mkdir -p ~/jobis-gpu/data && tar -xf ~/jobis-gpu/jobis_data.tar -C ~/jobis-gpu/data
```

평가 세트는 **캡처를 모두 모은 데이터로 한 번만** 만들고 고정한다. 데이터가 바뀌면 분할도 바뀌므로 `OUT_DIR`을 새 버전(`v2`)으로 둔다.

## 진행 순서

스크립트는 `~/jobis-gpu/`에 두고 백그라운드로 실행한다. **`envs/vllm/bin`을 PATH에 넣어야 한다**(빠지면 vLLM 컴파일 단계에서 `ninja` 오류).

```bash
cd ~/jobis-gpu && source envs/vllm/bin/activate   # 커널 환경(Device0 UUID, HF_HOME)도 함께 필요
V1=data/training/posting_extract/v1
# 1. 데이터 분할: 01_build_dataset.ipynb 실행 (서버 vLLM 환경에 nbformat이 없어 코드 셀을 직접 실행했다)
# 2. 교사 정답 (예비 → 평가 → 학습)
nohup python run_teacher.py --manifest $V1/manifest_pilot.jsonl --out $V1/labels_v3_32b_pilot.jsonl --model Qwen/Qwen3-VL-32B-Instruct > logs/teacher_32b_pilot.log 2>&1 &
python run_teacher.py --manifest $V1/manifest_eval.jsonl --out $V1/labels_v3_32b_eval.jsonl --model Qwen/Qwen3-VL-32B-Instruct --batch 64 --max-tokens 12288
python run_teacher.py --manifest $V1/manifest_train.jsonl --out $V1/labels_v3_32b_train.jsonl --model Qwen/Qwen3-VL-32B-Instruct --batch 64 --max-tokens 12288
# 3. 학습 (4B → 2B → 8B)
python train_sft.py --data $V1 --labels $V1/labels_v3_32b_train.jsonl --model Qwen/Qwen3-VL-4B-Instruct --out ckpt/4b
# 4. 학생 평가: 합친 모델로 평가 세트 실행 후 32B(나중에는 사람 검수 정답)와 비교
python run_teacher.py --manifest $V1/manifest_eval.jsonl --out $V1/labels_v3_4b-sft_eval.jsonl --model ckpt/4b/merged --batch 64 --max-tokens 12288 --gpu-mem 0.5
python compare_labels.py --ref $V1/labels_v3_32b_eval.jsonl --pred $V1/labels_v3_4b-sft_eval.jsonl --manifest $V1/manifest_eval.jsonl
```

- JSONL은 `split("\n")`으로 읽는다. 공고 본문에 U+2028 같은 문자가 있어 `splitlines()`는 한 줄을 둘로 나눈다.
- 학습 손실은 정답(assistant) 부분에만 걸린다. 근거 불일치가 20%를 넘는 라벨은 학습에서 뺀다(`--max-invalid`).
- 평가 200건은 사람이 32B 결과를 원문과 비교해 고친 뒤, 최종 비교를 그 정답 기준으로 다시 한다.
