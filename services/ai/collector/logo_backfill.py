"""지정한 누락 기업 전체를 순회하고 실제 파일 연결 기준으로 진척을 남긴다."""
import hashlib
import json
import time
from pathlib import Path

from . import company_logos as logos


class LogoBackfill:
    def __init__(self, names, *, collect=logos.run, batch_size=50, budget=90):
        from app.job_postings import clean_company
        if batch_size < 1 or budget <= 0:
            raise ValueError('배치 크기·시간 예산은 양수여야 함')
        unique = {}
        for name in names:
            if isinstance(name, str) and name.strip():
                unique.setdefault(logos.name_key(clean_company(name)), name)
        self.names = list(unique.values())
        self.collect = collect
        self.batch_size = batch_size
        self.budget = budget
        self.offset = 0
        self.rounds = 0
        self.input_hash = hashlib.sha256(json.dumps(self.names, ensure_ascii=False).encode()).hexdigest()
        self.restored = False

    def __call__(self, con, **options):
        # 사용자 화면 우선 작업과 한 번의 전체 순회를 함께 유지한다.
        if options.get('names'):
            return self.collect(con, **options)
        if not self.restored:
            self.restored = True
            try:
                previous = json.loads((logos.cache_dir(con) / 'backfill-progress.json').read_text(encoding='utf-8'))
                if previous.get('inputHash') == self.input_hash and previous.get('brandingVersion') == logos.BRANDING_DISCOVERY_VERSION and not previous.get('sweepComplete'):
                    self.offset = max(0, min(len(self.names), int(previous.get('sweptCompanies', 0))))
                    self.rounds = max(0, int(previous.get('rounds', 0)))
            except (OSError, ValueError, TypeError):
                pass
        if self.offset >= len(self.names):
            return self.collect(con, **options)
        batch = self.names[self.offset:self.offset + self.batch_size]
        before = [{'companyName': name} for name in batch]
        logos.attach(con, before)
        pending = [item['companyName'] for item in before if not item.get('logoUrl')]
        if pending:
            result = self.collect(con, names=pending, limit=self.batch_size, budget=self.budget)
        else:
            result = {'attempted': 0, 'stored': 0, 'failed': 0}
        items = [{'companyName': name} for name in batch]
        logos.attach(con, items)
        reports = [result, *(value for value in result.values() if isinstance(value, dict))]
        attempted = sum(report.get('attempted', 0) for report in reports)
        if not attempted or all(item.get('logoUrl') for item in items):
            self.offset += len(batch)
        self.rounds += 1
        snapshot = self.snapshot(con)
        directory = logos.cache_dir(con)
        directory.mkdir(parents=True, exist_ok=True)
        temporary = directory / 'backfill-progress.tmp'
        temporary.write_text(json.dumps(snapshot, ensure_ascii=False), encoding='utf-8')
        temporary.replace(directory / 'backfill-progress.json')
        print('[logo-backfill] ' + json.dumps({key: value for key, value in snapshot.items() if key != 'remainingCompanies'}, ensure_ascii=True), flush=True)
        result['backfillRemaining'] = self.offset < len(self.names)
        return result

    def snapshot(self, con):
        items = [{'companyName': name} for name in self.names]
        logos.attach(con, items)
        remaining = [item['companyName'] for item in items if not item.get('logoUrl')]
        sweep_complete = self.offset >= len(self.names)
        return {'checkedAt': time.time(), 'inputHash': self.input_hash,
                'brandingVersion': logos.BRANDING_DISCOVERY_VERSION, 'targetCompanies': len(self.names),
                'connectedCompanies': len(self.names) - len(remaining),
                'remainingCount': len(remaining), 'sweptCompanies': self.offset,
                'sweepComplete': sweep_complete, 'allResolved': not remaining,
                'rounds': self.rounds, 'remainingCompanies': remaining}


def from_file(path):
    value = json.loads(Path(path).read_text(encoding='utf-8'))
    if not isinstance(value, list) or not all(isinstance(name, str) for name in value):
        raise ValueError('기업명 문자열 배열 파일 필요')
    return LogoBackfill(value)
