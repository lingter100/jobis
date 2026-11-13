# DB 설계 검증

## 현재 실행 가능한 검사

저장소 루트에서 `python scripts/check-database-design.py`를 실행한다. Python 표준 라이브러리만 사용한다.

- 중앙 MySQL 84개 테이블·FK 118개의 컬럼·FK 대상/타입·소유권 접두 키·중요 회귀 제약을 구조적으로 검사한다.
- MySQL 문법·CHECK·generated column·인덱스·잠금의 실제 동작을 증명하지 않는다.

## MySQL 네이티브 검증

2026-11-13 암호화 대상 확대(S15P31B103-362, [ADR-0165](../../adr/0165-pii-encryption-content-scope.md)) 반영 뒤 DDL 84개 테이블·122개 FK와 회귀 SQL `PASS`를 MySQL 8.0.46(Docker, 네트워크 차단·새 볼륨)에서 `scripts/validate-mysql-schema.py`로 확인했다. 표·FK 수는 그대로라 검증기 기대값은 바꾸지 않았다. 회귀 SQL에 암호문 컬럼 CHECK 시험 8건을 추가했다: `inquiry.content_enc`, `inquiry_message.body_enc`, `inquiry_attachment.content_enc`, `experience`의 `content_enc`·`role_enc`·`action_enc`·`result_enc`가 `v1:` 형식이 아닌 값을 거부하는지와 `v1:` 값은 저장되는지. 기존 시험의 `experience`·`inquiry` 입력도 암호문 컬럼으로 바꿨다. [결과·파일 해시](results/20261113-mysql-8.0.46-content-encryption.json). develop 병합과 ADR 번호 변경(주석만 바뀜) 뒤 새 컨테이너에서 다시 실행한 결과다. 이 검증은 설계 DDL의 최종 모양만 본다. 실제 서비스의 `cover_letter.items_enc`는 설계 DDL에 없는 표라 여기서 다루지 않는다. Flyway V56~V58의 실제 적용은 로컬 MySQL 8.0에서 따로 확인했다(58 SQL·57 JDBC·56 SQL 성공, 평문 문의 1·대화 1·첨부 1·자소서 1·경험 2행을 넣은 뒤 모두 `v1:` 암호문으로 옮겨지고 평문 컬럼이 사라짐). 키 교체는 H2 단위 시험으로만 확인했고 실제 MySQL에서는 실행하지 않았다.

2026-11-12 개인정보 컬럼 암호화(S15P31B103-319, [ADR-0163](../../adr/0163-pii-column-encryption.md)) 반영 뒤 DDL 84개 테이블·122개 FK와 회귀 SQL `PASS`를 MySQL 8.0.46(Docker, 네트워크 차단·새 볼륨)에서 `scripts/validate-mysql-schema.py`로 확인했다. 표·FK 수는 그대로라 검증기 기대값은 바꾸지 않았다. 회귀 SQL에 암호문 컬럼 CHECK 시험 7건을 추가했다: `app_member`·`admin_profile`·`inquiry`의 암호문 컬럼이 `v1:` 형식이 아닌 값을 거부하는지, 휴대폰 번호 암호문과 검색용 해시가 한쪽만 있으면 거부하는지. [결과·파일 해시](results/20261112-mysql-8.0.46-pii-encryption.json). 이 검증은 설계 DDL의 최종 모양만 본다. Flyway V53~V55의 실제 적용은 로컬 MySQL 8.0에서 따로 확인했고(55 SQL·54 JDBC·53 SQL 성공, 변환할 기존 평문 0건), 평문이 있는 DB의 변환은 개발 서버 배포에서 확인한다.

