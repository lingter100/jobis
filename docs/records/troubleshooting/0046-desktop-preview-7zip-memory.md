# TS-0046: 정적 이미지 증가 후 데스크톱 프리뷰 7za 강제 종료

- **상태:** 해결
- **날짜:** 2026-10-30
- **영역:** infra
- **관련:** S15P31B103-223, MR !145, EXP-0075, Jenkins develop #105~#110

## 증상

MR !144 병합 SHA `a036478`의 Jenkins develop #109에서 API 212건과 서비스 이미지 빌드는 통과했지만 `Build desktop preview` 단계가 아래 오류로 끝났다. 백업·개발 배포·프리뷰 게시는 실행되지 않았다.

```text
Error: /cache/builder/7zip@1.0.0/.../7za process failed ERR_ELECTRON_BUILDER_CANNOT_EXECUTE
Exit code: null
Command failed: .../7za a -bd -mx=9 ... jobis-web-preview-0.1.0-preview.242-x64.nsis.7z .
```

동일 오류는 develop #106의 `fd4657a`부터 #109까지 네 번 연속 발생했다. 마지막 성공은 #105의 `662e5d1`이었다.

## 환경

Jenkins Linux x86_64, 고정 `electronuserland/builder` 기반 이미지, Node 24.22.1, Electron 45.0.0, electron-builder 26.18.0. 프리뷰 builder는 호스트 UID/GID, CPU 2, 메모리 4GiB, PID 512로 실행하며 `XDG_CACHE_HOME`과 `ELECTRON_BUILDER_CACHE`를 쓰기 가능한 전용 볼륨에 둔다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | MR !144의 회원 탈퇴 코드나 API 테스트가 실패했다 | Jenkins #109 전체 로그에서 Maven 결과와 실패 stage 확인 | 틀림. API 212건은 모두 통과했고 데스크톱 압축에서만 실패 |
| 2 | 7za 캐시 다운로드 또는 실행 권한이 깨졌다 | #105~#109의 동일 캐시 경로와 오류 발생 시점 비교 | 가능성 낮음. Electron zip 압축 해제와 7za 프로세스 시작은 성공했고 약 96초 압축 후 exit code 없이 종료 |
| 3 | 정적 파일 증가로 최고 압축이 4GiB 제한에서 강제 종료됐다 | 최초 실패 커밋의 파일 증가량, 연속 실패, 7za 인자와 컨테이너 제한 비교 | 현재 증거와 일치. `fd4657a`에서 회사 이미지 3,912개·62,030,564바이트가 추가됐고 이후 네 번 모두 `-mx=9`에서 종료 |
| 4 | 공용 캐시를 삭제하면 해결된다 | 캐시를 변경하지 않고 압축 수준만 낮춘 뒤 동일 Jenkins에서 재실행 | 캐시 삭제 없이 #110 성공. 캐시가 원인이라는 가설은 기각 |

## 근본 원인

`electron-builder 26.18.0`은 NSIS 7z 아카이브에 일반 compression 설정과 무관하게 기본 `-mx=9`를 전달한다. 이미 압축된 회사 이미지가 대량 포함된 뒤 4GiB 제한의 7za 프로세스가 압축 도중 종료됐지만, wrapper는 신호 정보를 남기지 않아 포괄적인 `ERR_ELECTRON_BUILDER_CANNOT_EXECUTE`와 `exit code null`만 표시했다. 동일 환경의 수정 후 성공 전까지 OOM 직접 로그가 없다는 한계를 유지한다.

## 해결

공용 캐시와 Jenkins 전역 자원은 유지한다. `infra/desktop/prepare.sh`의 프리뷰 builder 컨테이너에만 `ELECTRON_BUILDER_COMPRESSION_LEVEL=5`를 전달해 실제 7za 인자를 `-mx=5 -mf=BCJ`로 제한한다. CPU 2·메모리 4GiB·PID 512와 보안 옵션은 바꾸지 않는다.

수정 커밋 `da2f58e`를 MR !145로 develop에 비-squash 병합했다. 병합 SHA `b49bcb2`의 Jenkins develop #110에서 회귀 검사, Windows portable 생성, DB·개인 파일 백업, 개발 서비스 배포, 프리뷰 게시를 모두 통과했다. 결과물은 `170,965,463`바이트, SHA-256 `8a9f4ea253cfa953b85e742ee5bfe992c396125c892039506d8e4201cd425d70`이며 전체 파이프라인은 479.564초 만에 `SUCCESS`로 종료됐다.

## 재발 방지

- `infra/desktop/test_prepare_script.py`가 압축 수준 5와 4GiB 제한을 함께 고정하고 공용 캐시 삭제 명령이 없음을 검사한다.
- 정적 자산이 크게 늘어나는 변경은 프리뷰 exe 빌드 시간·크기·메모리 제한을 함께 확인한다.
- Jenkins가 7za 종료 신호를 남기지 않는 한 `ERR_ELECTRON_BUILDER_CANNOT_EXECUTE`만 보고 캐시를 지우지 않고, 마지막 성공 이후 입력 크기와 종료 시점을 먼저 비교한다.

## 배운 점

도구 wrapper의 포괄 오류보다 프로세스가 어느 단계까지 실행됐는지와 최초 실패 커밋의 입력 변화가 원인 분리에 더 유용하다. 공용 캐시 삭제나 전역 메모리 증설보다 실패한 작업의 압축 수준을 먼저 제한하면 영향 범위를 작게 유지할 수 있다.
