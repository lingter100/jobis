# EXP-0159: 저장 문항 재사용과 중복 PC 요청 검증

- **상태:** 완료 (합성 회귀 범위)
- **날짜:** 2026-11-06
- **영역:** api
- **관련:** S15P31B103-214, ADR-0144

## 1. 목적·질문

같은 문항 확인을 반복할 때 외부 브라우저를 다시 실행하는 횟수를 줄이되, 다른 회원·직무·인증 범위와 실패한 결과를 재사용하지 않는지 확인한다.

## 2. 가설

기존 DB 관찰과 요청 원장을 이용하면 같은 활성 요청은 하나로 합치고 최근 완료 문항은 추가 실행 없이 반환할 수 있다. 보관 중인 원문과 최신성·실행 승인을 분리하면 오래된 문항을 지우지 않고 갱신 필요를 알릴 수 있다.

## 3. 방법

- 비교 대상(기준선 포함): 0bad402f의 기존 PC 요청 교체 동작과 새 재사용 정책.
- 바꾼 변수: DB 관찰의 재사용 판정, 활성 요청 병합, 명시적 forceRefresh, 웹의 DB 우선 조회.
- 고정한 조건: 기존 테이블·LG 합성 문항·H2 MySQL 모드·기존 소유권/CSRF·공개 양식 5분 주기.
- 지표 정의: 같은 요청의 작업·관찰·revision 증가 수, 다른 범위 차단, 원문 보존, 만료 경계. 브라우저 속도나 모델 정확도를 주장하지 않는다.
- 표본 수: 기존 통합 회귀와 새 동시 요청/캐시/인증 범위/만료 반례. 결과에서 실제 검사 수를 기입한다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 개발 PC CPU |
| 소프트웨어 | Java 21.0.12, Maven/Spring 테스트, H2 MySQL 모드, Playwright Chromium |
| 모델·체크포인트 | 모델 호출 없음 |
| 데이터 버전·해시 | 코드 내 합성 LG 공고·문항·계정만 사용, 개인정보 없음 |
| 시드 | 무작위 생성 없음; 시간 경계는 고정 Instant |

## 5. 실행 절차

변경 전 실행은 로컬 JVM의 Mockito 시작 단계에서 응답하지 않아 시험 프로세스 신원을 확인하고 그 JVM만 종료했다. 이를 통과 결과로 세지 않았다. 아래 검사는 외부 프로세스를 실행할 수 있는 환경에서 완료했다.

```bash
cd services/api
mvn -Dtest=QuestionCachePolicyTest,PcQuestionIntegrationTest,LocalQuestionIntegrationTest,FormCheckIntegrationTest,FormWorkspaceIntegrationTest test
cd ../../apps/web
node --test tests/personal/question-cache-browser.test.mjs
npx tsc --noEmit --incremental false
npx eslint src/features/application-form/{FormWorkspace.tsx,pc-api.ts,workspace-api.ts}
```

## 6. 결과

| 조건 | 확인 결과 | 범위 |
| --- | --- | --- |
| 기준선 0bad402f | 같은 범위 요청도 기존 작업 취소 후 새 ID 생성 | 기존 코드·교체 회귀의 명시적 계약. 이번 변경 전 실행은 중단되어 실측 비교로 주장하지 않음 |
| 동시 재요청 2회 | 같은 활성 job ID, 전체 job1·request1 | 기존 실행을 취소하지 않음 |
| 완료 결과 재사용 | PC 없이 cached, job1·관찰1·revision/원문 그대로 | 공개 미리보기와 로그인 메타데이터 범위를 별도 판정 |
| 실패/만료/다른 범위 | 부분 결과·299/300초 경계·미래시각·회원·분야·원문·revision·대상 변경 차단 | 전체 문항 없음으로 승격하지 않음 |
| 갱신 | forceRefresh만 새 작업, 이전 관찰 유지 | 수정/입력/업로드 작업 없음 |
| API 회귀 | 49 통과, 실패/오류0 | Local8, PC21, Public11, Workspace6, Policy3 |
| 실제 Chromium의 웹 컴포넌트 | 1 시나리오 통과 | 화면 진입 시 기존 문항 표시/수집0, PC 없는 재사용, 로그인 범위 요청, 명시적 갱신 |
| 웹 정적 검사 | TypeScript·대상 ESLint 통과 | SSR/새 외부 서비스 도입 없음 |

원본 결과 위치: Git 밖 `test-runs/214-generic-integration-20261104/question-cache-{before,after}.log`, API surefire 보고서. UI 시험은 합성 API를 연결한 현재 컴포넌트이며 채용 사이트 실수집이 아니다.

수정 중 선택 필드 `forceRefresh`를 primitive boolean으로 추가하면 생략한 이전 클라이언트 요청이 400이 되는 것을 확인해 nullable Boolean+false 기본값으로 수정했다. 브라우저 시험의 합성 API 출처 누락도 수정했다. 오류를 검사 제외나 제품 보안 완화로 처리하지 않았다.

## 7. 해석

불필요한 작업 생성이 사라지고 저장된 문항을 PC 없이 볼 수 있다. 모델 추론을 생략한 실제 처리시간이나 공용 트래픽 절감률은 측정하지 않았으므로 수치로 주장하지 않는다.

## 8. 한계·위협 요인

LG 미리보기/명시적 분야 메타데이터 범위다. 모든 사이트와 개인 조건부 문항을 검증한 결과가 아니다. 5분은 원문 불변을 보장하지 않는다. 저장 문항은 조회 자료이며 입력 직전 현재 양식과 별도 대조한다. 이번 시험에 외부 지원서 입력·첨부·저장·제출은 없다.

## 9. 결론과 다음 행동

기존 관찰 저장·PC 세션 구조를 유지하고 DB 우선 조회/재사용을 적용한다. 개발 서비스 연결은 EXP-0132와 구분해 기록하며, 모든 사이트의 문항 수집 또는 자동지원 기능 전체가 완료됐다고 하지 않는다.