2026-10-23 경험 본문 컬럼을 추가한 당시 DDL 69개 테이블·102개 FK와 회귀 SQL `PASS`를 MySQL 8.0.46에서 확인했다. Docker 엔진이 응답하지 않아 새 전용 데이터 디렉터리의 Windows MySQL을 `127.0.0.1:3307`에 실행하고 별도의 빈 `jobis_erd_test` DB를 사용했다. 시험 회원은 ROLLBACK 후 0건이다. [결과·파일 해시](results/20261023-mysql-8.0.46-experience.json), [경험 API·화면 검증](../../experience-storage.md)을 함께 참고한다. 아래 과거 결과와 구분한다. 2026-10-26 외부 인증 식별자(`member_oauth_identity`)와 커뮤니티 차단(`community_member_block`) 테이블을 추가한 당시 DDL 71개 테이블·105개 FK와 회귀 SQL `PASS`를 MySQL 8.0.46(Docker, 네트워크 차단·새 볼륨)에서 `scripts/validate-mysql-schema.py`로 확인했다. 검증기의 기대값도 71·105로 갱신했다. [결과·파일 해시](results/20261026-mysql-8.0.46-community.json) 2026-11-03 AI 페르소나(`ai_persona`, `community_post.persona_id`)를 삭제한 당시 DDL 76개 테이블·110개 FK와 회귀 SQL `PASS`를 MySQL 8.0.46(Docker, 네트워크 차단·새 볼륨)에서 `scripts/validate-mysql-schema.py`로 확인했다. 검증기의 기대값도 76·110으로 갱신했다. [결과·파일 해시](results/20261103-mysql-8.0.46-persona.json). 같은 날 본인 글 삭제 컬럼(`community_post.author_deleted_at`)을 추가한 당시 DDL도 76개 테이블·110개 FK와 회귀 SQL `PASS`를 같은 방식으로 확인했다. [결과·파일 해시](results/20261103-mysql-8.0.46-author-delete.json). 2026-11-04 develop의 회원가입 이메일 인증 테이블(`signup_email_verification`)을 병합한 당시 DDL 77개 테이블·110개 FK와 회귀 SQL `PASS`를 같은 방식으로 확인했다. 검증기의 기대값도 77·110으로 갱신했다. [결과·파일 해시](results/20261104-mysql-8.0.46-develop-merge.json). 같은 날 커뮤니티 주제(`community_topic`, `community_post.topic_id`)를 추가한 현재 DDL 78개 테이블·112개 FK와 회귀 SQL `PASS`를 같은 방식으로 확인했다. 검증기의 기대값도 78·112로 갱신했다. [결과·파일 해시](results/20261104-mysql-8.0.46-topic.json). 2026-11-09 멤버십 표(`membership_order`·`member_membership`)를 추가한 현재 DDL 83개 테이블·120개 FK와 회귀 SQL `PASS`를 격리된 MySQL 8.0.46(Ubuntu 패키지, 네트워크 없음·STRICT·빈 DB)에서 검증기와 같은 순서로 확인했다. 검증기의 기대값도 83·120으로 갱신했다(ADR-0149). 2026-11-11 커뮤니티 조회 기록(`community_post_view`, S15P31B103-288)을 추가한 현재 DDL 84개 테이블·122개 FK와 회귀 SQL `PASS`를 MySQL 8.0.46(Docker, 네트워크 차단·새 볼륨)에서 `scripts/validate-mysql-schema.py`로 확인했다. 검증기의 기대값도 84·122로 갱신했다. [결과·파일 해시](results/20261111-mysql-8.0.46-post-view.json).

2026-10-20 MySQL **8.0.46 / STRICT_TRANS_TABLES**에서 중앙 테이블 70개·FK 109개 생성과 회귀 SQL의 `PASS`를 확인했다. 2026-10-21 서버 실행 기준 개정(S15P31B103-64) 후에는 같은 버전에서 68개·101개와 `PASS`를 확인했다(검증기 대신 빈 DB에 DDL 세 파일과 회귀 SQL을 순서대로 적용). 회귀 SQL에 대기열·취소 주체·승인-실행 연결·자동 지원 동의·사이트 세션·회원 정지·수동 공고·게시 상태 제약 시험을 추가했다. Google 외부 식별자 스키마가 추가된 현재 70개·103개는 구조 검사 대상이며, MySQL 네이티브 회귀 재실행 전에는 기존 결과를 현재 스키마 통과로 간주하지 않는다. [실행 결과와 파일 해시](results/20261020-mysql-8.0.46.json)을 남겼다. 다른 MySQL 버전·제공 DB·제품 API의 동작까지 검증한 것은 아니다.

