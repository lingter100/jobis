"""기존 중앙 분석 SQL의 팀 모델 결과를 검증해 공고 표로 읽는다. 추론·작업 등록 없음."""

import asyncio
import hashlib
import ipaddress
import re
import sqlite3
from contextlib import closing
from pathlib import Path
from urllib.parse import unquote, urlparse

from fastapi import APIRouter, HTTPException, Request

from app import analysis_lookup
from app.ai import central_analysis, posting_table
from app.ai.posting_source import DocumentError, inspect_input, raw_object
from app.ai.v3_payload import InvalidOutput

router = APIRouter(prefix='/api/v1/posting-formats')


class FormatService:
    def __init__(self, database: Path):
        self.database = Path(database)

    def source(self, row_id):
        with closing(sqlite3.connect(self.database.resolve().as_uri() + '?mode=ro', uri=True)) as con:
            con.row_factory = sqlite3.Row
            row = con.execute('SELECT p.id,p.source,p.source_id,p.url,p.raw,COALESCE(d.html,\'\') AS html '
                              'FROM postings p LEFT JOIN posting_details d ON d.posting_id=p.id '
                              'WHERE p.id=?', (row_id,)).fetchone()
        if row is None:
            raise HTTPException(404, '저장된 공고가 없습니다.')
        return {**dict(row), 'raw': row['raw'] or '{}', 'url': row['url'] or ''}

    def analysis(self, job):
        # GPU 작업자가 넣은 개발 DB 분석을 먼저, 없으면 중앙 분석을 읽는다 (ADR-0148)
        with closing(sqlite3.connect(self.database.resolve().as_uri() + '?mode=ro', uri=True)) as con:
            local = analysis_lookup.local_results(con, [job])
        return analysis_lookup.read(local, [job])[job['id']]

    def status(self, row_id):
        try:
            job = self.source(row_id)
            info = inspect_input(job['html'], raw_object(job['raw']), job['source'], job['url'])
        except DocumentError:
            return {'status': 'unavailable', 'message': '표로 표시할 수 있는 저장된 공고 내용이 없습니다.'}
        except sqlite3.Error:
            raise HTTPException(503, '공고 저장소를 조회하지 못했습니다.') from None
        kind = info['type']
        if kind == 'image':
            # 이미지 공고는 저장된 원문의 이미지 주소만 표시한다. 모델 분석 결과를 섞지 않는다.
            assets = [{'id': hashlib.sha256(url.encode()).hexdigest(), 'url': url}
                      for url in info['images'] if safe_image_url(url)]
            if not assets:
                return {'status': 'unavailable', 'inputType': kind, 'message': '표시할 공개 원본 이미지가 없습니다.'}
            return {'status': 'ready', 'inputType': kind, 'result': {
                'inputType': kind, 'fields': [], 'blocks': [], 'positions': [], 'warnings': [],
                'images': assets, 'displaySource': 'source_image', 'modelCalls': 0}}
        try:
            analysis = self.analysis(job)
        except (central_analysis.AnalysisUnavailable, sqlite3.Error):
            raise HTTPException(503, '저장된 분석 결과를 조회하지 못했습니다. 잠시 후 다시 조회해 주세요.') from None
        metadata = {key: analysis.get(key) for key in (
            'status', 'model', 'run', 'lookupState', 'inputMatchesPosting', 'inputMode',
            'promptVersion', 'postprocessVersion', 'analyzedAt')}
        metadata.update(inputSnapshotVerified=False, publicationAllowed=False)
        result = None
        status = 'pending' if analysis['status'] == 'pending' else 'error'
        if analysis['status'] == 'ok':
            try:
                result = posting_table.project(job, analysis)
                status = 'ready'
            except (InvalidOutput, ValueError, TypeError, KeyError):
                metadata.update(status='failed', lookupState='invalid_table_analysis')
        elif analysis['status'] == 'pending' and kind == 'structured':
            # 구조화 원문은 읽을 수 있지만 팀 모델 분석이 완료됐다는 뜻은 아니다.
            result = posting_table.project_structured(job)
        if result is not None:
            result['analysis'] = {**result.get('analysis', {}), **metadata}
            result['analysisSource'] = 'central_mysql'
            result['modelCalls'] = 0
        return {'status': status, 'inputType': kind, 'result': result, 'analysis': metadata,
                'message': '저장된 분석 결과가 아직 없습니다.' if status == 'pending'
                else '저장된 분석 결과를 표로 표시할 수 없습니다.' if status == 'error' else None}


def safe_image_url(url):
    try:
        parsed = urlparse(url)
        if (parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username or parsed.password
                or parsed.port not in {None, 80, 443}):
            return False
        hostname = unquote(parsed.hostname).encode('idna').decode('ascii').rstrip('.').lower()
        if hostname in {'localhost', 'localhost.localdomain'}:
            return False
        try:
            return ipaddress.ip_address(hostname).is_global
        except ValueError:
            # 브라우저가 짧은/8진/16진 IPv4로 재해석하는 호스트도 차단한다.
            tail = hostname.rsplit('.', 1)[-1]
            if tail.isdigit() or tail.startswith('0x') or not re.fullmatch(r'[a-z0-9.-]+', hostname):
                return False
            return '.' in hostname and not hostname.endswith(('.localhost', '.local', '.internal'))
    except (ValueError, UnicodeError):
        return False


def service(request):
    instance = getattr(request.app.state, 'posting_formats', None)
    if instance is None:
        raise HTTPException(404, '공고 표 조회가 활성화되지 않았습니다.')
    return instance


@router.get('/{row_id}')
async def status(row_id: int, request: Request):
    return await asyncio.to_thread(service(request).status, row_id)
