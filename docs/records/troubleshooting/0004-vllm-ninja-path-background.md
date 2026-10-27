# TS-0004: 백그라운드로 띄운 vLLM이 컴파일 단계에서 ninja를 못 찾음

- **상태:** 완료
- **날짜:** 2026-10-23
- **영역:** ai
- **관련:** `services/ai/notebooks/posting_extract/README.md`, `pipeline_after_teacher.sh`

## 증상

노트북에서 `subprocess.Popen([venv/bin/python, run_teacher.py, ...])`으로 띄운 32B 실행이 모델 로딩(62.7GB) 직후 종료됐다.

```
FileNotFoundError: [Errno 2] No such file or directory: 'ninja'
RuntimeError: Engine core initialization failed.
```

전날 같은 환경의 시험 실행은 성공했다.

## 환경

vLLM 0.32.0, torch.compile·FlashInfer JIT 사용, `envs/vllm`은 uv 가상환경.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | ninja 미설치 | `envs/vllm/bin/ninja` 존재 확인 | 틀림 |
| 2 | 실행 방식 차이 | 전날은 `source envs/vllm/bin/activate` 후 실행, 오늘은 가상환경 python 경로만 지정 → PATH에 `envs/vllm/bin` 없음 | 맞음 |

## 근본 원인

가상환경 python을 직접 실행하면 import는 되지만 PATH는 바뀌지 않는다. vLLM의 컴파일 단계는 하위 프로세스로 `ninja`를 PATH에서 찾는다.

## 해결

백그라운드 실행 시 환경 변수에 `PATH=envs/vllm/bin:$PATH`, `VIRTUAL_ENV`를 넣었다. 무인 실행 스크립트는 `source envs/vllm/bin/activate`로 시작한다.

## 재발 방지

README "진행 순서"에 PATH 조건을 적었다.

## 배운 점

가상환경 python 경로만 지정하는 실행과 activate한 실행은 같지 않다. 실행 중에 외부 도구를 부르는 라이브러리(JIT 컴파일)는 PATH까지 맞춰야 한다.
