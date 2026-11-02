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

## 근무조건 v4 서비스 출력 (2026-11-02)

기존 팀 `ckpt/8b-g1-500/merged`를 그대로 사용한다. 별도 로컬 모델·재학습 없이 `extract_v4`의 생성 스키마와 프롬프트를 사용하며 `jobs[]`에 `salary/work_hours/severance`(문자열 Fact), `insurance/benefits/duties`(Fact 목록)를 추가한다. 자세한 상태·근거 규칙은 [ADR-0084](../../../../docs/adr/0084-posting-work-conditions.md)를 따른다. 최초에는 실제 GPU 검증을 생략했지만(EXP-0078), 이후 H200 검증에서 의미 오류를 확인했다([EXP-0081](../../../../docs/records/experiments/0081-posting-h200-v4-validation.md)). 후속 개선과 실제 DB 재검증은 [EXP-0082](../../../../docs/records/experiments/0082-posting-v41-semantic-validation.md)에 기록한다.

저장소의 `serve_batch.sh` 기본 추출 모듈은 v4다. **Git/develop 웹 배포만으로 별도 GPU 작업 폴더가 갱신되지는 않는다.** 전체 `services/ai` 구조에서 실행하거나, 독립 GPU 폴더에는 `extract_v3.py`~`extract_v35.py`, `extract_v4.py`, `evidence_alignment.py`, `run_teacher.py`와 `collector/__init__.py`, `collector/condition_audit.py`를 함께 배치한다. EXP-0084까지는 전용 검증 폴더만 사용했고, 공용 실행기 갱신·실제 저장 재분석은 [EXP-0085](../../../../docs/records/experiments/0085-posting-gpu-rollout.md)에 구분해 기록한다. 같은 날짜의 v3 결과를 보존하려고 v4 출력은 `data/serving/posting_extract/YYYYMMDD-v4/`에 저장한다. `SERVE_EXTRACT=extract_v35`를 지정하면 기존 날짜별 경로와 v3 계약을 쓴다.

실행 시작 시 입력 SHA-256·모델·프롬프트·후처리 버전을 `run_binding.json`에 묶는다. 입력/설정이 바뀌었거나 기존 결과에 binding이 없으면 새 출력 경로를 사용한다. 손상된 JSONL에는 추가하지 않는다. 인프라 실패만 최대 세 번 재개하며, 모델 프로세스가 정상 종료했어도 의미 검증 실패·누락이 남으면 종료 코드 1이다. 실패 결과를 정상 결과로 간주해 게시하면 안 된다. 이 스크립트를 배치하는 것과 수집 예약에 GPU 분석을 연결하는 것은 별도다.

공용 배치는 초기·오류 피드백 재시도를 각각 최대 64건으로 묶는다. 공고별 오류 문맥과 최대 두 번 재시도, 모든 원응답 보존은 동일하다. `run_teacher.py` 직접 실행의 `--retry-batch-size` 기본값은 1이라 기존 순차 동작을 유지한다. 공용 GPU 메모리 비율은 0.25를 유지하며, 다른 배치 크기나 메모리 예산 비교는 별도 실행 경로와 실행 설정 기록을 사용한다.

현재 저장소 계약은 프롬프트 `teacher-v4.4-work-conditions`, 후처리 `v4.5`, 검사기 `conditions-v6`다. 기존 팀 8B 가중치와 프롬프트는 바꾸지 않았다. 보험·퇴직제도 혼합, 명시된 보험/퇴직/휴가·식사·주간 근무일과 일부 명확한 업무 목록의 누락, 근거 부적합·부정 조건 손실·값의 제어문자·번호형 해외 근무지 손실·경력 분류와 자격요건의 모순을 검사한다. 범용 의미 정답 판정은 아니며 단서가 없는 임의 문장과 직무별 적용 범위는 별도 검수가 필요하다. 검사 실패 시 같은 모델에 오류 위치와 실제 근거 후보를 돌려주어 최대 2회 재추출하고 모든 시도를 JSONL에 남긴다(`attempt`, `retry_of_raw_sha256`). 값은 있어도 잘못된 인용으로 unknown이 된 경우를 구별하며 규칙으로 값/근거를 채우지 않는다. `--validation-retries 0`은 재시도를 끈다. 기존 v3는 기본 0회이며 다중 샘플(`--n > 1`)과 재추출은 함께 쓰지 않는다. 새 프롬프트 결과는 SQL 수입·소비 어댑터에서도 검사하며 실패한 label을 정상 표로 저장하지 않는다. 문법 컴파일 등 생성 엔진 오류는 의미 수정 재시도를 하지 않는다. 전체 생성 형식은 유지하고 location 문자열만 300자에서 1200자로 늘려 여러 상세 주소를 보존한다.

