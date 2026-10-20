# 비즈니스 API

Java 21 + Spring Boot를 사용한다. 현재는 구현 준비 단계이며 실행 가능한 API·마이그레이션이 완성된 상태가 아니다.

- 공개 공고·기업·수집 결과·계정·문의와 중앙 개인 자료 CRUD를 담당한다.
- 개인 이력·경험·문서·파일·지원 원장은 세션의 소유자 권한으로 관리한다. 클라이언트의 member_id를 권한으로 신뢰하지 않는다.
- 문서 revision, 비공개 파일 접근·삭제·전체 내보내기/가져오기, 실행 lease·일회 승인·제출 의도를 관리한다.
- 수집기·AI·데스크톱에 DB 자격증명을 배포하지 않는다. DB 쓰기는 API를 통한다.

기준은 [시스템 설계서](../../docs/system-design.md), [DB 설계](../../docs/database/README.md), [ADR-0007](../../docs/adr/0007-central-storage-and-pc-execution.md)이다. 상세 계약은 윤선민이 `docs/contracts/api.md`에 작성한다.
