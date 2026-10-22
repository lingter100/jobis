#!/usr/bin/env bash
# 개발 DB만 준비한다. 운영 Azure 설정은 읽거나 변경하지 않는다.
set -euo pipefail
umask 077

die() { printf '%s\n' "$*" >&2; exit 1; }
[[ ${EUID} -eq 0 ]] || die 'sudo로 실행해야 합니다.'
for command in docker openssl keytool python3 flock getent; do
  command -v "$command" >/dev/null || die "필수 명령이 없습니다: $command"
done
docker compose version >/dev/null
getent group jobis-builder >/dev/null || die 'jobis-builder 그룹을 먼저 생성해야 합니다.'

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
db_root=/etc/jobis/dev-db
app_env=/etc/jobis/dev.env
mysql_image='mysql:8.4@sha256:76f0358884cb92d9a086d24e5671c38048d3fef40f2588703d73eb55392d6b69'

# 동시에 실행한 초기화가 서로 다른 암호·인증서를 만들지 않게 한다.
install -d -m 0700 -o root -g root /run/jobis-dev-db
exec 9>/run/jobis-dev-db/bootstrap.lock
flock -n 9 || die '개발 DB 초기화가 이미 실행 중입니다.'
[[ ! -L "$db_root" && ! -L "$app_env" ]] || die '개발 DB 경로의 심볼릭 링크는 허용하지 않습니다.'
if [[ -e "$app_env" && ! -f "$db_root/mysql.env" ]]; then
  die '기존 dev.env가 있지만 개발 DB 비밀 파일이 없습니다. 기존 파일을 덮어쓰지 않았습니다.'
fi
if docker volume inspect jobis-dev-db_mysql-data >/dev/null 2>&1 && [[ ! -f "$db_root/mysql.env" ]]; then
  die '기존 개발 DB 볼륨의 암호를 확인할 수 없습니다. 볼륨과 기존 파일을 보존했습니다.'
fi
if [[ -f "$db_root/compose.yml" ]]; then
  cmp -s "$script_dir/compose.yml" "$db_root/compose.yml" ||
    die '설치된 개발 DB Compose가 다릅니다. 기존 파일을 검토한 후 별도로 갱신하세요.'
fi

install -d -m 0750 -o root -g jobis-builder "$db_root"
for path in mysql.env ca.key ca.crt server.key server.crt ca-truststore.p12 compose.yml; do
  [[ ! -L "$db_root/$path" ]] || die "심볼릭 링크를 덮어쓰지 않습니다: $path"
done

# O_EXCL로 기존 비밀을 덮어쓰지 않는다. 실패 시 이미 만든 파일·볼륨도 남긴다.
python3 - <<'PY'
import os
import re
import secrets
from pathlib import Path

root = Path('/etc/jobis/dev-db')
path = root / 'mysql.env'
if not path.exists():
    values = {
        'MYSQL_ROOT_PASSWORD': secrets.token_hex(32),
        'MYSQL_ROOT_HOST': 'localhost',
        'MYSQL_DATABASE': 'jobis_dev',
        'MYSQL_USER': 'jobis_dev',
        'MYSQL_PASSWORD': secrets.token_hex(32),
    }
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as file:
        file.write(''.join(f'{key}={value}\n' for key, value in values.items()))

values = {}
for line in path.read_text().splitlines():
    if not line or line.startswith('#'):
        continue
    key, separator, value = line.partition('=')
    if not separator or key in values:
        raise SystemExit('기존 mysql.env 형식이 올바르지 않습니다. 파일을 보존했습니다.')
    values[key] = value
expected = {'MYSQL_ROOT_HOST': 'localhost', 'MYSQL_DATABASE': 'jobis_dev', 'MYSQL_USER': 'jobis_dev'}
for key, value in expected.items():
    if values.get(key) != value:
        raise SystemExit(f'기존 mysql.env의 {key}가 개발 DB 계약과 다릅니다. 파일을 보존했습니다.')
for key in ('MYSQL_ROOT_PASSWORD', 'MYSQL_PASSWORD'):
    if not re.fullmatch(r'[0-9a-f]{64}', values.get(key, '')):
        raise SystemExit(f'기존 mysql.env의 {key} 형식을 확인해야 합니다. 파일을 보존했습니다.')
