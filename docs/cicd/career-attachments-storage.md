# 이력 첨부 비공개 저장·백업·복구

S15P31B103-211의 자격증·증명사진·상장·포트폴리오는 API에서 암호화한 뒤 환경별 영속 볼륨에 저장한다. MySQL에는 원문 대신 소유자·상대 저장 키·원문 크기·SHA-256·불변 버전 연결을 기록한다. 실제 배포·시험 결과는 해당 MR/Jira와 EXP-0030을 따른다. 아래 절차의 존재가 실제 운영 배포·독립 백업 완료를 의미하지 않는다.

## 저장 경계와 키

| 항목 | 위치·조건 |
| --- | --- |
| 개발 파일 | Docker external volume `jobis-dev_career-files` |
| 운영 파일 | Docker external volume `jobis-prod_career-files`; 명시 승인된 전체 승격은 아래 동반 승격 절차 사용 |
| API 내부 경로 | `/app/storage/career` (`CAREER_STORAGE_ROOT`) |
| 저장 키 | `<회원 ID>/<무작위 UUID>.bin`; 원본 파일명을 실제 경로로 사용하지 않음 |
| 파일 암호화 | `JOBISCM1` 헤더 + 12바이트 nonce + AES-256-GCM 암호문·16바이트 tag |
| 암호화 키 | `CAREER_STORAGE_ENCRYPTION_KEY`: Base64 인코딩한 32바이트 난수, 환경별 API 비밀 파일에만 설정 |
| 회원 용량 | `CAREER_MEMBER_QUOTA_BYTES`, 기본 512MiB; 이전 버전·삭제 대기 파일 포함 |
| 휴지통 정리 | `CAREER_PURGE_ENABLED=true`, `CAREER_PURGE_DELAY_MS=3600000`; 7일 경과·외부 참조 없는 파일만 처리 |
| 파일 권한 | API UID/GID 10001, 볼륨 루트 0700, 파일 0600; 웹·AI·runner에 마운트하지 않음 |

키 값은 Git·release manifest·로그·브라우저·첨부 백업에 넣지 않는다. 서버 환경 파일은 root와 배포 전용 그룹만 읽는 기존 권한을 유지한다(현재 0640). 키 복구 사본은 별도 root 전용 디렉터리 0700·파일 0600으로 관리한다. **키 분실 또는 임의 교체 시 기존 첨부를 복호화할 수 없다.** 파일 백업만으로 복구가 끝나지 않는다.

EBS 암호화 확인 여부와 API 암호화 적용은 별도 근거다. 볼륨 용량·여유 공간·키 복구 사본·독립 백업을 확인하기 전 실제 개인정보 수집이 안전하게 준비됐다고 보고하지 않는다. 같은 EC2 디스크의 아래 백업은 서버 손실에 독립적인 사본이 아니다.

업로드는 API에서 원문을 검증한 뒤 암호문만 `.staging`과 최종 파일에 쓴다. API의 multipart 임시 저장 설정과 두 Nginx 계층의 요청/응답 버퍼링도 함께 확인한다. `nginx-web.conf`와 `nginx-https.conf`의 `/api/v1/career-materials` 전용 location은 11MiB multipart 요청 한도, HTTP/1.1, `proxy_request_buffering off`, `proxy_buffering off`, `proxy_max_temp_file_size 0`을 사용한다. **호스트 Nginx 설정은 앱 이미지 배포로 자동 갱신되지 않는다.** 대상 개발 server 블록의 변경만 적용하고 `nginx -t` 성공 후 reload한다.

## 개발 배포 전 쌍 백업

`deploy.sh dev <SHA>`가 수행한다.

