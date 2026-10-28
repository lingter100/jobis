# EXP-0033: 학습 세트에서 출처·모드 비율대로 200건을 골라 검수 정답 작성용 묶음을 만든다(평가 세트와 겹치지 않음).
# EXP-0044: python pack_train_gold.py 300 20261028 train_gold_300 handoff/train_gold_200/sample.jsonl  (건수·시드·이름·뺄 표본)
import json, random, shutil, zipfile, sys
from collections import defaultdict
from pathlib import Path
sys.path.insert(0, '.')
import extract_v32
V1 = Path('data/training/posting_extract/v1')
train = [json.loads(l) for l in (V1/'manifest_train.jsonl').read_text(encoding='utf-8').split('\n') if l.strip()]
ev = {json.loads(l)['id'] for l in (V1/'manifest_eval.jsonl').read_text(encoding='utf-8').split('\n') if l.strip()}
N, SEED, NAME = (int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]) if len(sys.argv) > 3 else (200, 20261026, 'train_gold_200')
used = {json.loads(l)['id'] for f in sys.argv[4:] for l in Path(f).read_text(encoding='utf-8').split('\n') if l.strip()}
train = [t for t in train if t['id'] not in ev and t['id'] not in used]
rng = random.Random(SEED)
groups = defaultdict(list)
for t in train:
    groups[(t['source'], 'image' if t.get('tiles') else 'text')].append(t)
pick = []
for k, g in sorted(groups.items()):
    rng.shuffle(g)
    pick += g[:max(1, round(N * len(g) / len(train)))]
rng.shuffle(pick); pick = pick[:N]
out = Path('handoff') / NAME; shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True)
rows = []
for n, it in enumerate(pick):
    d = out / f'{n:03d}_{it["id"]}'; d.mkdir()
    p = extract_v32.prepare(it)
    mode = 'image' if it.get('tiles') else 'text'
    body = [f'[출처] {it["source"]}', f'[모드] {mode}', '', p.get('text') or '']
    if it.get('tiles'):
        body.insert(3, f'[이미지 {len(it["tiles"])}장: tile_01.. 순서대로 위→아래. 아래 텍스트는 함께 저장된 화면 텍스트이며 이미지와 다르면 이미지를 따른다]')
        for i, t in enumerate(it['tiles'], 1):
            shutil.copy(V1 / t, d / f'tile_{i:02d}{Path(t).suffix}')
    (d / 'input.txt').write_text('\n'.join(body), encoding='utf-8')
    rows.append({'n': n, 'id': it['id'], 'source': it['source'], 'mode': mode, 'tiles': len(it.get('tiles') or [])})
(out / 'sample.jsonl').write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows), encoding='utf-8')
z = Path('handoff') / f'{NAME}.zip'
with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as f:
    for p in out.rglob('*'):
        f.write(p, p.relative_to(out.parent))
from collections import Counter
print(len(rows), Counter(r['mode'] for r in rows), Counter(r['source'] for r in rows).most_common(8), z.stat().st_size)
