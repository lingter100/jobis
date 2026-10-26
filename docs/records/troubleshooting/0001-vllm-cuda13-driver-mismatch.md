# TS-0001: vLLM 기본 설치가 CUDA 13용 torch를 받아 공용 GPU를 못 씀

- **상태:** 완료
- **날짜:** 2026-10-22
- **영역:** ai
- **관련:** `services/ai/notebooks/posting_extract/README.md`(환경 재구성), EXP-0001

## 증상

`uv pip install vllm` 후 GPU 확인에서 실패했다.

```
RuntimeError: The NVIDIA driver on your system is too old (found version 12080).
torch 2.13.0+cu130 cuda_ok False
```

torch를 바꾼 뒤에도 vLLM 실행 시 다른 패키지에서 같은 계열 오류가 이어졌다.

```
OSError: libcudart.so.13: cannot open shared object file  (torchaudio)
OSError: libnvrtc.so.13: cannot open shared object file   (torchcodec)
```

## 환경

SSAFY 공용 GPU 서버(JupyterLab), H200 NVL Device0, 드라이버 570.211.01(CUDA 12.8까지 지원), Python 3.12, vLLM 0.32.0, uv.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | vLLM 기본 배포판이 CUDA 13용 torch를 끌어옴 | `pip list`에서 `torch 2.13.0`, `nvidia-cuda-runtime 13.0.96` 확인 | 맞음 |
| 2 | vLLM이 CUDA 12.x용 배포판을 따로 제공 | GitHub 릴리스 자산 목록 조회 → `vllm-0.32.0+cu129` 존재 | 맞음 |
| 3 | cu129 wheel만 바꾸면 해결 | 설치 후에도 torch가 cu130 그대로 (이미 설치된 버전이 조건을 만족해 재설치 안 됨) | 틀림 |
| 4 | torch 계열(torch·torchvision·torchaudio·torchcodec) 전부 cu129로 맞춰야 함 | `--torch-backend cu129 --reinstall-package`로 하나씩 교체 후 vLLM 8B 시험 | 맞음 |
| 5 | GitHub에서 받는 단계가 멈춘 것은 네트워크 차단 | curl로 같은 파일 받기: 560MB를 약 15초(36MB/s) | 틀림 (uv 쪽 문제, 파일을 먼저 받아 설치로 우회) |

## 근본 원인

드라이버는 CUDA 12.8까지만 지원하는데 PyPI의 vLLM 0.32 기본 배포판은 CUDA 13용 torch에 맞춰 빌드됐다. CUDA 12.x끼리는 하위 호환이 되지만 13은 드라이버 580 이상이 필요하다. 공용 서버라 드라이버를 올릴 수 없다.

## 해결

CUDA 12.9용 vLLM wheel과 torch 계열을 맞춰 설치했다(`vllm 0.32.0+cu129`, `torch 2.13.0+cu129`, `torchvision 0.28.0+cu129`, `torchaudio 2.11.0+cu129`, `torchcodec 0.16.0+cu129`). Qwen3-VL-8B로 이미지 → JSON 출력 시험 통과.

## 재발 방지

노트북 폴더 README에 "CUDA 13용 패키지는 동작하지 않는다"와 설치 명령을 기록했다. 남은 문제: `cudnn` 프런트엔드 패키지 하나가 CUDA 13에 연결돼 있지만 현재 쓰이지 않는다.

## 배운 점

- 공용 서버에서는 "드라이버가 지원하는 최대 CUDA 버전"부터 확인하고 패키지 배포판을 고른다.
- 상위 패키지만 바꾸면 이미 설치된 하위 의존성은 그대로 남는다. 관련 패키지를 한꺼번에 재설치해야 한다.
