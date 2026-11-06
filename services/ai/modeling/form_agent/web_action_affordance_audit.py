"""정답과 무관한 HTML/ARIA 행동 후보 확대를 오프라인으로 진단한다."""
import argparse
import json
import re
from collections import Counter
from pathlib import Path

from .mind2web_actions import Tree, compact_html, file_sha, rank_candidates, split_for

WIDGET_ROLES = {'button', 'checkbox', 'combobox', 'gridcell', 'link', 'listbox', 'menuitem',
                'menuitemcheckbox', 'menuitemradio', 'option', 'radio', 'scrollbar', 'searchbox',
                'slider', 'spinbutton', 'switch', 'tab', 'textbox', 'treeitem'}


def alternatives(html):
    base, base_map = compact_html(html)
    tree = Tree()
    tree.feed(html)
    nodes = {n['attrs']['backend_node_id']: n for n in tree.nodes if n['attrs'].get('backend_node_id')}

    def label(node):
        a = node['attrs']
        explicit = a.get('aria_label') or a.get('aria-label') or a.get('label') or a.get('title') or a.get('alt') or a.get('placeholder')
        if explicit:
            return explicit
        def content(n):
            if n['tag'] in {'script', 'style'}:
                return ''
            return n['text']+' '+' '.join(content(c) for c in n['children'])
        return re.sub(r'\s+', ' ', content(node)).strip()

    afforded, afforded_map = list(base), dict(base_map)
    inspectable, inspectable_map = list(base), dict(base_map)
    reasons = {}
    for node_id, node in nodes.items():
        if node_id in base_map:
            continue
        a, tag = node['attrs'], node['tag']
        if tag in {'script', 'style', 'text', 'head', 'meta', 'link', 'html', 'body'}:
            continue
        if (a.get('type') in {'password', 'hidden'} or 'hidden' in a or 'disabled' in a
                or a.get('aria_disabled') == 'true' or a.get('aria-disabled') == 'true'
                or a.get('aria_hidden') == 'true' or a.get('aria-hidden') == 'true'):
            continue
        name = label(node)
        if not name:
            continue
        role = a.get('role') or a.get('aria_role') or ''
        tab = a.get('tabindex', '')
        has_tab = bool(re.fullmatch(r'\d+', tab))
        signal = (role in WIDGET_ROLES or tag == 'label' and bool(a.get('for')) or has_tab
                  or a.get('is_clickable') == 'true' or a.get('contenteditable') == 'true'
                  or any(k in a for k in ('onclick', 'onmousedown', 'onkeydown'))
                  or bool(re.search(r'cursor\s*:\s*pointer', a.get('style', ''), re.IGNORECASE)))
        item = {'ref': 'x'+str(len(inspectable)), 'tag': tag, 'role': role, 'name': name[:90]}
        # 읽을 수 있는 영역은 검사 후보일 뿐 조작 가능하다는 증거로 취급하지 않는다.
        if len(name) <= 160 and tag in {'span', 'div', 'li', 'td', 'label', 'svg', 'img'} or signal:
            inspectable.append(item)
            inspectable_map[node_id] = item['ref']
            reasons[node_id] = 'readable_region_only'
            if signal:
                afforded.append(item)
                afforded_map[node_id] = item['ref']
                reasons[node_id] = 'html_aria_affordance'
    return {'base': (base, base_map), 'affordance': (afforded, afforded_map),
            'readable_region': (inspectable, inspectable_map)}, nodes, reasons


def evaluate(source, out):
    out.mkdir(parents=True, exist_ok=False)
    counts = {name: Counter() for name in ('base', 'affordance', 'readable_region')}
    missing_tags, missing_reasons = Counter(), Counter()
    rows = []
    for line in source.open(encoding='utf-8'):
        row = json.loads(line)
        if split_for(row['website']) != 'test':
            continue
        groups, nodes, reasons = alternatives(row['input']['observation']['html'])
        target = row['target']['node_id']
        if target not in groups['base'][1]:
            missing_tags[nodes.get(target, {}).get('tag', 'not_present')] += 1
            missing_reasons[reasons.get(target, 'no_generic_signal')] += 1
        current = {'id': row['action_uid'], 'website': row['website'], 'variants': {}}
        for name, (elements, mapping) in groups.items():
            ref = mapping.get(target)
            counts[name]['raw'] += 1
            counts[name]['observer_covered'] += int(ref is not None)
            counts[name]['elements_total'] += len(elements)
            current['variants'][name] = {'elements': len(elements), 'observer_covered': ref is not None}
            for limit in (32, 64, 96, 128):
                top = rank_candidates(elements, row['input']['goal'], row['input']['history'], limit=limit)
                covered = ref is not None and ref in {e['ref'] for e in top}
                counts[name]['top'+str(limit)] += int(covered)
                current['variants'][name]['top'+str(limit)] = covered
        rows.append(current)
    result = {'source_sha256': file_sha(source), 'official_test_used': False, 'model_runs': 0,
              'counts': {k: dict(v) for k, v in counts.items()}, 'missing_target_tags': dict(missing_tags),
              'missing_target_generic_signal': dict(missing_reasons),
              'sources': ['https://www.w3.org/TR/wai-aria-1.2/#widget_roles',
                          'https://github.com/OSU-NLP-Group/Mind2Web/blob/main/src/data_utils/dom_utils.py'],
              'limits': 'Static cleaned HTML omits many clickability/layout attributes. Readable regions are grounding candidates, not proof of interactive behavior. No site-specific or target-aware candidate rule.'}
    (out/'report.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    (out/'rows.jsonl').write_text(''.join(json.dumps(r)+'\n' for r in rows), encoding='utf-8')
    print(json.dumps(result))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    a = p.parse_args()
    evaluate(a.source, a.out)