재현은 운영/공유 DB가 아닌 **새 컨테이너와 새 볼륨**에서만 수행한다. 기존 컨테이너·볼륨을 지우거나 재사용하지 않는다. 아래 이름이 이미 있으면 새로운 이름으로 바꾼다.

```sh
docker --context desktop-linux run -d --name jobis-erd-validation \
  --network none --label jobis.purpose=erd-regression \
  --mount type=volume,source=jobis-erd-validation-data,target=/var/lib/mysql \
  -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -e MYSQL_DATABASE=jobis_erd_test \
  mysql:8.0 --skip-networking
docker --context desktop-linux exec jobis-erd-validation mysqladmin ping --silent
python scripts/validate-mysql-schema.py --container jobis-erd-validation \
  --output .codex-build/mysql-validation
```

`ping`이 준비 완료를 확인한 뒤 검증기를 실행한다. 예시는 POSIX 줄 연결이며 PowerShell에서는 한 줄로 실행하거나 해당 셸의 줄 연결을 사용한다. 이 테스트만 비밀번호 없는 Unix socket 연결을 사용하며 네트워크·공개 포트를 차단한다. 운영 구성에 적용하지 않는다.

검증기는 전용 label·네트워크 차단·공개 포트 없음·빈 시험 DB·STRICT 모드를 확인하고, `server-schema.sql` → `personal-schema.sql` → `execution-schema.sql` → `mysql-regression.sql`을 각 MySQL 배치의 표준 입력으로 실행한다. `--force` 없이 SQL 오류에서 중단한다. 이전 절차의 `--abort-source-on-error`는 MySQL 8.0.46이 지원하지 않아 제거했다.

DDL 세 파일과 회귀 SQL 모두 오류 없이 끝나고 `MYSQL_SCHEMA_REGRESSION_PASS`가 출력되어야 통과다. 실패·성공 로그와 파일 해시는 지정한 **새 출력 폴더**에 보존한다. 마지막 ROLLBACK은 시험 입력만 되돌리며 CREATE TABLE/PROCEDURE는 트랜잭션 복구 대상이 아니다. 자동 DB 삭제·기존 볼륨 초기화는 하지 않는다. 사용 후 테스트 컨테이너는 `docker stop <시험 컨테이너>`로 종료한다.

스크립트는 교차 계정 FK, 파일 삭제 후 추출 경험 보존, payload와 승인/지원 관계, 승인 재사용·접수 근거·10분 만료 제약, 대소문자 식별을 확인한다. 테이블/FK 수와 fixture·시험 procedure가 남지 않은 것도 확인한다. payload의 실제 값·정규화 해시 일치와 운영 수명 처리는 제품 통합 시험 대상이다.

## 구현 후 두 연결·전체 흐름 시험

아래는 API/실행기 구현이 필요한 별도 통합 시험이다. 단일 연결 DDL 회귀로 대신하지 않는다.

| 시험 | 기대 |
| --- | --- |
| 두 DB 연결에서 같은 승인을 동시에 소비 | 조건부 UPDATE·행 잠금·UNIQUE로 제출 의도 1건만 생성 |
| 같은 문서 revision으로 두 기기 저장 | 첫 저장만 성공, 두 번째는 충돌; 기존 내용 유지 |
| 의도 기록 응답 유실·runner 재시작·클릭 직후 종료 | 새 클릭 없이 사이트 조회, 불명 결과 유지 |
| 오래된 lease 세대·다른 기기·순서 역전 이벤트 | 현재 원장 상태를 되돌리지 않음 |
| 원본 수정·파일 교체 후 승인 | 실제 사이트 값과 payload를 재대조; 달라지면 재승인 |
| 파일 업로드/삭제 실패·백업 복원·탈퇴 후 복원 | 고아 객체 회수·기존 원본 보호·삭제된 자료 재노출 방지 |

MySQL 제약 통과와 암호화·접근 통제·실제 채용 사이트 성공은 각각 따로 기록한다.
