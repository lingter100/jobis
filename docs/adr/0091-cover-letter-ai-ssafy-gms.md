# ADR-0091: 자소서 AI 호출을 SSAFY GMS로 전환

- **상태:** 대체됨 (ADR-0176)
- **날짜:** 2026-11-05
- **결정자:** 김영빈

## 배경

기존 자소서 초안·첨삭 구현은 OpenAI 직접 Responses API와 `OPENAI_API_KEY`를 전제로 했지만,
프로젝트에 제공된 키는 OpenAI 발급 키가 아니라 팀별 크레딧을 사용하는 SSAFY GMS 키다. GMS
안내는 OpenAI 호환 Chat Completions 경로, Bearer 인증과 `gpt-5.4-nano` 모델을 제시한다. 기존
구현에 GMS 키를 넣으면 키가 GMS가 아닌 OpenAI 직접 주소로 전송되고 호출도 실패한다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| OpenAI 직접 Responses API 유지 | 기존 코드와 구조화 출력 계약 유지 | 제공된 GMS 키로 인증할 수 없고 별도 상용 API 비용이 필요 |
| GMS의 OpenAI 호환 Chat Completions API 사용 | 제공된 팀 키·크레딧 사용, 기존 httpx와 JSON 스키마 검증 재사용 | API 형식 전환과 GMS 가용성·보존 정책 확인 필요 |
| 사용자별 AI 키·구독 연결 | 서버 크레딧을 쓰지 않음 | 키 관리와 과금·권한 경계가 복잡하며 프로젝트 방침에 어긋남 |

## 결정

자소서 초안 생성과 첨삭은 SSAFY GMS의 OpenAI 호환 Chat Completions API를 사용한다. 기본 주소는
`https://gms.ssafy.io/gmsapi/api.openai.com/v1`, 기본 모델은 `gpt-5.4-nano`다. AI 서비스만
`GMS_API_KEY`를 읽고 `Authorization: Bearer`로 전송한다. 주소와 모델은 각각 `GMS_BASE_URL`,
`GMS_COVER_LETTER_MODEL`로 환경별 고정·교체할 수 있다.

요청은 `developer` 지시와 JSON 직렬화한 `user` 입력, `response_format.json_schema`를 사용한다.
응답의 `choices[0].message.content`를 기존 Pydantic·길이·근거 ID 검증에 통과시킨 뒤에만 반환한다.
자동 재시도나 다른 모델 자동 전환은 추가하지 않는다.

## 결과

- OpenAI 직접 키·주소 환경 변수는 자소서 경로에서 제거해 GMS 키의 잘못된 목적지 전송을 막는다.
- 브라우저와 중앙 API에는 팀 키를 제공하지 않고 기존 내부 토큰 경계를 유지한다.
- 질문, 기업·직무 참고 문구와 선택 경험은 GMS를 거쳐 모델 제공자에게 전달될 수 있으므로 기존
  최소 전송·본문 비로그 정책을 유지한다.
- 합성 계약 검증은 [EXP-0158](../records/experiments/0158-cover-letter-ai-gms-migration.md)에 기록한다.
- 실제 키를 개발 서버에 등록한 뒤 비개인 합성 입력으로 응답 품질, 지연, 사용량과 GMS 보존 정책을
  별도 확인한다. 이 확인 전에는 실제 모델 검증 완료로 표시하지 않는다.
- ADR-0086을 이 결정으로 대체한다.
