# 공고 원문 조회·갱신 소비 계약

관련: S15P31B103-153, [ADR-0048](../adr/0048-posting-delivery-refresh.md).

기존 `GET /api/v1/job-postings/{posting_id}`의 각 `positions[]`에 `contentDelivery`를 추가한다.
기존 상태·본문·이미지·문항 필드는 유지한다. 학습 모델과 중앙 공고 추출 원장 API가 아니다.

```json
{
  "contentStatus": "ok",
  "content": "<p>저장된 원문</p>",
  "contentDelivery": {
    "schemaVersion": "posting-delivery.v1",
    "state": "stale",
    "storedVersion": 2,
    "expectedVersion": 3,
    "fetchedAt": "2026-10-21T13:51:49",
    "refreshState": "queued",
    "retryAfterSeconds": 30
  }
}
```

위 값은 합성 예시다. `fetchedAt`은 생산자가 저장한 문자열 그대로이며 시간대가 없으면
클라이언트가 UTC·한국 시간으로 임의 확정하면 안 된다.

| 필드/상태 | 의미 |
| --- | --- |
| `state=missing` | 저장 원문 없음. `contentStatus=pending`, 본문 null |
| `state=stale` | 생산자의 원문 규칙상 갱신 대상. 기존 ok HTML은 즉시 전달 |
| `state=stored` | 저장 결과를 그대로 사용. 실시간 최신성·추출 정확도·지원 양식 확인 보장은 아님 |
| `refreshState=queued/running` | 이 프로세스의 편의용 갱신 대기/실행 상태 |
| `refreshState=deferred` | 요청당 한도·대기열 포화·종료·예외 유예 등으로 이번 요청에서 예약하지 못함 |
| `refreshState=not_needed` | 생산자 규칙상 추가 갱신 대상 아님. empty/error/blocked도 그대로 보존 |
| `retryAfterSeconds` | 갱신 대상의 권장 재조회 간격. 완료 예상 시간이나 성공 보장 아님 |

응답은 조회 당시 저장 상태다. 대기열은 프로세스 재시작 시 소실될 수 있다.
정기 수집과 잠금을 공유하여 정기 작업 중에는 편의용 갱신도 기다린다.
이 상태를 학습 모델 작업 원장이나 문항 준비 완료로 사용하지 않는다.

## 웹 소비 요청 (이번 변경에서 미구현)

- 소유 경로: `apps/web/src/features/job-posting/api.ts`, 공고 상세/달력/원문 컴포넌트.
- 기존 HTML은 바로 표시하되 `stale`은 이전 수집본임을 안내한다.
- missing/stale일 때 열린 공고만 간격을 두고 재조회한다. 닫기·다른 공고로 이동하면 취소하고
  횟수/시간 한도를 둔다. 무한 polling·모든 목록 항목의 자동 원문 요청은 하지 않는다.
- `empty/error/blocked`와 `pending`을 구분하고 원문 사이트 이동 경로를 유지한다.
- 목록 첫 화면은 HTTP·JSON 해석·렌더·이미지를 따로 측정한다. 기존 기간 필터 활용과
  클라이언트 데이터 재사용을 검토하되, rolling/지난 공고 조회 의미를 훼손하지 않는다.

## 재현 측정

`services/ai`에서 아래 명령으로 원문 전문 없는 JSON 보고서를 생성한다.

```bash
python -m app.ai.posting_probe --base-url https://k15b103.p.ssafy.io:28443 --posting-id work24-2610130001103 --samples 3
```

기존 캐시를 비우거나 원문을 삭제하지 않는다. 각 표본의 headers/download/json/total 시간을
구분하며 첫 표본은 실제 cold 측정이 아닐 수 있다. 구버전 서버의 미수집 원문 GET은 동기 수집을
일으킬 수 있고, 새 서버는 제한된 갱신을 예약할 수 있다. 실제 원문 상태와 HTTP 성공도 구분한다.
