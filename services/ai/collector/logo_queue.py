"""신규 기업 로고 작업을 수집 DB에 보관한다. 화면 방문·프로세스 수명과 분리한다."""
import json
import time

PREFIX = 'company_logo_queue:'


def enqueue(con, name, *, clock=time.time):
    """호출자의 공고 저장 트랜잭션에 참여하며 중복 공고가 재시도 간격을 초기화하지 않는다."""
    from app.job_postings import clean_company

    from .company_logos import name_key

    if not isinstance(name, str) or not name.strip():
        return False
    name = clean_company(name)
    key = name_key(name)
    if len(key) < 2:
        return False
    # 일부 읽기 전용·이전 시험 DB에는 state 표가 없다. 실제 수집 DB는 db.SCHEMA로 생성한다.
    if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='state'").fetchone():
        return False
    now = clock()
    value = {'name': name, 'status': 'pending', 'attempts': 0,
             'createdAt': now, 'nextAttempt': now, 'reason': 'new_company'}
    previous = con.execute('SELECT value FROM state WHERE key=?', (PREFIX + key,)).fetchone()
    if previous:
        try:
            if json.loads(previous[0]).get('status') != 'ready':
                return False
        except (ValueError, AttributeError):
            return False
        # 같은 기업의 다음 공고도 파일 존재·기업 근거를 재검증한다. 확보 파일이면 외부 조회는 없다.
        con.execute('UPDATE state SET value=? WHERE key=?', (json.dumps(value, ensure_ascii=False), PREFIX + key))
        return True
    cursor = con.execute('INSERT INTO state(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING',
                         (PREFIX + key, json.dumps(value, ensure_ascii=False)))
    return bool(cursor.rowcount)


def due(con, *, limit=20, clock=time.time):
    """최초 처리 기업을 재시도보다 우선하고 같은 등급은 먼저 들어온 순서로 처리한다."""
    if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='state'").fetchone():
        return []
    now = clock()
    values = []
    for key, raw in con.execute('SELECT key,value FROM state WHERE key>=? AND key<?', (PREFIX, PREFIX + '\uffff')):
        try:
            value = json.loads(raw)
            if value['status'] in {'pending', 'retry'} and value['nextAttempt'] <= now:
                values.append((key, value))
        except (ValueError, TypeError, KeyError):
            continue
    values.sort(key=lambda row: (row[1]['status'] != 'pending', row[1]['nextAttempt'], row[0]))
    return values[:limit]


def process(con, *, collect, limit=20, budget=15, clock=time.time):
    """실제 검증 파일이 연결된 경우만 완료한다. 실패·중단은 재시작 후 다시 처리한다."""
    from . import company_logos as logos

    jobs = due(con, limit=limit, clock=clock)
    report = {'queued': len(jobs), 'processed': 0, 'connected': 0, 'reused': 0, 'retry': 0}
    if not jobs:
        return report
    items = [{'companyName': value['name']} for _, value in jobs]
    logos.attach(con, items)
    started = clock()
    for (key, value), item in zip(jobs, items, strict=True):
        remaining = budget - (clock() - started)
        if remaining <= 0:
            break  # 예산 때문에 읽지 못한 기업은 실패로 세거나 재시도 시각을 미루지 않는다.
        reason = 'source_unavailable'
        if item.get('logoUrl'):
            report['reused'] += 1
        else:
            try:
                collect(con, names=[item['companyName']], limit=1, budget=remaining)
            except Exception:  # noqa: BLE001 - 개별 로고 실패와 다음 기업 처리를 분리한다.
                reason = 'worker_error'
            logos.attach(con, [item])
        now = clock()
        report['processed'] += 1
        connected = bool(item.get('logoUrl'))
        value['updatedAt'] = now
        if connected:
            value.update(status='ready', reason='verified_file', nextAttempt=now)
            report['connected'] += 1
        else:
            attempts = value.get('attempts', 0) + 1
            # 원문 수집기의 1시간 오류 간격보다 짧게 반복하지 않는다. 장기 실패는 하루 상한.
            delay = min(86400, 3600 * 2 ** min(attempts - 1, 5))
            value.update(status='retry', attempts=attempts, reason=reason, nextAttempt=now + delay)
            report['retry'] += 1
        con.execute('UPDATE state SET value=? WHERE key=?', (json.dumps(value, ensure_ascii=False), key))
    con.commit()
    return report
