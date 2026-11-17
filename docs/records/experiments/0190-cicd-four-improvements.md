# EXP-0190: CI CD 네 가지 개선의 격리 검증

- **상태:** 완료
- **날짜:** 2026-11-16
- **영역:** infra
- **관련:** S15P31B103-416, EXP-0189, ADR-0178

## 1. 목적·질문
웹 SHA 캐시, 문서 배포·EXE 조건부 생성, API 컨텍스트 공유, 후속 검증 job 분리를 구현하고 동작·비용을 검증한다. 사용자 지시는 MR 생성까지이며 병합·배포·서버 설정 적용을 하지 않는다.

## 2. 가설
실행 전 작성. H1은 EXP0189의 동일 웹 소스 SHA 변경89% 단축을 재사용한다. H2는 앱 입력 Git 트리와 OAuth 설정이 같고 공개 EXE의 실제 해시가 맞을 때 EXE 생성을 생략할 수 있다. H3은 이력·경험·관심·자소서 통합 시험4클래스의 동일 컨텍스트와 시험 전 SQL 정리로 시작 횟수가4에서1로 줄고 실행 시간이 감소한다. H4는 별도 후속 job과 비동기 예약으로 배포 job이 시험/EXE가 끝날 때까지 대기하지 않으며 최신 커밋이 오면 후속 작업을 멈춰 단일 executor를 양보할 수 있다.

## 3. 방법
API4클래스(ExperienceIntegrationTest,CareerInterestIntegrationTest,ApplicationProfileIntegrationTest,CoverLetterIntegrationTest)를 같은 Docker Java21/Maven3.9,2CPU·4GiB 제한과 frozen pom으로 실행한다. 의존성 준비 실행 후 기준 clean test1회, 변경 후 같은 clean test1회를 비교한다. 시험 수·실패·컨텍스트 시작 수·Maven Total time·벽시계를 기록하고 변경 후 전체 API suite를 실행한다. 앱 재사용은 실제 Git 임시 저장소와 합성 EXE/manifest의 해시·누락·설정 변경 회귀를 실행한다. Jenkins 문법과 classpath 모의로 비동기 예약·실패·취소·오래된 커밋·상태 기록을 확인한다. 실서버 시간으로 일반화하지 않는다.

## 4. 환경
기준 소스 origin/develop8cb038be(API) 및413검증 브랜치2ccbd043(웹/문서 개선). Windows Docker Desktop29.7.2, Linux22CPU·메모리33393111040bytes. API 컨테이너에는2CPU·4GiB와 ActiveProcessorCount2를 동일하게 적용한다. 합성 시험 자료만 사용하며 GPU·외부 AI 호출 없음.

## 5. 실행 절차
원본 로그는 로컬 임시 폴더jobis-exp0190-*.log, 요약은 본 기록과 작업 일지logs에 둔다. Maven 이미지는 services/api/Dockerfile과 같은 digest로 고정한다. 소스는 읽기 전용 bind mount, target와 .m2는 작업 전용 volume을 쓴다. 웹 측정은 EXP0189를 중복 실행하지 않는다.

기준/변경38개에 쓴 실제 명령(반복 실행 전 .m2 의존성 준비):

```bash
api_source="$(pwd)/services/api"
docker run --rm --cpus=2 --memory=4g \
  --env JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2 \
  --mount "type=bind,src=$api_source,dst=/source,readonly" \
  --mount type=volume,src=jobis-exp0190-m2,dst=/root/.m2 --workdir /work \
  maven:3.9-eclipse-temurin-21@sha256:99e61abcff91a9b1333463bd8451fb18495d6eba9250ac66a338b518f8278320 \
  bash -c 'cp /source/pom.xml . && cp -a /source/src ./src && mvn -B -ntp -Dtest=ExperienceIntegrationTest,CareerInterestIntegrationTest,ApplicationProfileIntegrationTest,CoverLetterIntegrationTest clean test'
# 전체 검사는 같은 조건에서 -Dtest를 빼고 clean verify로 실행했다.
```

