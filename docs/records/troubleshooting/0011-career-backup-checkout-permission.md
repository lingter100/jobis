# TS-0011: Jenkins 체크아웃 권한으로 이력 백업 컨테이너 실행 실패

- **상태:** 해결 (실제 권한 재현·수정 검증; 재배포는 후속 MR/Jira)
- **날짜:** 2026-10-27
- **영역:** infra
- **관련:** S15P31B103-211, MR !97, Jenkins develop #62, EXP-0030, 수정 커밋 `366236c`

## 증상

첫 개발 배포의 SQL 백업 다음에 `RuntimeError: 첨부 암호문 백업 실패`가 발생했다. 같은 명령의 stderr를 별도 진단에서 확인한 결과는 아래와 같다.

```text
python3: can't open file '/tool/career_archive.py': [Errno 13] Permission denied
```

Jenkins #62는 FAILURE로 끝났고 새 앱 배포 전에 중단됐다. EXIT trap이 이전 API를 재시작했으며 이전 release `620e65f` 유지와 API healthy를 확인했다. 실패한 배포를 완료로 보고하지 않았다.

## 환경

개발 EC2의 Linux Jenkins 빌더, checkout umask 0027, Python 아카이브 helper, UID/GID 10001:10001의 기존 AI 런타임 이미지. checkout의 career_archive.py는 0640, 소유자는 jobis-builder였다. 백업 컨테이너는 네트워크 없이 비공개 볼륨을 읽고, host helper 파일을 읽기 전용 bind mount했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 이미지에 Python이 없거나 파일 볼륨 읽기에 실패했을 수 있음 | 실제 archive_command의 stdout을 버리고 exit/stderr만 확인 | Python 자체는 실행됐고 스크립트를 여는 단계에서 실패. 볼륨 읽기 이전 오류 |
| 2 | 호스트 스크립트 권한이 컨테이너 UID와 맞지 않음 | host stat과 UID10001 컨테이너의 동일 명령 비교 | 0640/jobis-builder 파일을 UID10001이 읽을 수 없어 Permission denied. 맞음 |
| 3 | 스크립트 bind 없이 신뢰된 소스를 argv로 주면 해결됨 | 실패 회귀 추가 후 Python -c 전달 및 실제 stdin 복원 실행 | 기존 코드에서 신규 회귀 1 실패·1 오류, 수정 후 통과. 실제 Linux 조건 검증은 아래 결과를 따름 |

## 근본 원인

파일 볼륨의 권한은 맞췄지만, 별도 bind mount한 실행 코드의 Unix 권한까지 컨테이너 UID가 읽을 수 있다고 가정했다. 로컬 Windows·단위 시험은 Jenkins checkout의 0640 권한을 재현하지 못했다.

## 해결

`career_storage.archive_command`가 호스트에서 신뢰된 저장소 소스를 읽어 `python3 -c`의 별도 argv로 전달한다. 호스트 스크립트 bind와 그 권한 의존성을 제거했고 사용자 입력·비밀을 소스에 합치지 않는다. stdin은 암호문 복원 스트림 전용으로 유지한다. 파일 볼륨·컨테이너 UID·네트워크 차단 권한을 완화하지 않았다.

## 재발 방지

아카이브 명령의 host bind 제거/원본 코드 전달과 실제 stdin tar 복원 회귀를 추가했다. Linux 배포 shell·DB 20건·파일 32건을 모두 통과했다. 실제 Linux 0640 스크립트와 UID10001 컨테이너로 합성 암호문 1개 snapshot→복원(아카이브 275바이트)을 확인했고 시험 볼륨 두 개를 제거했다. 원본 결과는 `.codex-build/jira211-validation/linux-permission-fix.log`, 실제 재배포 결과는 후속 MR/Jira에 남긴다.

## 배운 점

쓰기 대상뿐 아니라 컨테이너가 읽는 실행 코드·인증서·설정 파일에도 호스트 UID/GID와 checkout umask가 적용된다. 모의 성공과 실제 배포 성공을 분리하고 실패 복구 경로도 실제 상태로 확인해야 한다.
