# 2026-10-22 pilot v2 재현 보관본

공고 모델 개발은 Jira에서 업무를 선택해 진행한다. 이 폴더와 `modeling/posting_extract/`는 기존 v2 pilot의 재현·회귀 검사에만 사용한다. 새 데이터 분할·v3 라벨·학습 작업은 이 경로에서 시작하지 않는다. 현재 기술 연결 기준은 [작업 계획](../../../../docs/ai-collection-work-plan.md)을 따른다. 아래는 당시 실행 조건을 보존한 기록이다.

# 공고 추출 후보 데이터·교사 라벨 준비

[통합 설계](../../../../docs/agent-design.md), [ADR-0031](../../../../docs/adr/0031-posting-extraction-teacher-integration.md), [데이터·평가](../../../../docs/ai-collection-data-evaluation.md)를 먼저 읽는다. **32B 출력은 후보이며 정답·학습 승인이 아니다. 현재 학습하지 않는다.**

> 2026-10-22 후속 실측: 업로드 공고 17,635건·이미지 5,390장을 확인하고 실제 pilot 30건(텍스트 20·이미지 10)을 `~/jobis-gpu/pilot-prep-20261022-v1/pilot-v1/`에 준비했다. 입력 검수·이용 권리·독립 정답은 대기이며 추론·학습은 하지 않았다. [실제 준비 보고서](../../../../docs/collection/2026-10-22-gpu-pilot-preparation.md), [ADR-0033](../../../../docs/adr/0033-real-pilot-input-reservation.md)를 우선 확인한다. 아래의 “이번 통합에서 미확인” 문구는 이전 설계 통합 시점을 가리킨다. 서버 루트의 기존 노트북은 갱신하거나 실행하지 않았고, 이번 코드는 별도 준비 폴더에 고정했다. 이후 전체 분할을 만들 때 개발 전용 예약 312건을 반드시 반영해야 한다.

> 이후 사용자가 Codex의 원문 검수와 8B·32B 실제 pilot 추론을 승인했다. [별도 benchmark 보고서](../../../../docs/collection/2026-10-22-pilot-benchmark.md)와 [ADR-0034](../../../../docs/adr/0034-agent-reviewed-pilot-benchmark.md)를 참고한다. `pilot_benchmark.py`는 이번 고정 30건의 agent 검수와 실행 승인만 인정하며 일반 노트북·teacher 게이트는 그대로다. 이 경로의 `input_reviewed=true`는 명시된 `input_reviewer=Codex agent`를 뜻하며 독립 사람 검수가 아니다. 학습 금지·사람 gold pending·권리 unknown은 유지한다.

| 파일 | 역할 | 실행 경계 |
| --- | --- | --- |
| `01_build_dataset.ipynb` | 읽기 전용 DB 스냅샷·입력 검수·기업/중복 그룹 분할·새 버전 manifest | CPU만 사용, 기존 출력 폴더는 덮어쓰지 않음 |
| `02_teacher_label.ipynb` | 후보 라벨 작업 미리보기 | 기본 GPU 실행 false. 별도 지시 후에만 변경 |
| `../../modeling/posting_extract/` | 두 노트북과 CLI가 공유하는 실제 로직 | CPU import 가능, 학습/API 코드 없음 |
| `input-review.example.json` | 공고 ID별 입력·출처·그룹·권리 검수 서식 | 예제는 미승인. 실제 값을 별도 파일에 기록 |
| `teacher-config.example.json` | 모델 snapshot·엔진·실행 설정 서식 | revision/경로/transformers 빈값을 실측으로 채우기 전 실행 불가 |

## 서버·환경

