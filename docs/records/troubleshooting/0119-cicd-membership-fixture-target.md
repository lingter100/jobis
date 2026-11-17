# TS-0119: CI 멤버십 AI 합성 응답 목표 분량 불일치

- **상태:** 완료
- **날짜:** 2026-11-16
- **영역:** api
- **관련:** S15P31B103-416, EXP-0190

## 증상
전체 API949개 검사 중 MembershipIntegrationTest4건과 MembershipRefundIntegrationTest2건이 `Status expected:<200> but was:<502>`로 실패했다. 서비스 오류 코드는 COVER_LETTER_AI_INVALID_OUTPUT이었다. 새 컨텍스트 공유 변경 뒤 발견했지만 변경으로 발생했다고 단정하지 않았다.

## 확인 과정
1. 공유 컨텍스트가 DB 상태를 섞었을 가능성을 검토했다. 변경 대상4클래스38건은 통과했고 멤버십 시험은 별도 DB·Mock bean·설정을 사용한다.
2. 원본 origin/develop8cb038be를 Git archive로 분리해 멤버십2클래스만 같은2CPU/4GiB Java21 컨테이너에서 재현했다.22건 중 동일6건 실패·Errors0이었다. 새 컨텍스트 코드가 없는 기준에서도 재현됐다.
3. 실제 외부 AI 장애 가능성은 gateway가 Mockito 합성 응답인 점으로 제외했다. 상용 AI 요청을 하지 않았다.
4. 서비스는 maxLength700의 targetLength를95%=665로 검사하지만 합성 응답은 이전97%=679를 metadata에 넣었다. 답변 글자 수679 자체는 허용 범위였고 metadata 불일치로502였다.

## 해결
두 멤버십 시험의 합성 응답 targetLength metadata만665로 갱신했다. 의도적인 characterCount 불일치 시험도 해당 metadata를 맞춰 원래 검증 목적을 유지했다. 답변 문자열679자와 서비스 검증·AI 호출·요금/환불 동작은 변경하지 않았다. `test(api): 멤버십 AI 합성 분량 메타데이터 정정` 커밋으로 분리한다.

최종 전체 `mvn clean verify`:949 passed,Failures0,Errors0,Skipped0,로컬벽시계236.3847329초/Maven03:46min. 전체 단축률 비교로 사용하지 않는다. 전후 목적·조건·로그 위치는 EXP0190에 있다.

## 재발 방지
AI 응답 계약을 바꾸면 사용량·환불처럼 gateway를 합성하는 소비 시험도 함께 점검한다. 서비스 검증을 완화하거나 실패한 시험을 제외해 통과시키지 않는다. 같은 실패가 기준에서도 발생하는지 분리 재현해 변경의 회귀와 기존 실패를 구분한다.

번호는 미병합117·118 기록과 겹치지 않도록 로컬 작업 폴더의 최대 번호118을 확인하고0119로 배정했다. MR/commit은 작업 완료 후 Jira416에서 추적한다.