## 6. 결과
| 조건 | 벽시계 | Maven Total time | 시험/컨텍스트 시작 |
| --- | --- | --- | --- |
| API4클래스 기준 | 31.3366658초 | 22.544초 | 38통과/4회 |
| API4클래스 공유 | 27.2789969초 | 18.259초 | 38통과/1회 |

Maven 시간19.01%,벽시계12.95% 감소다. Docker 시작·소스 복사·Maven 컴파일을 포함하는 벽시계와 Maven 내부 시간을 구분한다. 의존성 준비(warm)는35.3728346초/Maven26.653초로 비교에서 제외한다.

- 최종 전체 API clean verify:949개,실패0·오류0·skip0,벽시계236.3847329초/Maven03:46min. jar repackage도 통과했다.
- Linux 인프라33개와 앱19개, Bash 문법 및 기존 모의 배포/백업/이미지 복원 검사 통과. 앱7개 회귀는 실제 Git 변경·설정 회전·공개 파일 변조·metadata 불일치·캐시 재표시 거부를 포함한다.
- 실제 Jenkins에서 main/verify 선언형 문법2개 통과. 동일 classpath Groovy로 비동기·무매개변수 예약, 완료 기준·문서 생략·강제 실행·실패/인계·EXE재사용 분기를 통과했다. 등록 스크립트는 parse만 검증하고 실행하지 않았다. API 상태 보고는 mock HTTP로만 검사했다.
- 웹 동일 소스 SHA 변경은 EXP0189의21.9928404→2.4539096초(88.84%)를 재사용했다. 웹 Dockerfile/소스는 그 검증 결과와 같다.

### 실패·수정한 시도
첫 읽기 전용 bind 아래에 target volume mountpoint가 없어 runc 시작이 실패했다. target를 만든 뒤에도 Maven clean이 읽기 전용 상위 경로의 target를 지우지 못했다. 이후 소스를 /source에 읽기 전용으로 두고 컨테이너 /work에 pom/src만 복사해 기준과 변경 모두 같은 조건으로 다시 실행했다. .m2는 작업 전용 volume으로 고정했다. 원래 계획의 target volume 방식은 사용하지 않았다.

최초 전체949개는 멤버십 합성 응답의 이전 목표 분량 metadata 때문에6건 실패했다. 원본 develop의2클래스22개에서도 동일6건을 재현한 뒤 fixture만 정정했다(TS0119). 전후38개 측정 대상은 이 fixture를 사용하지 않는다. 초기 Python 편집 호출의 Windows 기본 CP949 오류와 PowerShell glob 구문 오류는 파일을 바꾸기 전에 중단됐으며 UTF8 명시·개별 경로로 수정했다.

## 7. 해석
H1은 기존 로컬 웹 조건에서 지지한다. H2는 입력이 같은 backend 변경에서 prepare/publish를 호출하지 않는 분기를 검증했고 실제 공개 EXE 해시까지 대조한다. 실제 압축의 전후 시간은 이번에 재측정하지 않았다. H3는4클래스의 컨텍스트4→1 및 시간 감소로 지지하지만 전체949개의 개선율로 확대하지 않는다. H4는 실제 Jenkins DSL 검증과 모의 분기/원자적 pending·verified 기록으로 확인했으며 실서버 job 등록·queue 통합 실행은 하지 않았다.
## 8. 한계·위협 요인
로컬 조건별1회. 실제 Jenkins queue·운영 DB·앱 공개 게시·전체 서버 CI/CD 시간은 MR만 생성하는 범위에서 실행하지 않는다. 새 Jenkins job 등록은 별도 관리자가 병합 전에 수행해야 한다.
## 9. 결론과 다음 행동
네 가지 코드 개선과 MR 공유를 채택한다(ADR0178). API의 기존 실패는 fixture 정정으로 해결하고 전체 회귀를 통과했다. 실제 서버 적용·병합은 사용자 금지 범위이며 운영자가 후속 job을 등록한 뒤 별도 승인으로 반영할 때 전체 시간을 다시 측정해야 한다.