if values['MYSQL_ROOT_PASSWORD'] == values['MYSQL_PASSWORD']:
    raise SystemExit('개발 DB root와 앱 암호가 같아 진행하지 않습니다.')
PY
chmod 0600 "$db_root/mysql.env"
chown root:root "$db_root/mysql.env"

work_dir=$(mktemp -d "$db_root/.bootstrap.XXXXXXXX")
trap 'printf "실패한 초기화 자료를 보존했습니다: %s\n" "$work_dir" >&2' ERR
for pair in ca server; do
  if [[ -f "$db_root/$pair.key" && ! -f "$db_root/$pair.crt" ]] ||
     [[ ! -f "$db_root/$pair.key" && -f "$db_root/$pair.crt" ]]; then
    die "${pair} 인증서·키 한 쌍이 완전하지 않습니다. 기존 파일을 보존했습니다."
  fi
done

if [[ ! -f "$db_root/ca.crt" ]]; then
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out "$work_dir/ca.key" 2>/dev/null
  openssl req -x509 -new -sha256 -days 365 -key "$work_dir/ca.key" \
    -subj '/CN=Jobis Development MySQL CA' -out "$work_dir/ca.crt" \
    -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign'
  install -m 0600 -o root -g root "$work_dir/ca.key" "$db_root/ca.key"
  install -m 0644 -o root -g root "$work_dir/ca.crt" "$db_root/ca.crt"
fi

if [[ ! -f "$db_root/server.crt" ]]; then
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out "$work_dir/server.key" 2>/dev/null
  openssl req -new -sha256 -key "$work_dir/server.key" \
    -subj '/CN=jobis-dev-mysql' -out "$work_dir/server.csr"
  cat > "$work_dir/server.ext" <<'EOF'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:jobis-dev-mysql
EOF
  openssl x509 -req -sha256 -days 365 -in "$work_dir/server.csr" \
    -CA "$db_root/ca.crt" -CAkey "$db_root/ca.key" -set_serial "0x$(openssl rand -hex 16)" \
    -extfile "$work_dir/server.ext" -out "$work_dir/server.crt" 2>/dev/null
  install -m 0600 -o root -g root "$work_dir/server.key" "$db_root/server.key"
  install -m 0644 -o root -g root "$work_dir/server.crt" "$db_root/server.crt"
fi

openssl x509 -checkend 86400 -noout -in "$db_root/ca.crt" >/dev/null
openssl x509 -checkend 86400 -noout -in "$db_root/server.crt" >/dev/null
openssl verify -CAfile "$db_root/ca.crt" -verify_hostname jobis-dev-mysql "$db_root/server.crt" >/dev/null
for pair in ca server; do
  openssl x509 -in "$db_root/$pair.crt" -pubkey -noout > "$work_dir/$pair-cert.pub"
  openssl pkey -in "$db_root/$pair.key" -pubout > "$work_dir/$pair-key.pub"
  cmp -s "$work_dir/$pair-cert.pub" "$work_dir/$pair-key.pub" || die "${pair} 인증서와 키가 다릅니다."
done

if [[ ! -f "$db_root/ca-truststore.p12" ]]; then
  # 공개 CA만 들어 있는 truststore이며 changeit은 비밀 암호가 아니다.
  keytool -importcert -noprompt -alias jobis-dev-mysql-ca -file "$db_root/ca.crt" \
    -keystore "$work_dir/ca-truststore.p12" -storetype PKCS12 -storepass changeit >/dev/null 2>&1
  install -m 0644 -o root -g root "$work_dir/ca-truststore.p12" "$db_root/ca-truststore.p12"
fi
keytool -exportcert -rfc -alias jobis-dev-mysql-ca -keystore "$db_root/ca-truststore.p12" \
  -storetype PKCS12 -storepass changeit > "$work_dir/store-ca.crt"
openssl x509 -in "$work_dir/store-ca.crt" -outform DER > "$work_dir/store-ca.der"
openssl x509 -in "$db_root/ca.crt" -outform DER > "$work_dir/ca.der"
cmp -s "$work_dir/store-ca.der" "$work_dir/ca.der" || die '기존 truststore와 개발 CA가 다릅니다.'

