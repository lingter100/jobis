# 현재 담당과 문서 상태

공고 추출 모델·데이터·교사/학생 실험의 담당자는 윤홍준이다. 아래는 develop에 있던 초기 노트북 안내이며 서버의 v3 구현과 동일하다고 보장하지 않는다. 서버 v3는 담당자의 Git 반영 후 이 경로에서 갱신한다. 김태민의 10/22 v2 재현본은 [별도 폴더](../pilot_20261022/README.md)에 보존했다. 현재 역할·서비스 연결 조건은 [작업 계획](../../../../docs/ai-collection-work-plan.md)을 따른다. 이 안내 자체는 새 GPU 실행이나 학습 지시가 아니다.

# 공고 분석 모델 학습 노트북

설계: [`docs/agent-design.md`](../../../../docs/agent-design.md) 4.1·6.1장. 공고를 항목별로 정리하는 작은 모델을 32B 정답으로 학습(증류)한다.

| 노트북 | 하는 일 | GPU | 커널 |
| --- | --- | --- | --- |
| `01_build_dataset` | 수집 DB에서 평가 200·예비 30·학습 후보를 나누고 긴 캡처를 자른다 | 안 씀 | 아무거나 (Pillow 필요) |
| `02_teacher_label` | Qwen3-VL-32B로 공고 분석 정답을 만든다. 배치마다 저장, 다시 실행하면 이어서 | 약 120GB | Python (Jobis vLLM GPU0) |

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

1. `01_build_dataset` 전체 실행 → `~/jobis-gpu/data/training/posting_extract/v1/`에 manifest·tiles·build_info 생성
2. `02_teacher_label`에서 `SPLIT = "pilot"`으로 30건 실행 → 결과 셀로 품질 확인, 필요하면 프롬프트 수정(`PROMPT_VERSION` 올림)
3. `SPLIT = "eval"` → `"train"` 순서로 실행 (예상 1~2시간, 실제 속도는 pilot에서 확인)
4. 평가 200건은 사람이 32B 결과를 원문과 비교해 고친다
5. 학습(2B·4B·8B LoRA)·평가 노트북은 다음 작업