1. `career_storage.py prepare`가 소유 label과 local driver를 확인한 환경별 외부 볼륨을 준비한다. 최상위 권한만 10001:10001/0700으로 설정하고 기존 파일을 덮어쓰지 않는다.
2. 이전 API를 정지해 회원 파일 쓰기·메타데이터 변경을 멈춘다. 외부 DB 도구·다른 API 인스턴스의 쓰기는 별도 중단해야 한다.
3. 기존 `backup.sh`로 Flyway 적용 전 SQL dump를 저장한다.
4. 같은 정지 구간에서 암호문을 보관한다. `.staging` 미완료 파일은 제외하고 READY 파일을 참조하는 모든 이력 버전의 경로·암호문 크기를 확인한다.
5. 이번 실행이 만든 임시 볼륨에 실제 복원하고 파일별 암호문 SHA-256과 목록을 대조한다. 임시 볼륨을 제거한 뒤 새 API를 시작한다.
6. 백업·복원 시험 실패 시 새 배포를 중단하고 기존 API를 재시작한다. 새 버전 상태 확인 실패 시 기존 이미지로 복구하며 파일 볼륨은 유지한다.

백업 파일 세 개는 한 묶음이다.

- `<UTC>-<SHA>.sql.gz`: SQL dump
- `<UTC>-<SHA>.sql.career.tar.gz`: 암호문과 파일별 해시 목록
- `<UTC>-<SHA>.sql.career.json`: SQL/파일 아카이브 해시, DB의 원문 해시·크기·경로, 복원 시험 결과

쌍 manifest는 `key_included: false`, `independent_backup: false`를 명시한다. 파일 보관 시험은 암호문 복원 검증이다. 복호화·원문 SHA 일치는 복구한 API에서 다운로드 후 별도로 확인한다. 첫 배포 이전에 첨부 테이블이 없고 파일 볼륨이 비어 있어도 빈 쌍 백업을 만들 수 있다.

## 복구 순서

배포 잠금을 유지하고 API 쓰기를 멈춘 뒤 현재 SQL·파일 상태도 별도로 보관한다. 쌍 manifest의 두 해시를 확인하고 SQL을 별도 시험 DB에, 파일을 **빈 임시 볼륨**에 먼저 복원한다. `career_archive.py restore`는 기존 파일이 있는 대상·경로 이탈·심볼릭/하드 링크·중복·누락·해시 불일치를 거부한다. 손상 시험의 부분 파일이 남을 수 있으므로 검증되지 않은 임시 볼륨을 실제 API에 연결하지 않는다.

같은 환경의 복구 키를 사용한 격리 API로 DB 참조·파일 조회·원문 다운로드 해시를 확인한 뒤, SQL과 파일 볼륨을 같은 백업 시점으로 전환한다. 파일만 또는 SQL만 이전 시점으로 바꾸면 연결이 깨질 수 있다. 정상 재로그인·이력 조회·다운로드를 확인한 다음에만 사용자 쓰기를 재개한다. 현재·이전 복구에 필요한 파일 버전은 보존한다.

`docker compose down -v`, `docker volume prune`으로 개인 파일을 정리하지 않는다. 파일 삭제·키 교체·백업 보존 기간 변경은 각각의 확인된 정책과 복구 근거를 갖고 수행한다.

API의 7일 휴지통 정리는 활성 볼륨의 참조 없는 파일을 대상으로 한다. 이미 만든 SQL/암호문 백업에는 당시 자료가 남을 수 있다. 백업 삭제·독립 사본 폐기까지 완료한 것으로 표시하지 않으며, 운영자는 보존 기간과 삭제 전파를 별도로 관리한다.

## 운영 DB 복제 차단

기존 운영 반영은 개발 DB 전체를 운영 DB에 복사한다. **파일 볼륨과 암호화 키는 이 DB 복제에 포함되지 않는다.** 따라서 `promote-database.py`는 원본·대상 API를 정지한 상태에서 둘 중 어느 쪽이든 이력 첨부 READY 참조 또는 파일 바이트가 있으면 실제 DB 교체 전에 중단하고 기존 앱을 재개한다. 테이블이 아직 없거나 두 환경의 파일·참조가 모두 비어 있으면 기존 DB 복제 절차를 유지한다.

