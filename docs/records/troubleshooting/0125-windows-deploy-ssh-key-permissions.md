# TS-0125: Windows SSH 키 권한으로 인한 배포 인증 거부

- **날짜:** 2026-11-17
- **영역:** infra
- **상태:** 완료
- **관련:** S15P31B103-441, 운영 MR !372

## 증상

운영 DB·첨부 동반 승격을 위해 사용자가 제공한 PEM으로 Windows OpenSSH에 접속할 때 두 단계에서 중단됐다. 아래 오류의 호스트·로컬 경로는 비식별 처리했다.

```text
No ED25519 host key is known for <배포 호스트> and you have requested strict checking.
Host key verification failed.

WARNING: UNPROTECTED PRIVATE KEY FILE!
Permissions for '<제공 PEM 경로>' are too open.
This private key will be ignored.
Load key "<제공 PEM 경로>": bad permissions
Permission denied (publickey).
```

## 확인 과정

1. 처음에는 현재 PC에 키가 없었다. 사용자가 다운로드 폴더에 키를 제공한 뒤 파일 존재를 확인했다. 비밀 키 내용은 출력하지 않았다.
2. 서버 장애나 잘못된 키로 단정하지 않았다. 먼저 엄격한 호스트 키 검사가 로컬 신뢰 기록 부재로 중단됐음을 확인했다.
3. 이미 인증된 Jenkins 연결에서 서버의 ED25519 **공개** 호스트 키를 읽었다. 작업 전용 known_hosts에 해당 호스트와 공개 키만 기록하고 StrictHostKeyChecking=yes를 유지했다.
4. 다음 시도는 키 파일 ACL이 넓어 클라이언트가 개인 키 자체를 무시했다. 따라서 이 오류는 서버가 정상적으로 제시된 키를 거부했다는 증거가 아니다.
5. 제공된 PEM 한 파일의 소유자를 현재 사용자로 정하고 상속 권한을 끈 뒤 현재 사용자 Read, SYSTEM FullControl만 허용했다. 키 값·서버 authorized_keys·SSH 서버 설정은 변경하지 않았다.
6. 동일한 키와 엄격한 호스트 키 검증으로 SSH 접속 및 sudo -n true 성공을 확인했다. 접속 뒤 기존 운영 승격 도구를 실행했다.

## 근본 원인

이 PC의 호스트 키 신뢰 기록이 없었고 다운로드한 개인 키의 Windows ACL이 OpenSSH 요구보다 넓었다. 앞선 오류를 해소한 후 다음 오류가 드러난 순차 실패였다.

## 해결과 범위

실제 해결은 로컬 작업 전용 호스트 신뢰 파일과 제공된 PEM 한 파일의 ACL 조정이다. 제품 코드 수정은 없다. 실행 대상 운영 커밋은 `778067e8daeb1c80d3448b26ae80dace7779f293`이며, 접속 해결과 DB 교체 성공은 별도 검증한다. 동반 승격은 기존 [TS-0117](0117-production-career-promotion-blocked.md)·[EXP-0189](../experiments/0189-database-career-promotion.md)의 구현을 재사용한다.

SSH 준비 전 Jenkins의 기존 빌드 노드 관리 연결로 읽기 전용 사전 확인도 수행했다. 해당 계정의 sudo는 암호가 필요했다. Docker를 통한 호스트 읽기 확인에서 systemctl은 처음 `Failed to connect to bus: No data available`로 실패했고 호스트 PID 공간을 사용하는 읽기 확인은 성공했다. 이 경로로 DB·파일·설정을 교체하지 않았으며 실제 승격은 사용자가 제공한 키의 SSH·sudo로 실행했다.

## 재발 방지

- 새 Windows PC에서 키 존재, 정확한 호스트 공개 키, 개인 키 ACL을 순서대로 확인한다.
- 호스트 키 확인을 끄거나 키 파일을 모든 사용자에게 공개해 접속 문제를 해결하지 않는다.
- 인증 파일을 저장소에 복사하지 않고 개인 키·암호·쿠키를 로그에 남기지 않는다.
- 운영 CI·서비스 배포·실제 DB 반영 결과를 각각 확인한다.
