# 작업 일지

누가 언제 무엇을 했고 왜 그렇게 판단했는지를 날짜별로 남긴다. 실험(EXP)·트러블슈팅(TS)·ADR에 들어가지 않는 작업 흐름, 중간 확인, 실패한 시도, 실행 로그 요약을 나중에 다시 찾을 수 있게 하는 것이 목적이다. 규칙은 [작업 기록 규칙](../../conventions/engineering-records.md)의 "작업 일지" 절을 따른다([ADR-0069](../../adr/0069-work-log-records.md)).

- 위치: `docs/records/worklog/<작성자>/YYYY-MM-DD.md` (작성자는 영어 소문자 kebab-case, 사람마다 폴더를 나눠 충돌을 막는다)
- 한 줄 추가: `sh scripts/worklog.sh <작성자> "<내용>"`
- 실행 로그 요약: `docs/records/worklog/<작성자>/logs/YYYY-MM-DD-<설명>.log`

## 항목 예시

```markdown
# 2026-10-28 작업 일지 (hong-gildong)

- 11:19 EXP-0047 GPU 실행 시작(Device0). A) 8B G1-200 → B) 4B·8B G1-500 순서. 로그 `logs/exp0045.log`(서버)
- 13:43 8B G1-200 평가 끝. 채점 엄격 87.73% (기준 G 87.88, 차이 −0.15%p [−1.74, +1.21]) → 효과 없음. EXP-0047에 중간 결과 기록(ff60baa)
- 14:50 4B G1-500 28%, 8B G1-500 20%. 동시 학습이라 단계당 30~40초
```