개발 첨부를 운영에 반영하려면 파일·키의 환경 경계, 암호문 복사/재암호화, 원문 해시 검증, 대상 SQL/파일 동시 복구를 갖춘 별도 승격 절차가 필요하다. 이 차단을 해제하거나 파일을 지워 통과시키지 않는다. 자동 DB 단독 복제에는 이 차단을 계속 적용한다.

## 명시 승인된 DB·첨부 전체 승격

2026-11-16 사용자는 개발 DB 전체로 운영 DB를 교체하고 기존 운영 내용을 삭제하도록 명시 승인했다. `promote_database_with_files.py`는 이 작업을 별도 명령으로 실행한다. 일반 배포가 자동으로 파일을 복제하거나 키를 공유하지는 않는다.

전제는 이미 빌드한 운영 릴리스, 현재 개발 배포와 같은 Git tree, 같은 개인정보 컬럼 암호화·검색 키, 검증된 환경별 첨부 볼륨이다. 서버의 Python `cryptography`가 필요하며 실제 환경은 41.0.7이다. 관리자 권한으로 실행한다.

```bash
sudo python3 infra/deploy/promote_database_with_files.py \
  --replace-prod-from-dev --revision <운영-커밋-40자리-SHA> \
  --repository "$PWD"
```

1. 공통 배포 잠금을 얻고 수집 작업이 실행 중이지 않은지 확인한 뒤 수집·상태 확인 타이머와 양 환경 웹/API를 멈춘다.
2. source·target SQL 전체를 백업하고 각각 임시 MySQL에 복원해 정규화 SQL 전체 SHA-256을 대조한다. 두 파일 아카이브도 별도 보호 경로에 복원해 암호문 목록·해시를 검증한다.
3. 개발 첨부를 메모리에서만 복호화해 DB의 원문 크기·해시와 검증하고, 운영 전용 키로 다시 암호화한다. 기존 운영 키가 없고 기존 파일도 비어 있으면 새 키를 만든다. SQL/파일 백업과 분리한 비밀 경로에 기존 두 환경 설정과 새 운영 설정의 복구 사본을 보관한다.
4. 운영의 기존 테이블·행·파일을 개발 스냅샷으로 교체한다. 개인정보 컬럼 키가 다르면 교체 전에 거부하며 기존 값을 임의 재암호화해 SQL 동일성을 바꾸지 않는다.
5. 운영 API를 먼저 시작하고 SQL 전체 해시·테이블/행 수·첨부 원문·개발 원본 불변을 확인한 뒤 양 환경 웹과 원래 타이머를 재개한다. 완료 journal은 기존 배포 계정의 읽기 권한을 유지한다.
6. 실패하면 기존 운영 SQL·파일·환경·이전 앱을 함께 복구한다. 복구 실패나 SIGKILL로 중단된 journal은 다음 승격을 차단하며 운영자 복구가 필요하다. 이미지 롤백만으로 DB/파일이 복구되는 것은 아니다.

완료한 같은 운영 커밋을 다시 복제하지 않는다. 기존 배포 명령의 같은 SHA 재실행은 완료 journal을 확인해 DB 교체를 생략한다. 동일성은 쓰기 정지 스냅샷 시점의 보장이며, 재개 후 서로 다른 사용으로 달라질 수 있다. 서버 내부 백업은 독립 사본이 아니다. 실제 결과는 [EXP-0187](../records/experiments/0187-database-career-promotion.md)과 [TS-0117](../records/troubleshooting/0117-production-career-promotion-blocked.md)을 따른다.

## 자동 검사

```bash
bash infra/deploy/test-deploy.sh
python3 -m unittest discover -s infra/deploy -p 'test_database_*.py'
python3 -m unittest discover -s infra/deploy -p 'test_career_*.py'
```

Linux의 실제 `flock`·Docker·MySQL을 사용하는 시험과 모의 회귀 시험을 구분한다. Windows에서는 Linux 전용 `flock`/`fcntl` 시험이 실행되지 않으며 파일 아카이브 단위 시험의 심볼릭 링크 사례도 건너뛴다. 배포 성공 근거에는 Linux 검사와 실제 개발 API/파일 연결 결과를 함께 기록한다.
