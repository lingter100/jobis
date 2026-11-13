"""Mind2Web 공식 train의 요소/행동 감독. 정답으로 관찰을 가지치기하지 않는다.

원문은 오프라인 파싱만 한다. 입력값 생성 감독·지원서 저장 성공 데이터가 아니다.
"""

import argparse
import hashlib
import json
import math
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path

from .web_actions import messages

REVISION = '17ece8eb89862368edc0cc806acee6fca5163474'
SENSITIVE = re.compile(r'[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|\b(?:password|passcode|credit card|social security)\b', re.IGNORECASE)
RISK = re.compile(r'\b(?:submit|purchase|checkout|pay now|delete|sign up|register|subscribe|accept all|consent|book now|confirm booking)\b', re.IGNORECASE)


def sha(value):
    return hashlib.sha256(value.encode()).hexdigest()


def file_sha(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for data in iter(lambda: stream.read(1024*1024), b''):
            h.update(data)
    return h.hexdigest()


class Tree(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = {'tag': 'root', 'attrs': {}, 'children': [], 'text': '', 'parent': None}
        self.stack = [self.root]
        self.nodes = []

    def handle_starttag(self, tag, attrs):
        parent = self.stack[-1]
        node = {'tag': tag, 'attrs': dict(attrs), 'children': [], 'text': '', 'parent': parent}
        parent['children'].append(node)
        self.nodes.append(node)
        if tag not in {'input', 'img', 'br', 'hr', 'meta', 'link', 'source', 'wbr'}:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1, 0, -1):
            if self.stack[i]['tag'] == tag:
                del self.stack[i:]
                break

    def handle_data(self, text):
        self.stack[-1]['text'] += text


def compact_html(html):
    """HTML만 받는다. 정답 노드나 pos_candidates는 전달하지 않는다."""
    tree = Tree()
    tree.feed(html)

    def text(node):
        return re.sub(r'\s+', ' ', node['text'] + ' ' + ' '.join(text(c) for c in node['children'])).strip()

    by_id = {n['attrs']['id']: n for n in tree.nodes if n['attrs'].get('id')}
    labels = {n['attrs']['for']: text(n) for n in tree.nodes if n['tag'] == 'label' and n['attrs'].get('for')}
    result, mapping = [], {}
    for node in tree.nodes:
        a, tag = node['attrs'], node['tag']
        # 공식 build_dom_tree는 aria-label을 aria_label로 직렬화한다.
        # 입력 상태도 HTML value/checked 대신 input_value/input_checked에 보관한다.
        def attr(key, attributes=a):
            return attributes.get(key, attributes.get(key.replace('-', '_'), ''))
        native = tag in {'a', 'button', 'input', 'textarea', 'select', 'option', 'summary'}
        role = a.get('role') or a.get('aria_role') or ''
        if (not a.get('backend_node_id') or tag in {'script', 'style'} or a.get('type') in {'hidden', 'password'}
                or 'hidden' in a or 'disabled' in a or attr('aria-hidden') == 'true' or attr('aria-disabled') == 'true'):
            continue
        if not (native or role in {'button', 'link', 'option', 'menuitem', 'tab', 'textbox', 'combobox', 'checkbox', 'radio'}
                or 'onclick' in a or a.get('tabindex') == '0'):
            continue
        name = (' '.join(text(by_id[i]) for i in attr('aria-labelledby').split() if i in by_id)
                or attr('aria-label') or a.get('label') or labels.get(a.get('id')) or a.get('placeholder') or a.get('title')
                or (text(node) if tag not in {'input', 'textarea'} else '') or a.get('name') or '')
        ref = 'e' + str(len(result))
        row = {'ref': ref, 'tag': tag, 'role': role, 'name': name[:90]}
        if a.get('type'):
            row['type'] = a['type']
        # 현재 상태 input_value를 우선하며 빈 문자열도 옛 기본 value와 구분한다.
        value = a.get('input_value', a.get('value', a.get('text_value') if tag in {'input', 'textarea'} else ''))
        if value:
            row['value'] = value[:70]
        if attr('aria-description'):
            row['description'] = attr('aria-description')[:120]
        if attr('aria-expanded'):
            row['expanded'] = attr('aria-expanded')
        if a.get('type') in {'checkbox', 'radio'} or role in {'checkbox', 'radio'}:
            row['checked'] = a.get('input_checked') == 'true' or 'checked' in a or attr('aria-checked') == 'true'
        if tag == 'option' or role == 'option':
            row['selected'] = a.get('option_selected') == 'true' or 'selected' in a or attr('aria-selected') == 'true'
        parent = node['parent']
        if parent and parent['text'].strip():
            row['context'] = re.sub(r'\s+', ' ', parent['text']).strip()[:80]
        result.append(row)
        mapping[str(a['backend_node_id'])] = ref
    return result, mapping


def split_for(website):
    bucket = int(sha('jobis-action-v1:' + website)[:8], 16) % 10
    return 'train' if bucket < 7 else 'dev' if bucket < 8 else 'test'


def rank_candidates(elements, goal, history, limit=32):
    """목표·직전 문맥에 대한 BM25 후보 검색. 정답은 인자로 받지 않는다."""
    tokens = lambda text: re.findall(r'[a-z0-9가-힣]+', text.lower())
    query = sorted(set(tokens(goal + ' ' + ' '.join(history[-2:]))))
    docs = [tokens(' '.join(str(v) for k, v in e.items() if k != 'ref')) for e in elements]
    frequency = Counter(t for doc in docs for t in set(doc))
    mean = sum(map(len, docs))/max(1, len(docs))
    scores = []
    for index, doc in enumerate(docs):
        counts = Counter(doc)
        score = sum(math.log(1+(len(docs)-frequency[t]+.5)/(frequency[t]+.5))*counts[t]*2.2/
                    (counts[t]+1.2*(.25+.75*len(doc)/max(1, mean))) for t in query if counts[t])
        scores.append((score, index))
    selected = {index for _, index in sorted(scores, key=lambda item: (-item[0], item[1]))[:limit]}
    return [e for i, e in enumerate(elements) if i in selected]


def convert(row, audit=None):
    if row['source_revision'] != REVISION or row['source_split'] != 'train':
        raise ValueError('SOURCE_NOT_FIXED_TRAIN')
    all_elements, mapping = compact_html(row['input']['observation']['html'])
    elements = rank_candidates(all_elements, row['input']['goal'], row['input']['history'])
    if audit is not None:
        target_ref = mapping.get(row['target']['node_id'])
        audit.update(observer_covered=target_ref is not None,
                     ranker_covered=target_ref is not None and target_ref in {e['ref'] for e in elements},
                     all_elements=all_elements, target_ref=target_ref)
    # 관찰을 먼저 고정한다. 정답을 넣기 위한 잘라내기·재배열은 하지 않는다.
    observation = {'goal': row['input']['goal'], 'history': row['input']['history'][-4:], 'elements': elements}
    encoded = json.dumps(observation, ensure_ascii=False)
    if not elements or len(elements) > 64 or len(encoded) > 10000:
        return None, 'observation_budget'
    if SENSITIVE.search(encoded):
        return None, 'sensitive_content'
    target = row['target']
    ref = mapping.get(target['node_id'])
    if ref is None or ref not in {e['ref'] for e in elements}:
        return None, 'target_not_executable'
    chosen = next(e for e in elements if e['ref'] == ref)
    action = {'CLICK': 'click', 'TYPE': 'fill', 'SELECT': 'select'}[target['operation']]
    if action == 'click' and RISK.search(chosen['name']):
        return None, 'external_write_action'
    result = {'id': row['action_uid'], 'task_id': row['task_id'], 'website': row['website'],
              'split': split_for(row['website']), 'observation': observation,
              'messages': messages(observation), 'gold': {'action': action, 'element_ref': ref},
              'source': 'osunlp/Mind2Web', 'source_revision': REVISION,
              'verification': 'source_annotation_only'}
    result['completion'] = json.dumps(result['gold'], separators=(',', ':'))
    result['input_sha256'] = sha(json.dumps(result['messages'], ensure_ascii=False, sort_keys=True))
    return result, None


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    a = p.parse_args()
    report = json.loads((a.source/'report.json').read_text())
    original = a.source/'quarantine.jsonl'
    if file_sha(original) != report['output_sha256']:
        raise ValueError('SOURCE_HASH_MISMATCH')
    a.out.mkdir(parents=True, exist_ok=False)
    pools = {s: [] for s in ('train', 'dev', 'test')}
    rejects = Counter()
    coverage = {s: Counter() for s in pools}
    with (a.out/'candidate-cache.test.jsonl').open('x', encoding='utf-8') as cache:
        for line in original.open(encoding='utf-8'):
            raw = json.loads(line)
            split, audit = split_for(raw['website']), {}
            value, error = convert(raw, audit)
            coverage[split]['source_rows'] += 1
            coverage[split]['observer_covered'] += int(audit['observer_covered'])
            coverage[split]['ranker_covered'] += int(audit['ranker_covered'])
            coverage[split]['eligible'] += int(value is not None)
            if split == 'test':
                cache.write(json.dumps({'id': raw['action_uid'], 'website': raw['website'],
                    'goal': raw['input']['goal'], 'history': raw['input']['history'][-4:],
                    'elements': audit['all_elements'], 'gold_ref_for_audit_only': audit['target_ref'],
                    'gold_operation_for_audit_only': raw['target']['operation'], 'exclusion_reason': error,
                    'source_sha256': report['output_sha256']}, ensure_ascii=False)+'\n')
            if error:
                rejects[error] += 1
                coverage[split]['excluded:'+error] += 1
            else:
                pools[value['split']].append(value)
    result = {'source_sha256': report['output_sha256'], 'source_revision': REVISION,
              'license': 'CC-BY-4.0', 'attribution': 'Deng et al., Mind2Web (2023), https://huggingface.co/datasets/osunlp/Mind2Web',
              'official_test_used': False, 'split_unit': 'website', 'rejects': dict(rejects), 'splits': {},
              'coverage': {k: dict(v) for k, v in coverage.items()},
              'conversion_code_sha256': file_sha(Path(__file__)),
              'candidate_cache_sha256': file_sha(a.out/'candidate-cache.test.jsonl'),
              'source_format_reference': 'https://github.com/OSU-NLP-Group/Mind2Web/blob/main/src/data_utils/dom_utils.py'}
    for split, rows in pools.items():
        limit = {'train': 1000, 'dev': 100, 'test': 160}[split]
        rows.sort(key=lambda r: sha(r['id']))
        # 행동 종류별 교대 선택. 정답 요소나 모델 출력은 선별에 사용하지 않는다.
        buckets = {op: [r for r in rows if r['gold']['action'] == op] for op in ['click', 'fill', 'select', 'check']}
        selected = []
        while len(selected) < limit and any(buckets.values()):
            for bucket in buckets.values():
                if bucket and len(selected) < limit:
                    selected.append(bucket.pop())
        path = a.out/(split+'.jsonl')
        path.write_text(''.join(json.dumps(r, ensure_ascii=False)+'\n' for r in selected), encoding='utf-8')
        result['splits'][split] = {'eligible': len(rows), 'selected': len(selected), 'sha256': file_sha(path),
            'websites': sorted({r['website'] for r in selected}), 'operations': dict(Counter(r['gold']['action'] for r in selected))}
    (a.out/'report.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
