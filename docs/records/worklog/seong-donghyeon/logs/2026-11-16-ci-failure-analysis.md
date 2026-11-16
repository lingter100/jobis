# 2026-11-16 자동 배포 실패 읽기 진단 요약

- 관련: S15P31B103-397, TS-0114. 원격 주소·계정·인증정보·개인 자료 원문 제외.
- 근거: Jenkins API/consoleText, SSH의 df, docker system df, docker ps, du, 배포 코드, 공개 release/health. 삭제·빌드·배포 미실행.

| 실행 | 시작 시각(KST) | 결과와 오류 |
| --- | --- | --- |
| develop #277 | 2026-11-15 22:59:59 | SUCCESS |
| develop #278 | 2026-11-15 23:46:20 | FAILURE, 7-Zip errno=28 : No space left on device |
| develop #279 | 2026-11-16 00:13:40 | FAILURE, 같은 압축 오류 |
| develop #280 | 2026-11-16 00:42:30 | FAILURE, Chromium 복사 ENOSPC, 서비스 시험 취소 및 Jenkins IOException |
| develop #281 | 2026-11-16 05:56:36 | FAILURE, 7-Zip errno=28, 웹 배포 후 앱 생성 실패 |

```text
/dev/root 309G 307G 2.6G 100% /
inode: total 41811968, used 2426016, free 39385952, use 6%
Docker images: 965 total, 8 active, 186.2GB, reclaimable 93.2GB (50%)
Docker build cache: 321 total, 36.93GB, reclaimable 22.07GB
/var/lib/containerd: 202G (content 63G, overlayfs 140G)
/var/lib/jobis-desktop-preview/builds: 41G, 160 directories
/var/lib/jobis-desktop-preview/cache: 185M
/var/lib/jobis-desktop-preview: 43G (includes one 1.8G work directory)
/var/www/jobis-downloads: 42G, public releases 162 directories
/var/lib/jobis-builder: 1.1G
/var/lib/jenkins: 496M
/var/lib/docker: 4.0G
```

Docker repository별 태그 수는 api/ai 각 270, api/ai/web-retained 각 259, web 272, runner 214, runner-retained 206이다. 태그 수와 고유 이미지 수는 다르고 공유 레이어 때문에 보고 용량을 단순 합산하지 않는다. 회수 가능 표시는 삭제 허용 대상이라는 뜻이 아니다.

- #281 배포 성공: 2026-11-16 06:00:30 KST, 6fa0c54328ca454cccf370e9ed55a0340f701099.
- #281 7-Zip 오류: 06:08:13 KST, 입력 922723525 bytes, 대상 preview.394.
- #281 API 시험: Tests run: 949, Failures: 0, Errors: 0, Skipped: 0.
- 현재 개발 release: 6fa0c54328ca454cccf370e9ed55a0340f701099. /health/web, /health/api, /health/ai 모두 HTTP 200.
- 현재 공개 앱: 0.1.0-preview.390, revision prefix 27280dd8, bytes 311082087.
- 개발·운영 및 개발 DB 컨테이너 8개 healthy.
- 운영 master #12(2026-11-13 17:26:50 KST)는 개발 배포와 운영 소스 Git tree 불일치로 DB 교체 전 중단. 개발 디스크 장애와 별개다.
- 최초 SSH 스크립트의 마지막 줄 CRLF 때문에 종료 코드 1이 발생했다. 측정 출력은 수신했고 후속 조회는 CR 제거 입력으로 정상 완료했다. 서비스 오류로 집계하지 않는다.
