# 한국 공고 수집 평가 준비 자료

- 상태: `cpu_preparation_implemented`. 실제 모델 평가·학습·사람 검수 정답은 이번 통합에서 생성하지 않았다.
- [설계](../../../../docs/ai-collection-design.md), [데이터와 판단 기준](../../../../docs/ai-collection-data-evaluation.md), [계약](../../../../docs/contracts/ai.md)을 함께 읽는다.
- `policy.json`: 데이터 목표·초기 평가 기준·조건부 학습 기준. 제안 상태이며 정책 전체가 자동 강제되지는 않는다. 118번의 [CPU 소비 도구](../../../../docs/contracts/ai-acceptance.md)는 문서별 외부 채점표에서 추출 절대 기준·표본·동결·런타임 기준만 대조한다.
- `dataset-manifest.template.json`: 원문/권리/그룹/분할/검수 기록의 빈 서식. entries가 비어 있다는 것은 미확보 상태이며 0개 평가를 통과로 처리하지 않는다.
- `examples.synthetic.json`: 자체 작성 한국어 문항으로 정상·미기재·충돌을 설명한다. 모델 출력·실제 원문·gold·독립 평가 건수에 포함하지 않는다.

원문과 정답 파일은 분리한다. 공개 읽기·저장·평가·학습·재배포 권한은 각각 기록하고 미확정 자료는 해당 용도에서 제외한다. 원문 전체를 자동 Git 추가하지 않는다. private 이력·지원서·사이트 인증 자료를 이 경로에 저장하지 않는다.

2026-10-22 통합: policy v2는 8B/32B 비교·시험 200건이다. 후보 데이터/라벨 CPU 검증은 `../../modeling/posting_extract`에 구현했다. 절대 성능·통계 채점·gold 동결·게시 검증 실행기는 후속이며 policy 전체가 자동 강제되는 것은 아니다.
