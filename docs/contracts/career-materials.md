# 이력 첨부자료 API·저장 계약

- 관련: S15P31B103-211, S15P31B103-215, [ADR-0060](../adr/0060-career-materials-private-storage.md), [EXP-0030](../records/experiments/0030-career-materials-verification.md), [EXP-0043](../records/experiments/0043-career-material-management.md).
- 범위: `/career-profile/`에서 자격증·증명사진·상장·포트폴리오 및 각종 증명서를 관리한다. AI 자동 추출과 채용 사이트 최종 제출은 별도 기능이다.
- 소유자: 로그인 세션의 회원 ID. 클라이언트에서 받은 회원 ID나 저장 경로를 사용하지 않는다. 변경 요청에는 기존 세션 CSRF 검증을 적용한다.

## 자료와 파일

종류와 화면 표시는 다음과 같다. V13은 기존 자료를 유지하며 종류 CHECK 제약만 확장한다.

| 값 | 화면 표시 |
| --- | --- |
| CERTIFICATE | 자격증 |
| PHOTO | 증명사진 |
| AWARD | 상장 |
| PORTFOLIO | 포트폴리오 |
| TRANSCRIPT | 성적증명서 |
| GRADUATION | 졸업·학위증명서 |
| MILITARY | 병역증명서 |
| EDUCATION | 교육증명서 |
| OTHER | 기타 |

자료에는 제목, 발급/주최기관, 취득/수상/발급일, 만료일, 자격번호, 설명, 링크, 대표 사진 여부를 저장한다. 새 증명서는 기관·발급일·설명을 입력하며 자격번호·만료일은 자격증에, 링크는 포트폴리오에, 대표 여부는 사진에만 표시한다. 빈 선택 문자열은 null로 정규화한다. 수정은 revision 비교 후 적용하며 자료 종류는 생성 후 고정한다.

실제 파일 본문은 API 전용 영속 볼륨에 AES-256-GCM으로 암호화해 보관한다. MySQL의 `attachment_file`에는 소유자, 불변 파일 ID, 서버가 생성한 상대 저장 키, 이름, MIME, 평문 크기·SHA-256을 기록한다. 파일 교체는 새 파일 ID·버전으로 생성하며 기존 파일을 덮어쓰지 않는다.

비밀 `CAREER_STORAGE_ENCRYPTION_KEY`는 32바이트 Base64이며 서버 환경 파일에서만 읽는다. 없거나 유효하지 않으면 파일 기능은 실패하고 평문으로 대체하지 않는다. 키는 DB·파일 백업과 분리해 보관하며 키 분실 시 파일을 복원할 수 없다. `CAREER_STORAGE_ROOT`는 배포 시 `/app/storage/career`다. 기존 EC2 디스크 암호화가 확인된 것으로 주장하지 않는다.

## 요청

기본 경로: `/api/v1/career-materials`.

| 메서드·경로 | 기능 |
| --- | --- |
| GET /?deleted=false | 본인 활성 목록, deleted=true는 휴지통 |
| GET /{id} | 본인 자료 |
| POST / | multipart의 metadata(JSON)와 file로 생성 |
| PATCH /{id} | JSON metadata와 revision으로 정보 수정 |
| POST /{id}/files | multipart metadata {id: 새 파일 UUID, revision}와 file로 교체 |
| GET /{id}/versions | 본인 파일 버전 목록 |
| GET /{id}/files/{fileId}?inline=false | 인증된 원본 다운로드. inline=true는 제한된 미리보기 |
| DELETE /{id}?revision=N | 자료 소프트 삭제 |
| POST /{id}/restore?revision=N | 보존 기간 내 휴지통 복원 |
| DELETE /{id}/permanent?revision=N | 본인 휴지통 자료와 모든 파일 버전 영구 삭제 |

생성 metadata: `{id, category, title, issuer?, occurredOn?, expiresOn?, credentialNumber?, description?, linkUrl?, isPrimary, revision:0}`.
날짜는 YYYY-MM-DD다. 링크는 허용된 http(s) URL이며 서버가 외부 URL 내용을 자동 가져오지 않는다.