v4.4는 팀 모델이 학습한 전체 JSON 생성 형식을 유지한다. 단일 직무의 명시적 자격요건/근무지역 구역에서 세부 조항·전체 주소 누락, 본문 경력무관과 enum의 불일치, 주당 근무일수의 benefits 혼입, 고용주 수당의 preferred 혼입과 순수 우대 문구의 requirements 혼입을 추가 검사한다. 구역 제목과 실제 요구사항을 구분하고 우대 조건을 필수로 올리지 않는다. 단일 직무에서 모델이 이미 출력한 known 문자열이 원문에 **정확히 한 번** 있고 같은 절의 부정 조건이 누락되지 않았을 때만, 잘못된 근거 참조를 그 원문 구절에 연결한다(직무명·여섯 확장 필드·자격요건·우대사항). 값 내용·상태·기존 근거는 바꾸지 않는다. 보험/퇴직제도 전용 항목에 정확히 같은 값이 있고 양쪽의 실제 원문 근거와 유일한 일치·부정 조건을 확인한 경우에만 benefits의 중복 사실을 제거한다. 근무시간과 정확히 같은 주간 일정의 benefits 중복, 지급 혜택과 정확히 같은 수당의 preferred 중복도 같은 근거 조건에서 제거한다. preferred와 정확히 같은 순수 우대 문구는 requirements에서 제거하되 필수 기준이나 혼합 문장은 제외한다. 휴가와 일정이 섞인 문장은 통째로 지우지 않고 재추출한다. 전용 항목은 보존하며 새로운 사실을 만들거나 이동하지 않는다. 여러 직무, 반복 출현, 공백 차이, 근무지·경력 분류값, 누락된 사실은 이 방식으로 채우지 않는다. 조립 후에도 같은 의미 검사를 적용하고 남은 오류만 기존 전체 JSON 재추출을 최대 두 번 수행한다.

v4.5는 위 v4.4 동작을 유지하면서 검사 경계를 보완한다. 필수 조항이 아닌 자격요건 도입 문장을 별도 누락으로 요구하지 않고, 전각 목록 기호를 업무 내용과 구분하며, 채용 전형의 건강검진을 재직자 복리후생으로 요구하거나 잘못 분류하지 않도록 검사한다. 실제 근거 불일치·업무 누락·보험/퇴직/휴가 혼합·주간 근무일 오분류를 일괄 허용하는 변경은 아니다. 기존 v4.4 SQL 결과는 저장 버전을 유지한 채 계속 조회하며 자동 재분석·DB 변경은 하지 않는다. 새 재분석은 v4.5 binding과 일치하는 생산 코드만 받아들인다. v4.4 첫 256건의 보존·CPU 파생 처리 계획과 후속 검증 상태는 [EXP-0085](../../../../docs/records/experiments/0085-posting-gpu-rollout.md)에 기록한다.

실제 모델 응답은 `model_raw`와 `model_raw_sha256`에 보존한다. 근거를 연결한 조립본은 `raw_kind=evidence_aligned`, `composition_version=exact-source-evidence-v1`, `evidence_repairs`의 필드 경로·이전/새 참조·원문 위치·해시로 구분한다. 중복 제거가 있으면 `raw_kind=source_grounded`, `composition_version=exact-source-repair-v1`, `classification_repairs`에 제거 경로·전용 항목 경로·제거된 사실 해시를 남긴다. `raw`에는 기존 후처리가 검사할 조립본을 넣으며 이를 순수 모델 출력으로 표시하지 않는다. 원출력과 모든 재시도/보정 이력은 실행 JSONL에 남는다. SQL에는 기존 원문 본문과 검증된 분석 label을 저장하며 DDL은 바뀌지 않는다. 새 필드별 생성 형식은 실제 팀 모델에서 성능이 악화되어 채택하지 않았다([EXP-0083](../../../../docs/records/experiments/0083-posting-field-repair.md)). 나머지 항목 검증은 [EXP-0084](../../../../docs/records/experiments/0084-posting-completeness.md)에 기록한다.