- 배정 GPU는 **Device0 하나**다. UUID는 `GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0`. 커널 환경과 CLI 모두 이 장치만 보이게 한다. 배정은 독점 사용 보장이 아니다.
- CPU는 계정당 4개, 오래 걸리는 작업은 CLI 백그라운드로 실행한다. 과거 세션 24시간 안내의 현재 적용 여부는 미확인이고 백그라운드도 세션 종료 후 생존을 보장하지 않는다.
- 친구 전달 상태(2026-10-22): 기본 환경 `~/.conda/envs/jobis-ai`, vLLM 환경 `~/jobis-gpu/envs/vllm`, 커널 `Python (Jobis vLLM GPU0)`, vLLM 0.32.0·torch 2.13.0+cu129, Qwen3-VL 8B/32B 캐시 `~/jobis-gpu/cache/huggingface`. **이번 통합에서 서버 상태·model revision·현재 사용량을 재확인한 것은 아니다.**
- 환경을 임의 재설치하지 않는다. 기존 설치 기록은 `~/jobis-gpu/Untitled.ipynb`, `~/jobis-gpu/logs/`에서 확인한다. 단순 `pip install vllm`로 패키지를 덮지 않는다. 정확한 CUDA wheel과 설치 버전을 기록한다.
- [vLLM 0.32 설치 문서](https://docs.vllm.ai/en/v0.32.0/getting_started/installation/gpu/)와 [NVIDIA 호환 문서](https://docs.nvidia.com/deploy/cuda-compatibility/minor-version-compatibility.html)를 기준으로 재현한다. 'pip 기본이 항상 CUDA 13', 'CUDA 12.x끼리는 무조건 호환'으로 일반화하지 않는다.
- GPU 패키지는 GPU 환경에만 둔다. CPU 도구는 기존 AI 환경의 Pillow/Pydantic을 사용한다. 이 변경은 의존성 설치·잠금 파일 변경을 하지 않았다.
- 0.85 메모리 비율은 32B 후보 설정이다. 약 120GB 실측·예약 또는 동시 실행 허가를 뜻하지 않는다. 실제 작업 후 프로세스/커널을 종료해 메모리를 반환한다.

## 데이터와 입력 검수

자료는 `jobs.db`, `posting_images/`로 구성된다. 캡처는 공유 MySQL에 포함되지 않는다. 전달된 `jobis_data.tar`의 1,933,127,680바이트는 특정 업로드의 예상 크기일 뿐 무결성 증명이 아니다. 수집 PC와 서버에서 SHA-256을 비교하고, 압축 목록에 예상 DB/이미지만 있는지 확인한 뒤 **새 데이터 폴더**에 푼다. 이번 작업은 업로드나 압축 해제를 실행하지 않았다.

원본 DB를 읽을 때 SQLite backup으로 WAL을 포함한 일관된 스냅샷을 얻고 해시를 남긴다. 크기/해시/출처 시점/공고-이미지 대응을 확인한다. input review는 별도 JSON에 공고 ID를 키로 기록한다.

- 텍스트가 충분하면 기본 text 후보, 아니면 image 후보. `input_reviewed=true`는 사람이 본문·표·포스터와 비교해 이 입력이 필요한 정보를 보존하는지 확인했다는 뜻이다. 자동 길이 판정을 검수로 대체하지 않는다.
- 원문 coverage와 scope를 기록한다. posting은 실제 지원 폼 전체가 아니다. 로그인 뒤 문항은 공용 corpus에 임의 수집하지 않는다.
- 12,000자 초과 또는 16타일 초과는 앞부분만 자르지 않고 격리한다. 현재 자동 섹션 분할/재조합은 없다. 별도 문서/섹션을 보존하고 평가 기준을 정한 뒤 확장한다.
- `group_reviewed`는 기업 별칭·재공고·유사 양식을 검수했는지다. `template_group`에는 확인한 유사 양식 그룹을 넣는다. 자동으로는 기업 정규화·기존 묶음·원문/이미지 exact 중복을 연결한다. near-duplicate 완전 탐지를 주장하지 않는다.
- 출처 `family`를 검수하고 holdout 계열을 명시한다. 학습/dev에서 그 계열과 연결된 그룹을 제외한다.
- evaluate/train 등 이용 상태는 각각 기록한다. 입력 검수·evaluate 권리가 미확인이면 추론하지 않는다. 승인된 데이터 수와 gold 수는 별도다.

## CPU 준비와 미리보기

저장소와 노트북을 함께 같은 revision으로 서버에 반영한 뒤 `services/ai`에서 실행한다. 노트북 두 개만 복사하면 공통 모듈이 없어 실행되지 않는다. 아래는 실행 예시이며 이번 변경에서 실제 자료에 실행하지 않았다.

```bash
python -m modeling.posting_extract build \
  --data ~/jobis-gpu/data \
  --out ~/jobis-gpu/data/training/posting_extract/v2 \
  --reviews ~/jobis-gpu/input-review.json \
  --heldout-family REPLACE_WITH_REVIEWED_FAMILY

python -m modeling.posting_extract label \
  --dataset ~/jobis-gpu/data/training/posting_extract/v2 \
  --config ~/jobis-gpu/teacher-config.json \
  --split pilot --output ~/jobis-gpu/labels/v2-pilot-32b.jsonl
```

두 번째 명령은 **dry run**이다. `--execute-inference`가 없으면 모델을 적재하지 않는다. 노트북도 `EXECUTE_INFERENCE=False`가 기본이다. 경로는 실제 저장소/자료 위치로 바꾼다. 환경 변수보다 명시 경로를 사용한다.

결과는 inventory, manifest_{eval,dev,pilot,train}, tiles, build_info다. dev 75 안의 pilot 30, eval 200 중 holdout 50, train 최대 4,000 후보를 목표로 한다. **이전 2,860건은 이번 분할의 보장 수량이 아니다.** 실제 수·출처 비율·IT 목표 미달·그룹 미검수·차단 이유를 보고한다. holdout 미지정·부족 세트는 완료로 표시하지 않는다. 고용24 40%, 기타 단일 계열 50% 상한은 최종 실제 train 분모로 계산하며 필요하면 후보를 줄인다.

## 이후 모델 실행을 지시받았을 때

1. 사람 pilot 30개와 독립 시험 gold를 준비한다. 시험은 모델 출력을 보지 않고 두 사람이 작성·합의한다. 모델을 먼저 보고 수정한 자료는 독립 gold로 표시하지 않는다.
2. 실제 캐시 snapshot 절대 경로와 40자 revision, vLLM/torch/transformers 설치 버전을 설정 파일에 기록한다. 먼저 8B 기준선을, 이어 같은 입력의 32B를 비교한다. 설정/출력 파일은 모델별로 분리한다.
3. 위 label 명령에 `--execute-inference`를 명시한 경우에만 로컬 GPU를 사용한다. 단일 visible Device0, 입력 검수, evaluate 권리, 이미지 해시, revision·엔진 버전 검사가 먼저다. 외부 다운로드/API는 지원하지 않는다.
4. 장시간 작업은 같은 명령을 `nohup ... > run.log 2>&1 &`로 실행하고 종료 코드·완료 수·실패 수를 확인한다. GPU 장시간 점유는 팀 일정과 맞춘다.
5. 원문/manifest/프롬프트/스키마/코드/모델/엔진 설정이 같은 **성공 요청만** 이어서 건너뛴다. 실패는 재시도하고 과거 결과·원시 오류는 보존한다. 마지막 로그가 끊겼으면 명시적으로 `--repair-tail`을 사용한다. 중간 손상은 자동 복구하지 않는다. `.lock`은 동시 쓰기를 막으며 비정상 종료 후에는 해당 프로세스 종료를 확인하고 별도 정리한다.
6. `finish_reason=length`, 잘못된 JSON/근거/범위는 실패다. 검증 성공도 `candidate_validated`, `human_review=pending`, `training_eligible=false`다. 이미지 근거 좌표 확인은 글자 의미의 검증이 아니므로 사람이 검수한다.
7. **eval 실행은 이 교사 도구에서 차단된다.** gold·분할·후보 설정을 동결한 뒤 별도 평가 실행기를 구현해 예측/채점한다. teacher로 eval 답안부터 만드는 예전 순서는 사용하지 않는다.
8. 필요성과 권리·정답·독립 시험을 확보한 뒤 별도 지시가 있을 때 LoRA를 검토한다. 학습·학습용 자동 export·서비스 게시 기능은 현재 없다.

## 현재 검증의 한계

CPU 회귀 시험은 분할 누수 반례, 실제 비율 상한, 이어하기, 끊긴 로그, 잘림, 근거·미상, immutable manifest를 검사한다. 실제 서버 환경 호환·VRAM·처리량·한국어 정확도·데이터 수량을 증명하지 않는다. 검수된 실제 corpus와 모델 결과는 아직 이번 변경에서 생성하지 않았다.
