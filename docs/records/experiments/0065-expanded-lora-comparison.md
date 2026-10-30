# EXP-0065: 확대 자료의 제한 메모리 LoRA 전후 비교

- **상태:** 진행 중 (메모리 시험 통과·본 학습)
- **날짜:** 2026-10-30
- **영역:** ai
- **관련:** S15P31B103-214, ADR0077, EXP0061·0063·0064

## 1. 목적·질문

사용자가 검수한 추가 자료를 이용한 LoRA 학습과 기존 평가셋 전후 비교를 요청했다. 이번 확대 실험은 미실행 EXP0061의662행동 실험을 덮어쓰지 않고 별도로 기록한다.

## 2. 가설

입력·첨부와 공개 기본 조작 학습을 보충하면 기존 배치 변화 실패를 줄일 수 있다. 고정 합성 렌더러 밖의 실제 사이트 성능 개선을 가정하지 않는다.

## 3. 방법

- 기준: Fara1.5-4B 기존 완료 merged-lora-v1. EXP0061 동일일 기준선 고정8/8, 배치 변경dev1/4 세 번. 평가 화면·프롬프트·24단계·재시도0·temp0·max output1024 유지.
- 학습: EXP0063 binary-expanded-v2 train3147 + miniwob-expanded-v2 train3121 =6268행동을 전부1epoch 사용한다. 두 출처의 원래 dev는 별도로 보존하며 학습 중 loss는 기존 자체 양식dev111개로 측정한다. 공개dev55/test485와 자체test110은 학습에 넣지 않는다.
- 자료 순서 seed214, 기존 LoRA 완료 모델 위에 r16/alpha32/dropout0.05, 언어attention projection만 학습하고 비전인코더는 동결한다. 실제 화면 입력·정답행동토큰loss, batch1/accumulation8,784optimizer steps,lr1e-4/warmup5%/clip1/AdamW0.01. 단일epoch이므로 epoch 탐색 없음.
- 현재 EXP0064 수집 자료는 이번 학습에 중간 추가하지 않는다. 결과를 보고 유리한 표본만 선택하지 않는다.
- 사용자 요청에 따라 여유 메모리로 공유 실행한다. 명시적 공유 옵션/상한50GiB, 시작 직전 여유58GiB 이상, Device0만 사용. 다른 프로세스는 읽기 확인만 하며 자체 PID 메모리를2초 간격으로 계측한다. 이는 외부 정기 모니터가 아니다.
- 완료 후 CPU에서 별도 모델 결합, 배치 변경dev4흐름×3회와 원래8흐름 회귀를 별도 비교한다. 완주·필드/첨부누락·원본파일·새context·HTTP지연·메모리를 기록한다. 공유 GPU 지연은 단독 환경 속도 개선으로 해석하지 않는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Device0 H200NVL, PyTorch상한50GiB |
| 소프트웨어 | 기존 전용 vLLM Python, 설치/환경 변경 없음 |
| 모델·체크포인트 | 기존 Fara1.5-4B merged-lora-v1 |
| 데이터 버전·해시 | EXP0063 두 최종 묶음 고정, 결합 해시는 결과에 기록 |
| 시드 | 214 |

## 5. 실행 절차

```bash
CUDA_VISIBLE_DEVICES=0 python visual_action_train.py --data /private/input/data --model /private/merged-lora-v1 --out /private/probe50-v1 --epochs 1 --allow-shared-gpu --max-memory-gib 50 --memory-probe-only
CUDA_VISIBLE_DEVICES=0 python visual_action_train.py --data /private/input/data --model /private/merged-lora-v1 --out /private/lora-expanded-v1 --epochs 1 --allow-shared-gpu --max-memory-gib 50
```

현재 화면 크기가 같은 학습 자료에서 대화 길이가 긴8개를 고르는 실제 메모리 시험을 추가했다. 첫 시험은 가중치를 저장하지 않고 종료하며 본 학습은 원래 완료 모델을 다시 읽어 시작한다. GPU 입력 ZIP110873543bytes/SHA `5eb02eb5ebe86e3ba554c01cbc856357a488c8de7d70ec2d9a3d8c8a5aeffb53`, 결합 데이터 report SHA `0eff940642589804c6078e5eeaa29a7bc0f407ba1109f8f5eaed313f7a922040`. GPU에서ZIP무결성·개수·test원문부재를 다시 확인했다.

학습은 노트북 셀과 분리된 전용 supervisor가 실행한다. PC 후속 실행기는 현재 로그인된 브라우저를 중계로 사용해 완료 확인→CPU 어댑터 결합→Device0 추론서버 한 개→기존4개 평가실행→전후 보고서를 잇도록 준비했다. 인증 쿠키를 로컬 실행기로 전송하려던 요청은 자동 승인 검토가 거절했고 전송하지 않았다. 최종 경로는 인증 쿠키를 취급하지 않는 loopback 작업 큐다. PC/VPN/해당 브라우저 연결이 필요하며 끊기면 GPU 학습 자체는 계속되지만 후속 평가는 재개가 필요할 수 있다.

추론 서버에서 측정한 HTTP지연과 PC중계왕복시간을 따로 보존하도록 보완했다. 기존 평가 결과·프롬프트·양식은 수정하지 않았다.

## 6. 결과

| 조건 | 실제 할당 / 예약 최대 | 프로세스 사용·상태 |
| --- | --- | --- |
| 이전 완료 학습 기록 | 20.765 / 62.369GiB | 과거 캐시 포함 예약, 이번 사용량 아님 |
| 상한50GiB 사전8입력 시험 | 20.875 / 24.107GiB | 25446MiB(24.85GiB), 통과 |
| 본 학습 초기28step 관찰 | 20.777 / 47.754GiB | 실행 중, 최종 피크 아님 |

사전시험 계산34.485초/프로세스전체42.421초, 계측18회, 종료코드0. 본 학습은784step 중 초기28step이699.771초였으며 당시 train loss0.28648이다. 학습 loss 감소를 정확도 개선으로 해석하지 않는다. 초반 속도에 근거한 전체5~6시간 추정은 공유 GPU 부하에 따라 변할 수 있다.

관련33개 CPU시험/Ruff 통과. 미실행: 학습 완료, 새 어댑터 결합, 학습후 완주율·필드/첨부누락·지연 전후 비교. 완료 전 결과를 채우지 않는다.

원본 결과 위치: PC `test-runs/214-expanded-lora-20261030/`의 preparation.json/followthrough-status.json, GPU `question-eval-214/expanded-lora-20261030-v1/`의 probe·train로그/메모리계측/종료보고서. 완료 후 comparison.json/gpu-reports.json에 비교 원본을 저장하도록 연결했다.

## 7. 해석

50GiB 상한에서 실제 학습 연산을 시작할 수 있음을 확인했다. 전 입력·전체epoch 완주와 정확도 개선은 아직 확인되지 않았다.

## 8. 한계·위협 요인

기존 평가로 데이터 설계를 반복했으므로 dev 성능은 최종 독립 성능 추정이 아니다. 공유 GPU 처리속도·같은HTML렌더러·작은 평가사례의 한계가 있으며 실제 사이트 정확도와 구분한다. 상한은 PyTorch캐시와 전체 프로세스 계측으로 구분하고 다른 작업 메모리 변동을 통제했다고 주장하지 않는다.

## 9. 결론과 다음 행동

본 학습을 진행 중이다. 완료 또는 실패를 보존하고 위 후속 검증을 실행한다. 최종 성능·VRAM은 종료 보고서와 원본 결과로 갱신한다. 214 기능 완료 전 merge·배포하지 않는다.