응답 자료: `{id, category, title, issuer, occurredOn, expiresOn, credentialNumber, description, linkUrl, isPrimary, revision, createdAt, updatedAt, deletedAt, purgeAfter, currentFile, versionCount}`.
파일: `{id,name,mimeType,sizeBytes,sha256,version,createdAt}`. 응답에는 디스크 경로·암호화 키를 포함하지 않는다.

## 검증·수명

- PDF/JPEG/PNG, 파일당 10MiB. PHOTO는 JPEG/PNG만 허용한다. 확장자·MIME 표시만 신뢰하지 않고 PDFBox·ImageIO로 파일 구조를 검증한다. 이미지 픽셀·PDF 구조의 자원 한도를 제한한다.
- PDF의 스크립트·실행·내장 첨부 등 능동 콘텐츠를 허용하지 않는다. 미리보기에는 제한 CSP, nosniff, no-store를 적용하며 인증된 원본을 공개 static URL로 노출하지 않는다.
- 계정당 보관 파일 합계 512MiB, 자료 200개(휴지통 포함), 자료당 파일 버전 100개. 이전 버전·삭제 보관 파일도 합산하며 동시 요청으로 한도를 우회하지 않는다. 파일 처리 동시 한도는 2개이며 초과 시 429를 반환한다. 화면의 이미지 미리보기는 직렬 요청한다.
- 파일 검증/암호화/원자적 저장과 DB 갱신 실패 시 기존 파일·자료를 유지한다. 성공 응답 전 파일이 존재하고 새 메타데이터와 일치해야 한다.
- 소프트 삭제와 7일 휴지통을 제공한다. 기본 1시간 주기 정리는 최대 20개 자료를 처리하며 만료 자료의 개인 정보와 참조되지 않는 암호문을 정리한다. 경험·향후 제출 테이블의 FK가 참조하는 파일은 보존하고 식별자 재사용 방지용 tombstone을 남긴다. 기존 백업 사본의 수명은 별도 운영 정책을 따른다.
- 수동 영구 삭제는 휴지통 자료만 허용한다(`MATERIAL_NOT_IN_TRASH`, 409). 소유자·CSRF·revision을 확인하고, 하나라도 다른 기능에서 참조하는 파일이 있으면 전체 삭제를 거부한다(`MATERIAL_IN_USE`, 409). 회원 행 잠금으로 복원·수정과 직렬화한다. 먼저 자료의 개인 메타데이터를 지우고 모든 버전의 접근을 차단한 후 암호문을 제거한다. 파일 제거 실패는 503이며 같은 요청을 다시 보내거나 정리기가 재시도한다. 완료 후 동일 revision 요청은 204로 응답한다. 삭제한 자료와 파일 ID를 재사용하거나 복원할 수 없다.
- 재배포 시 API 전용 파일 볼륨을 보존한다. 백업은 API 쓰기를 중단한 동일 시점의 SQL과 암호화 파일·해시 목록을 함께 취한다. DB/파일 복원 시험과 실제 개발 배포 확인을 분리 기록한다.
- 운영 DB 전체 교체가 파일을 누락시키지 않도록, 자료가 있는 개발/운영 환경의 운영 승격은 파일·DB 동시 승격 절차가 갖춰질 때까지 차단한다. 이번 작업은 개발 배포까지다.

## 화면

전체/종류별 필터, 자료 추가, 정보 수정, 미리보기·다운로드, 버전 교체·이력, 휴지통·복원·영구 삭제를 제공한다. 종류 탭에서 자료 추가를 누르면 해당 종류로 팝업이 열린다. 팝업에서 종류를 바꿔 저장하면 해당 종류 목록을 표시한다. 전체 탭의 기본 종류는 자격증이다. 휴지통 영구 삭제는 모든 버전 삭제와 복원 불가를 확인한 뒤 실행하며 실패하면 팝업에서 오류를 표시한다. 세션 만료·계정 변경 시 이전 계정 자료와 Blob URL을 폐기하며 저장 실패는 입력과 기존 자료를 유지한다. 기존 경험 작성 화면과 관심 조건 설정은 별도 링크로 유지한다.
