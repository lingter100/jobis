"""원문을 대조한 개별 직무의 기업 접수 주소. 기업 전체 주소를 덮어쓰지 않는다."""
import json
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit


@lru_cache(maxsize=1)
def records():
    return {row['positionId']:row for row in json.loads(Path(__file__).with_name('reviewed_application_links.json').read_text(encoding='utf-8'))}


def reviewed_url(position_id, company_name, current):
    row=records().get(position_id)
    if not row or row['companyName']!=company_name:
        return current
    parsed=urlsplit(current or '')
    if parsed.hostname not in {'www.work24.go.kr','job.alio.go.kr','www.catch.co.kr'}:
        return current
    return row['applyUrl']


def apply_reviewed_links(item):
    for position in item.get('positions',[]):
        position['applyUrl']=reviewed_url(position['id'],item['companyName'],position.get('applyUrl',''))
        row=records().get(position['id'],{})
        if row.get('companyName')==item['companyName'] and position.get('applyUrl')==row.get('applyUrl') and not position.get('applicationLinkStatus'):
            position['applicationLinkStatus']='closed' if row.get('applicationClosed') else 'resolved'
        if row.get('companyName')==item['companyName'] and row.get('applicationClosed'):
            position['applicationClosed']=True
    if item.get('positions'):
        item['applyUrl']=item['positions'][0].get('applyUrl',item.get('applyUrl',''))
    return item


def reviewed_closed(position_id, company_name):
    row=records().get(position_id,{})
    return bool(row.get('companyName')==company_name and row.get('applicationClosed'))