docker image inspect "$mysql_image" >/dev/null 2>&1 || docker pull "$mysql_image"
mysql_uid=$(docker run --rm --network none --entrypoint id "$mysql_image" -u mysql)
mysql_gid=$(docker run --rm --network none --entrypoint id "$mysql_image" -g mysql)
[[ "$mysql_uid" =~ ^[0-9]+$ && "$mysql_gid" =~ ^[0-9]+$ ]] || die 'MySQL 이미지의 실행 계정을 확인하지 못했습니다.'
chown "$mysql_uid:$mysql_gid" "$db_root/server.key"
chmod 0600 "$db_root/server.key" "$db_root/ca.key"
chmod 0644 "$db_root/ca.crt" "$db_root/server.crt" "$db_root/ca-truststore.p12"

python3 - <<'PY'
import grp
import os
from pathlib import Path

root = Path('/etc/jobis/dev-db')
values = dict(
    line.split('=', 1) for line in (root / 'mysql.env').read_text().splitlines()
    if line and not line.startswith('#')
)
expected = {
    'MYSQL_HOST': 'jobis-dev-mysql',
    'MYSQL_PORT': '24483',
    'MYSQL_DATABASE': 'jobis_dev',
    'MYSQL_USER': 'jobis_dev',
    'MYSQL_PASSWORD': values['MYSQL_PASSWORD'],
    'MYSQL_SSL_MODE': 'VERIFY_IDENTITY',
    'MYSQL_DOCKER_NETWORK': 'jobis-dev-database',
    'MYSQL_SSL_CA_FILE': '/etc/jobis/dev-db/ca.crt',
    'SPRING_DATASOURCE_URL': (
        'jdbc:mysql://jobis-dev-mysql:24483/jobis_dev?serverTimezone=UTC&characterEncoding=utf8&useUnicode=true'
        '&sslMode=VERIFY_IDENTITY&trustCertificateKeyStoreUrl=file:/app/certs/dev-mysql-ca.p12'
        '&trustCertificateKeyStorePassword=changeit&trustCertificateKeyStoreType=PKCS12'
    ),
}
path = Path('/etc/jobis/dev.env')
if path.exists():
    current = {}
    for line in path.read_text().splitlines():
        if not line or line.startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator or key in current:
            raise SystemExit('기존 dev.env 형식이 올바르지 않습니다. 덮어쓰지 않았습니다.')
        current[key] = value
    for key, value in expected.items():
        if current.get(key) != value:
            raise SystemExit(f'기존 dev.env의 {key}가 개발 DB 설정과 다릅니다. 덮어쓰지 않았습니다.')
else:
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o640), 'w') as file:
        file.write(''.join(f'{key}={value}\n' for key, value in expected.items()))
    os.chown(path, 0, grp.getgrnam('jobis-builder').gr_gid)
    os.chmod(path, 0o640)
PY

if docker network inspect jobis-dev-database >/dev/null 2>&1; then
  [[ $(docker network inspect -f '{{.Driver}} {{.Internal}}' jobis-dev-database) == 'bridge true' ]] ||
    die '기존 jobis-dev-database가 내부 전용 bridge가 아닙니다. 변경하지 않았습니다.'
else
  docker network create --driver bridge --internal --label io.jobis.environment=dev jobis-dev-database >/dev/null
fi
if [[ ! -f "$db_root/compose.yml" ]]; then
  install -m 0644 -o root -g root "$script_dir/compose.yml" "$db_root/compose.yml"
fi
docker compose -p jobis-dev-db -f "$db_root/compose.yml" config --quiet
docker compose -p jobis-dev-db -f "$db_root/compose.yml" up -d --wait --wait-timeout 180

# 성공한 실행의 임시 사본만 삭제한다. DB·볼륨·인증서 원본·환경 파일은 유지한다.
for path in ca.key ca.crt server.key server.csr server.ext server.crt ca-cert.pub ca-key.pub server-cert.pub server-key.pub ca-truststore.p12 store-ca.crt store-ca.der ca.der; do
  rm -f -- "$work_dir/$path"
done
rmdir -- "$work_dir"
trap - ERR
printf '%s\n' '개발 MySQL 준비 완료: 내부 jobis-dev-mysql:24483, TLS VERIFY_IDENTITY, 외부 공개 포트 없음'
printf '%s\n' '비밀은 /etc/jobis/dev-db/mysql.env와 /etc/jobis/dev.env에만 저장했습니다. 기존 파일·볼륨은 보존했습니다.'
