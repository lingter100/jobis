#!/usr/bin/env python3
"""비밀을 출력하지 않는 MySQL 전체 스냅샷·복원·동일성 검사."""

import contextlib
import gzip
import hashlib
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import time

CLIENT_IMAGE = 'mysql:8.4@sha256:76f0358884cb92d9a086d24e5671c38048d3fef40f2588703d73eb55392d6b69'
MYSQL80_IMAGE = 'mysql:8.0.46@sha256:7dcddc01f13bab2f15cde676d44d01f61fc9f99fe7785e86196dfc07d358ae2b'


def run(command, **kwargs):
    result = subprocess.run(command, capture_output=True, **kwargs)
    if result.returncode:
        # SQL 오류에는 자료 값이 포함될 수 있으므로 stderr를 CI 로그로 전달하지 않는다.
        raise RuntimeError('외부 명령 실패: ' + command[0])
    return result.stdout


def read_env(path):
    return dict(line.split('=', 1) for line in Path(path).read_text().splitlines()
                if line and not line.startswith('#') and '=' in line)


def identifier(value):
    return '`' + value.replace('`', '``') + '`'


def digest(path):
    value = hashlib.sha256()
    with gzip.open(path, 'rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def content_digest(path):
    # Azure SHOW CREATE TABLE은 utf8mb4 COLLATE 앞의 CHARACTER SET을 생략할 수 있다.
    # 문자열 컬럼 정의의 이 동등 표기만 정규화한다. INSERT와 COMMENT의 값은 바꾸지 않는다.
    shorthand = re.compile(rb'^(  `(?:``|[^`])+` (?:varchar\(\d+\)|char\(\d+\)|(?:tiny|medium|long)?text)) COLLATE (utf8mb4_[a-zA-Z0-9_]+)(?= )')
    value = hashlib.sha256()
    with gzip.open(path, 'rb') as stream:
        for line in stream:
            value.update(shorthand.sub(rb'\1 CHARACTER SET utf8mb4 COLLATE \2', line))
    return value.hexdigest()


class Database:
    def __init__(self, env_file, *, scratch=False):
        self.env_file = Path(env_file)
        self.values = read_env(env_file)
        self.scratch = scratch
        self.clients = []
        for name in ('MYSQL_HOST', 'MYSQL_DATABASE', 'MYSQL_USER', 'MYSQL_PASSWORD'):
            if not self.values.get(name):
                raise RuntimeError('필수 DB 설정 누락: ' + name)

    def command(self, program):
        name = 'jobis-db-client-' + secrets.token_hex(8)
        self.clients.append(name)
        args = ['docker', 'run', '--rm', '-i', '--name', name, '--label', 'jobis.purpose=db-snapshot-client',
                '--memory', '512m', '--cpus', '1',
                '--env-file', str(self.env_file)]
        network = self.values.get('MYSQL_DOCKER_NETWORK')
        if network:
            if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}', network) or network in ('host', 'bridge', 'none'):
                raise RuntimeError('전용 DB 네트워크가 필요합니다.')
            args += ['--network', network]
        if self.scratch:
            tls = '--ssl-mode=DISABLED --get-server-public-key'
        else:
            ca = Path(self.values.get('MYSQL_SSL_CA_FILE', '/etc/ssl/certs/ca-certificates.crt')).resolve(strict=True)
            root = Path(os.environ.get('JOBIS_ENV_ROOT', '/etc/jobis')).resolve()
            if ca != Path('/etc/ssl/certs/ca-certificates.crt') and root not in ca.parents:
                raise RuntimeError('허용되지 않은 CA 경로입니다.')
            if ',' in str(ca):
                raise RuntimeError('잘못된 CA 경로입니다.')
            args += ['--mount', f'type=bind,src={ca},dst=/tmp/jobis-ca.crt,readonly']
            tls = '--ssl-mode=VERIFY_IDENTITY --ssl-ca=/tmp/jobis-ca.crt'
        connection = ('--host="$MYSQL_HOST" --port="${MYSQL_PORT:-3306}" '
                      '--user="$MYSQL_USER" --default-character-set=utf8mb4 ' + tls)
        script = 'export MYSQL_PWD="$MYSQL_PASSWORD"; exec ' + program + ' ' + connection
        return args + [CLIENT_IMAGE, 'sh', '-eu', '-c', script]

    def cancel_clients(self):
        # 취소된 Docker CLI 뒤에 남은 SQL 클라이언트가 복구와 동시에 쓰지 못하도록 한다.
        for name in self.clients:
            subprocess.run(['docker', 'rm', '--force', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def query(self, sql):
        command = self.command('mysql --connect-timeout=10 --batch --raw --skip-column-names --database="$MYSQL_DATABASE"')
        return run(command, input=(sql + '\n').encode()).decode().strip()

    def inspect(self):
        tables = self.query('SELECT TABLE_NAME, TABLE_TYPE, COALESCE(ENGINE, "") FROM information_schema.TABLES '
                            'WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME')
        names = []
        for row in tables.splitlines():
            name, kind, engine = row.split('\t')
            if kind != 'BASE TABLE' or engine != 'InnoDB':
                raise RuntimeError('현재 복제는 InnoDB 테이블만 지원합니다. 대상 변경 전 중단합니다.')
            names.append(name)
        objects = self.query('SELECT (SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()) '
                             '+ (SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE()) '
                             '+ (SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA=DATABASE())')
        if objects != '0':
            raise RuntimeError('트리거·루틴·이벤트가 있어 전체 복제를 중단합니다.')
        missing_pk = self.query("SELECT COUNT(*) FROM information_schema.TABLES t WHERE t.TABLE_SCHEMA=DATABASE() "
                                "AND NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS c "
                                "WHERE c.TABLE_SCHEMA=t.TABLE_SCHEMA AND c.TABLE_NAME=t.TABLE_NAME AND c.CONSTRAINT_TYPE='PRIMARY KEY')")
        if missing_pk != '0':
            raise RuntimeError('기본 키 없는 테이블은 결정적 자료 검증을 할 수 없어 중단합니다.')
        foreign = self.query('SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() '
                             'AND REFERENCED_TABLE_SCHEMA IS NOT NULL AND REFERENCED_TABLE_SCHEMA<>DATABASE()')
        if foreign != '0':
            raise RuntimeError('다른 스키마를 참조하는 외래 키가 있어 중단합니다.')
        return names

    def dump(self, path):
        self.inspect()
        args = ('mysqldump --lock-tables --quick --no-tablespaces --set-gtid-purged=OFF '
                '--column-statistics=0 --skip-comments --skip-dump-date --skip-add-locks '
                '--skip-disable-keys --hex-blob --order-by-primary --no-autocommit '
                '--skip-triggers "$MYSQL_DATABASE"')
        with Path(path).open('xb') as raw, gzip.GzipFile(fileobj=raw, mode='wb', mtime=0) as output:
            with subprocess.Popen(self.command(args), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
                shutil.copyfileobj(process.stdout, output)
                if process.wait() != 0:
                    raise RuntimeError('DB 전체 백업 실패. 대상 DB를 변경하지 않습니다.')
        return digest(path)

    def replace(self, path):
        # 사전 검사 후 대상에만 있는 테이블까지 제거한다. DROP DATABASE 권한은 필요 없다.
        names = self.inspect()
        drop = 'SET FOREIGN_KEY_CHECKS=0;\n' + ''.join('DROP TABLE ' + identifier(name) + ';\n' for name in names)
        command = self.command('mysql --connect-timeout=10 --binary-mode --database="$MYSQL_DATABASE"')
        # 오류에 자료 값이 포함될 수 있어 제한된 백업 폴더에만 저장한다.
        with Path(str(path) + '.restore-errors.log').open('ab') as errors, subprocess.Popen(
                command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=errors) as process:
            try:
                process.stdin.write(drop.encode())
                with gzip.open(path, 'rb') as source:
                    shutil.copyfileobj(source, process.stdin)
                process.stdin.close()
            except BrokenPipeError:
                pass
            if process.wait() != 0:
                raise RuntimeError('DB 복원 실패. 사전 백업 복구가 필요합니다.')

    def verify(self, snapshot, output):
        self.dump(output)
        if content_digest(output) != content_digest(snapshot):
            raise RuntimeError('스키마·전체 데이터의 SHA-256 대조가 일치하지 않습니다.')


@contextlib.contextmanager
def scratch_database(directory, version):
    """포트 공개 없는 일회성 DB. 현재 실제 두 서버 버전만 허용한다."""
    if version.startswith('8.0.46'):
        image = MYSQL80_IMAGE
    elif version.startswith('8.4.13'):
        image = CLIENT_IMAGE
    else:
        raise RuntimeError('복원 시험 이미지와 실제 DB 버전이 다릅니다. 이미지 갱신이 필요합니다.')
    name = 'jobis-restore-' + secrets.token_hex(6)
    root = Path(directory) / name
    root.mkdir(mode=0o700)
    password = secrets.token_urlsafe(32)
    server_env = root / 'server.env'
    server_env.write_text(f'MYSQL_ROOT_PASSWORD={password}\nMYSQL_ROOT_HOST=%\nMYSQL_DATABASE=restorecheck\n')
    client_env = root / 'client.env'
    client_env.write_text(f'MYSQL_HOST={name}\nMYSQL_PORT=24484\nMYSQL_DATABASE=restorecheck\nMYSQL_USER=root\n'
                          f'MYSQL_PASSWORD={password}\nMYSQL_DOCKER_NETWORK={name}\n')
    database = Database(client_env, scratch=True)
    try:
        run(['docker', 'network', 'create', '--internal', '--label', 'jobis.purpose=restore-test', name])
        run(['docker', 'run', '--detach', '--name', name, '--network', name, '--env-file', str(server_env),
             '--memory', '3g', '--cpus', '1', '--tmpfs', '/var/lib/mysql:rw,size=2g',
             '--label', 'jobis.purpose=restore-test', image, '--port=24484', '--mysqlx=OFF',
             '--innodb-buffer-pool-size=268435456'])
        for attempt in range(90):
            try:
                if database.query('SELECT 1') == '1':
                    break
            except RuntimeError:
                pass
            time.sleep(2)
        else:
            raise RuntimeError('일회성 복원 시험 DB 시작 실패')
        yield database
    finally:
        database.cancel_clients()
        subprocess.run(['docker', 'rm', '--force', '--volumes', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(['docker', 'network', 'rm', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        server_env.unlink(missing_ok=True)
        client_env.unlink(missing_ok=True)
        root.rmdir()


def rehearse(database, snapshot, directory, label):
    print('DB 복원 시험: ' + label, flush=True)
    with scratch_database(directory, database.query('SELECT VERSION()')) as scratch:
        scratch.replace(snapshot)
        scratch.verify(snapshot, Path(directory) / (label + '-verified.sql.gz'))
