# TS-0078: 자동입력 통합 배포 회귀 보완

- **상태:** 코드 수정·관련 검증 완료, 재배포 확인 중
- **날짜:** 2026-11-06
- **영역:** web
- **관련:** S15P31B103-214, MR !165, Jenkins develop #131, EXP-0132, ADR-0142·0143

## 증상

기능 통합 후 Jenkins #131이 `react-hooks/set-state-in-effect`의 `Calling setState synchronously within an effect can trigger cascading renders`로 멈췄다. 대상은 `InputJobPanel`, `InterruptedInputHistory`, `InterruptedInputNotice`였다. Docker 웹 검사 단계에서 중단되어 개발 DB와 실행 서비스는 교체되지 않았다.

병행한 CPU 전체 검사에서는 반복 이력의 체크 확인이 `CHECK_TARGET_AMBIGUOUS`로 실패했고, 자료 평가 시험은 예상 정답2건 중1건만 집계했다. Windows에서 UTF-8 시험 파일을 cp949로 읽은8건도 따로 있었다.

## 환경

develop6382d594를 보존한 통합 MR !165(ec5c5208), Windows 로컬과 Linux Jenkins. GPU 추론·학습·실사이트 입력은 이 회귀 검사에 포함하지 않았다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 타입 검사 통과면 웹 배포 검사도 통과한다 | Jenkins의 전체 lint 결과 | 틀림. React 상태 관리 규칙은 별도 검사였다. |
| 2 | 같은 라벨의 체크박스는 실제로 모호한 지원서다 | 같은 경력2행의 관찰·재조회 범위 비교 | 틀림. 관찰은 행을 나눴지만 재조회가 frame 전체를 합쳤다. |
| 3 | 자료 모델의 판단이 틀렸다 | 모델을 대체한 시험 함수 인자 비교 | 틀림. 실제 모델 호출0이며 요청 수 집계 인자 추가를 시험이 놓쳤다. |
| 4 | Windows 실패10건이 모두 제품 오류다 | UTF-8 조건으로 해당 파일 재검사 | 틀림.8건은 인코딩, 나머지2건은 위 실제 회귀였다. |

## 근본 원인

화면 상태의 소유자 경계가 effect의 뒤늦은 초기화에 의존했다. 체크 입력 뒤의 재확인도 현재 행의 실제 DOM 범위를 보존하지 않았다. 시험의 모의 함수는 바뀐 호출 계약을 따라가지 못했다.

## 해결

- `6c2c2954`: 계정·공고·직무·previewHash·jobId를 기준으로 컴포넌트를 분리하고 이전 비동기 응답을 차단했다. lint 규칙을 끄거나 임의 지연을 추가하지 않았다.
- `7679cf0c`: 체크 직전의 실제 그룹·영역·form·root를 보존하고 같은 행에서만 읽기 확인한다. input 교체는 읽을 수 있지만 그룹 교체·재정렬·중복은 거절한다. 다시 클릭하지 않는다.
- `f17c9dd3`: 모의 자료 선택 함수에 현재 집계 인자를 전달하고 실제 선택 시점의 요청 수를 증가시켰다.

## 재발 방지

전체 웹 lint 오류0·타입 검사, 계정/미리보기/작업 교체 Chromium5건, 반복 행·재렌더 관련 고유61건, 자료 평가5건을 확인했다. 별도로 중앙 API의 Docker 동등 `clean verify` 전체643건(실패/오류/skip0)이 통과했다. Linux 전체 AI 검사는 Jenkins 재배포에서 확인한다. 실패 로그와 UTF-8 재검사도 private 실행 폴더에 보존한다.

## 배운 점

「기존 자료를 그대로 쓴다」는 화면 상태와 행의 범위를 끝까지 같은 것으로 확인해야 한다는 뜻이다. 타입 검사나 일부 기능 시험은 배포 성공·모든 양식 지원의 증거가 아니다. 이미 저장한 실사이트 자료를 다시 입력해 검사 오류를 덮지 않는다.

## Linux 이미지 의존성 후속 점검