결과 파일을 수집 DB가 있는 환경으로 가져온 뒤 다음 순서로 저장한다. 공유 DB의 다른 표를 덮지 않도록 기존 분석 전용 publish를 쓴다. 실제 결과가 없는 상태에서 합성 결과를 공유 DB에 넣지 않는다.

```bash
# 수집 DB 환경, services/ai에서 실행. 경로는 실제로 가져온 결과 파일이다.
python -m collector.analysis import /path/to/labels_serving.jsonl --manifest /path/to/manifest_serving.jsonl --run YYYYMMDD-v4
python -m collector.shared_db publish --tables posting_analysis
```

import는 실행 기록의 `postprocess_version`을 우선 저장하고, 이전 기록에 없으면 명시 옵션 또는 스키마별 기본값(v3.5/v4.0)을 사용한다. 원문은 기존 수집 표에 보존하고 분석 JSON은 `posting_analysis.label` → `collector_posting_analysis.label`에 저장한다. SQL DDL 변경은 없다. 기존 v3 결과는 그대로 조회하며 새 여섯 항목은 v4로 재분석·저장된 공고부터 채워진다. 조회 요청에서 추론하지 않는다. 학력 표는 원문 근거가 확인된 전문학사도 표시하며, 학력 필수 기준 뒤의 괄호 속 우대 전공 때문에 학력 전체를 숨기지 않는다. 원문·모델 label은 바꾸지 않는다. 이미지 전용 공고는 표 대신 이미지만 보여준다.

### 기존 분석을 보존하는 재분석

`collector.analysis_rollout`은 기존 분석이 있는 개발 저장소의 재분석용 명령이다. 분석 연결은 기존 `POSTING_ANALYSIS_MYSQL_*`를 쓰며, 명시적 `--apply` 없이는 SQL을 쓰지 않는다. 원문·이전 분석을 포함하는 snapshot/manifest/결과 파일은 Git 제외 비공개 경로에 보관한다.

```bash
python -m collector.analysis_rollout snapshot --directory /private/rollout --local-db /private/jobs.db
# 위 manifest를 새 GPU 출력 경로의 manifest_serving.jsonl로 복사하고 실제 serve_batch.sh를 실행한다.
# 결과 JSONL과 같은 실행의 run_binding.json을 다시 가져온다.
python -m collector.analysis_rollout publish --directory /private/rollout \
  --labels /private/results/labels_serving.jsonl --binding /private/results/run_binding.json \
  --producer-directory /trusted/current-producer --model ckpt/8b-g1-500/merged --run YYYYMMDD-v4
# dry-run의 갱신/충돌 수를 검토한 뒤 같은 명령에 --apply를 붙인다.
```

`--producer-directory`에는 GPU와 일치하는 신뢰된 위 추출 코드 묶음을 둔다. 실제 모델 원출력을 같은 코드로 다시 처리해 label·근거 보정 이력까지 확인한다. 실패 결과는 이전 분석을 덮지 않으며 원문·기존 분석이 스냅샷 이후 바뀌었으면 건너뛴다. 이미지 전용·긴 본문·원문 불일치 등 제외 사유는 별도로 집계한다. `progress.json`은 준비 진행 상태이며 최종 완료 증거는 `summary.json`이다.

수집 게시와 재분석 반영은 공통 MySQL 잠금으로 직렬화한다. 과거 게시의 일부 변경이 완료 watermark보다 늦으면 재분석으로 그 게시를 완료 처리하지 않고 중단한다. 이전 버전 게시기는 새 잠금을 따르지 않으므로 실제 적용 전에 기존 작성 작업이 없는지 확인해야 한다. 분석 표·완료 게시 기록만 쓰며 원문 표·실패 대상·다른 표를 삭제하지 않는다.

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
