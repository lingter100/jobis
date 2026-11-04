# EXP-0124: 분리 환경의 선형 주의 학습 커널 비교

- **상태:** 사전 환경·방법 고정, 성능 비교 전
- **날짜:** 2026-11-04
- **영역:** ai
- **관련:** S15P31B103-214, ADR-0120, EXP-0123

## 1. 목적·질문

진행 중인 Qwen3.5 4B 학습은 선택적 연산 패키지가 없어 기본 PyTorch 구현을 쓴다는 경고를 남겼다. 같은 계산을 더 빠르게 수행하는 FLA 구현이 다음 학습 시간을 줄일지 확인한다. 현재 학습과 팀원 환경은 그대로 둔다.

## 2. 가설

FLA는 같은 선형 주의 연산의 GPU 전용 구현이다. 출력·역전파가 같은 수준을 유지하면서 시간이 줄어들 수 있다. 전체 모델의 속도 향상은 따로 측정해야 한다.

## 3. 방법

- 비교 대상: Transformers 기본 함수와 FLA chunk 함수.
- 변수: 연산 구현만 변경. 현재 1,997행 학습은 중단·재시작하지 않는다.
- 고정 조건: 난수214, bf16, batch1·head4·차원64, 길이512/1,024/2,048.
- 지표: 출력·기울기 상대 L2 오차 5% 이하, 유한한 출력·기울기, 준비 후 forward+backward 중앙값. 첫 컴파일은 별도 기록한다.
- 표본: 길이3개, 준비2회 뒤10회. 공유 GPU 환경의 참고치다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 배정 H200 NVL Device0, 시험 torch1.5GiB·기존 우리 학습 합산30GiB 이내 |
| 소프트웨어 | Python3.12.15, torch2.13.0+cu129, transformers5.19.0, triton3.7.1 |
| 모델·체크포인트 | 전체 모델 가중치 없이 작은 커널 입력만 사용 |
| 데이터 버전·해시 | 합성 난수 tensor, 실제 사용자 자료 없음 |
| 시드 | 214 |

## 5. 실행 절차

새 Python 환경에서 기존 torch/transformers를 읽기 참조하고 공식 PyPI의 `fla-core==0.6.0`, `flash-linear-attention==0.6.0` 두 wheel만 해시 확인 후 `--no-deps`로 설치한다. 공유 폴더에 bytecode를 쓰지 않고 캐시도 분리한다. CPU import에서 torch는 기존 환경, fla는 새 환경임을 확인했다.

causal-conv1d는 설치하지 않는다. 현재 CUDA 컴파일러12.8과 torch CUDA12.9 차이를 불필요하게 건드리지 않기 위해서다. 함수별 fallback이므로 FLA만 별도 비교할 수 있다. 시험 합산 메모리 상한을 넘으면 시험만 중단한다.

비공개 `fast-kernels-20261104`에 설치 코드·wheel·해시·import·비교 결과를 보존한다.

- [Qwen3.5 공식 문서](https://huggingface.co/docs/transformers/model_doc/qwen3_5)
- [Transformers 5.19 함수별 fallback](https://github.com/huggingface/transformers/blob/v5.19.0/src/transformers/integrations/hub_kernels.py)
- [FLA 0.6 chunk 연산과 backward](https://github.com/fla-org/flash-linear-attention/blob/v0.6.0/fla/ops/gated_delta_rule/chunk.py)
- [fla-core 공식 배포](https://pypi.org/pypi/fla-core/0.6.0/json), [flash-linear-attention 공식 배포](https://pypi.org/pypi/flash-linear-attention/0.6.0/json)

wheel SHA256는 각각 `b0708b70e0b119cd58a0a5146ea56cb175cef6ed969d8ac60267e3e077ce3ebd`, `6dec9735f8454523c13553622e98aff30152dde6586b4ac7d88010fbb7a06b5f`이며 MIT 라이선스다.

## 6. 결과

별도 환경 설치·CPU import 완료. GPU 비교는 실행 전이다.

## 7. 해석

커널 단위의 속도를 전체 학습 속도로 바꾸어 주장하지 않는다.

## 8. 한계·위협 요인

현재 학습·팀원 작업이 함께 GPU를 쓰므로 시간 변동이 있다. 작은 커널 시험은 전체4B LoRA와 제품 정확도를 대신하지 않는다. 전체 모델의 유한한 loss·gradient 확인이 추가로 필요하다.

## 9. 결론과 다음 행동

현 학습을 유지한다. 커널 결과를 확인한 뒤 다음 학습에서 별도 환경을 쓸지 판단한다. 설치만으로 속도 개선을 확정하지 않는다.