배포 이미지에는 로컬 PC의 파일이 자동으로 따라가지 않는다. 읽기 감사에서 `.dockerignore`가 `COPY scripts`와 교사 보조파일을 제외하고, 관찰 동등성 시험이 이미지 밖 PC JS를 참조하며, 브라우저 시험3개가 Windows 실행 경로를 고정하는 문제를 확인했다. `e03b6353`은 필요한5파일만 허용하고, `182952b7`·`e3c09b3e`는 실제 PC JS 한 파일을 named context로 시험 단계에 전달한다. `c109f39d`는 실제 설치 Chromium·Playwright 내장 Node를 사용하되 기존 assertions를 유지한다. 수정4파일18건·8 subtests와 실제 개발 Docker의 named context 지원을 확인했다. 런타임에는 시험용 PC JS를 넣지 않으며 Linux 이미지 실행 결과는 Jenkins에서 별도 확인한다.

Jenkins #133의 실제 Linux AI 시험은2308 passed·9 skipped·20 subtests로 끝났고 개발 배포까지 성공했다. 첫 배포 실패와 후속 성공을 분리해서 기록한다.

## 배포 뒤 공고 조회 지연: 앱 가설과 실제 OOM

공개 앱의 계정·기기 연결은 성공했지만 공고 목록은 화면에서30초 뒤 지연으로 표시됐고, 같은 앱의 별도 읽기는10초 timeout이었다. 웹에서777ms로 응답한 시점이 있어 처음에는 Electron의 압축 응답 전달을 의심했다. 로컬 합성 응답1.37MB/20.39MB의 압축·비압축, 같은 주소 캐시, 실제 공개 API의 원래 전달·no-store·버퍼 방식 모두 정상이라 이 가설을 제외했다. 숨긴 창의 background throttling을 해제해도 headers 단계에서10초 timeout이었다. **실험용 헤더 보정은 제품에 남기지 않았다.** 참고한 공식 동작 계약은 [Electron net.fetch](https://www.electronjs.org/docs/latest/api/net)와 [protocol.handle](https://www.electronjs.org/docs/latest/api/protocol)이다. 문서만으로 원인을 단정하지 않고 실제 실행으로 구분했다.

이후 공개 API도502/timeout으로 바뀌었다. 컨테이너 감사를 통해 개발 AI의 restart count5와 Docker `oom → die(exitCode137) → start`를 확인했다. `State.OOMKilled=false`였던 것은 이미 다시 실행된 현재 상태였으므로 과거 OOM이 없다는 뜻이 아니었다. 순간 health 성공만 보고 배포를 끝냈다면 놓칠 문제였다.

개발 AI의 한도는2GiB였고 호스트 가용 메모리는 약8.74GiB였다. 개발 AI만 재시작 없이4GiB로 늘렸다. 같은 원래 앱 코드로10279공고/18,402,482 decoded bytes 전체가2121ms에 응답했다. 이후 cgroup 현재2,350,710,784bytes·peak2,444,267,520bytes로 실제 사용량이 이전 한도를 넘었고 restart count는5를 유지했다. 4GiB는 측정된 사용량에 여유를 둔 개발 상한이며, 캐시별 메모리를 프로파일링하거나 장기간 부하를 검증한 결과는 아니다. 계속 증가하면 원인을 추가 확인해야 한다.

`162787a5`는 `compose.dev.yml`에만 `mem_limit`/`memswap_limit`을4GiB로 기록해 다음 배포에도 유지한다. 실제 배포 환경을 사용한 Compose 해석 결과에서 AI의 이 두 값 외에는 동일함을 확인했다. 첫 비교는 Compose가 바이트 값을 문자열로 출력하는데 정수로 기대해 실패했고, 타입을 맞춘 뒤 통과했다. 운영 설정·GPU 메모리·DB·기존 파일은 변경하지 않았다. 사용자가 요청한 기존 서비스 연결을 위해 먼저 안정화했으며 팀원 추천/수집 알고리즘은 수정하지 않았다.
