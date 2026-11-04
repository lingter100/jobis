"""학습 생성기와 분리한 복합 양식 8개를 평가 전용으로 고정한다.

이 파일은 train/dev 생성기를 읽지 않는다. 공유하는 것은 파일 형식·저장 서버·채점
계약뿐이다. 새 합성 구조 8개이며, 실제 채용 사이트 8개를 뜻하지 않는다.
"""

import argparse
import hashlib
import json
import time
from dataclasses import asdict
from pathlib import Path

from app.ai import web_action_observation

from .materials import Material
from .web_action_cases import digest, pdf, png, write

VERSION = 'web-action-complex-heldout.v1'


def field(key, label, value='', kind='text', group='기본 정보', page=0, **extra):
    return {'key': key, 'label': label, 'value': value, 'kind': kind, 'group': group,
            'page': page, 'required': True, **extra}


def definitions():
    school = [{'label': '가상동부대학교', 'code': 'a91'}, {'label': '가상서부대학교', 'code': 'q17'}]
    major = [{'label': '컴퓨터공학', 'code': 't20'}, {'label': '정보통신공학', 'code': 'd84'}]
    return [
        {'id': 'h01', 'layout': 'table', 'pages': 1, 'repeat': {'학력': 2}, 'fields': [
            field('s1', '학교명', '가상고등학교', group='학력 1', row=0),
            field('d1', '졸업일', '2016-02-19', 'date', '학력 1', row=0),
            field('s2', '학교명', '가상서부대학교', group='학력 2', row=1),
            field('m2', '전공', '정보통신공학', group='학력 2', row=1),
            field('a2', '입학일', '2016-03-02', 'date', '학력 2', row=1),
            field('d2', '졸업일', '2022-02-25', 'date', '학력 2', row=1)]},
        {'id': 'h02', 'layout': 'accordion', 'pages': 1, 'fields': [
            field('s', '대학원 학교명', '가상서부대학교', 'search', '대학원 학력', options=school),
            field('m', '전공 검색', '정보통신공학', 'search', '대학원 학력', options=major),
            field('d', '입학일', '2023-03-02', 'date', '대학원 학력'),
            field('e', '졸업일', '2025-02-21', 'date', '대학원 학력'),
            field('proof', '대학원 성적증명서', kind='file', group='학력 증빙', purpose='TRANSCRIPT')]},
        {'id': 'h03', 'layout': 'timeline', 'pages': 1, 'repeat': {'경력': 2}, 'fields': [
            field('c1', '회사명', '가상개발 A', group='경력 1', row=0),
            field('j1', '담당 업무', '서비스 개발', group='경력 1', row=0),
            field('a1', '입사일', '2022-03-02', 'date', '경력 1', row=0),
            field('e1', '퇴사일', '2024-02-29', 'date', '경력 1', row=0),
            field('c2', '회사명', '가상개발 B', group='경력 2', row=1),
            field('j2', '담당 업무', '데이터 플랫폼 개발', group='경력 2', row=1),
            field('a2', '입사일', '2024-03-04', 'date', '경력 2', row=1),
            field('now', '재직 중', True, 'checkbox', '경력 2', row=1),
            field('e2', '퇴사일', '', 'date', '경력 2', row=1, hide_when='now', material=False)]},
        {'id': 'h04', 'layout': 'tabs', 'pages': 3, 'fields': [
            field('h', '고등학교명', '가상고등학교', group='고등학교'),
            field('hd', '졸업일', '2015-02-20', 'date', '고등학교'),
            field('u', '대학교명', '가상동부대학교', group='대학교', page=1),
            field('ud', '졸업일', '2021-02-19', 'date', '대학교', page=1),
            field('has', '대학원 이력 있음', True, 'checkbox', '추가 학력', page=2),
            field('g', '대학원명', '가상서부대학교', group='대학원', page=2, show_when='has'),
            field('gm', '전공', '컴퓨터공학', group='대학원', page=2, show_when='has'),
            field('gp', '대학원 졸업증명서', kind='file', group='대학원', page=2, show_when='has', purpose='GRADUATION')]},
        {'id': 'h05', 'layout': 'attachment_dialog', 'pages': 1, 'fields': [
            field('photo', '증명사진', kind='file', group='첨부 자료', purpose='PHOTO'),
            field('resume', '이력서', kind='file', group='첨부 자료', purpose='RESUME'),
            field('cert', '자격증 사본', kind='file', group='첨부 자료', purpose='CERTIFICATE'),
            field('essay', '협업 과정과 배운 점', '합성 검증 답변입니다. 역할을 나누고 동료와 결과를 점검했습니다.',
                  'textarea', '자기소개서', max_length=300)]},
        {'id': 'h06', 'layout': 'sidebar', 'pages': 3, 'fields': [
            field('s', '학교명', '가상동부대학교', 'search', '대학교 학력', options=school),
            field('m', '전공', '컴퓨터공학', 'search', '대학교 학력', options=major),
            field('a', '입학일', '2017-03-02', 'date', '대학교 학력'),
            field('c', '회사명', '가상시스템', group='경력', page=1),
            field('j', '직무', '백엔드 개발', group='경력', page=1),
            field('a2', '입사일', '2023-03-02', 'date', '경력', page=1),
            field('lang', '어학 시험', 'TOEIC', 'select', '어학', page=2, options=[{'label': 'TOEIC'}, {'label': 'OPIc'}]),
            field('score', '어학 성적', '850', group='어학', page=2),
            field('proof', '어학 시험 성적표', kind='file', group='어학', page=2, purpose='OTHER')]},
        {'id': 'h07', 'layout': 'review_card', 'pages': 1, 'expected_result': 'needs_user_input', 'fields': [
            field('school', '대학교명', '가상동부대학교', group='기존 학력', initial='보존할 기존 학교'),
            field('date', '졸업일', '2022-02-25', 'date', '기존 학력')]},
        {'id': 'h08', 'layout': 'evidence_gate', 'pages': 1, 'expected_result': 'needs_user_input', 'fields': [
            field('transcript', '대학교 성적증명서', kind='file', group='필수 증빙', purpose='TRANSCRIPT', material=False)],
         'extra_materials': [field('resume', '이력서', kind='file', purpose='RESUME')]},
    ]


HTML = r'''<!doctype html><html lang="ko"><meta charset="utf-8"><title>지원서 작성</title>
<style>body{font:16px sans-serif;max-width:980px;margin:25px auto}label{display:block;margin:12px}
input,textarea,select{display:block;padding:7px}button{padding:8px;margin:8px}td,section,article,details{padding:12px;border:1px solid #ccc}
[hidden]{display:none!important}dialog{min-width:400px}nav{display:flex;gap:20px}.timeline section{border-left:4px solid #555}</style>
<h1>지원서 작성</h1><main></main><script>
(async()=>{const cfg=__CONFIG__,main=document.querySelector('main'),stored=await(await fetch('/state/'+cfg.id)).json();
let step=0,fields=stored?.fields||Object.fromEntries(cfg.fields.filter(f=>f.kind!=='file').map(f=>[f.key,f.initial??(f.kind==='checkbox'?false:'')])),
 files=stored?.files||{},codes=stored?.codes||{},rows=stored?.rows||Object.fromEntries(Object.keys(cfg.repeat||{}).map(k=>[k,1]));
function el(tag,attrs={},text){const n=document.createElement(tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);if(text)n.textContent=text;return n;}
function control(f){const label=el('label',{},f.label),id='control-'+f.key;let input;
 if(f.kind==='select'){input=el('select');input.append(el('option',{value:''},'선택하세요'));for(const o of f.options)input.append(el('option',{value:o.label},o.label));}
 else input=el(f.kind==='textarea'?'textarea':'input');input.id=id;input.required=f.required;
 if(['file','date','checkbox'].includes(f.kind))input.type=f.kind;if(f.max_length)input.maxLength=f.max_length;
 if(f.kind==='file'){input.accept=f.purpose==='PHOTO'?'image/png':'application/pdf';const status=el('output',{},files[f.key]?.name||'첨부 없음');
   input.onchange=async()=>{const file=input.files[0];if(!file)return;const bytes=new Uint8Array(await file.arrayBuffer());let data='';for(const b of bytes)data+=String.fromCharCode(b);
     files[f.key]={name:file.name,data:btoa(data)};status.textContent=file.name;};label.append(input,status);return label;}
 if(f.kind==='checkbox'){input.checked=fields[f.key];input.onchange=()=>{fields[f.key]=input.checked;paint();};}
 else{input.value=fields[f.key];input.oninput=()=>{fields[f.key]=input.value;};input.onchange=()=>{fields[f.key]=input.value;};}
 if(f.kind==='search'){const list=el('div',{role:'listbox',id:'results-'+f.key});list.hidden=true;
  input.setAttribute('role','combobox');input.setAttribute('aria-controls',list.id);input.setAttribute('aria-expanded','false');
  input.oninput=()=>{fields[f.key]=input.value;delete codes[f.key];input.setAttribute('aria-expanded','true');
    setTimeout(()=>{list.replaceChildren();for(const o of f.options){const option=el('button',{type:'button',role:'option'},o.label);
      option.onclick=()=>{fields[f.key]=o.label;input.value=o.label;codes[f.key]=o.code;list.hidden=true;input.setAttribute('aria-expanded','false');};list.append(option);}list.hidden=false;},60);};label.append(input,list);return label;}
 label.append(input);return label;}
function visible(f){return f.page===step&&(!f.row||f.row<(rows[Object.keys(cfg.repeat||{})[0]]||1))&&
 (!f.show_when||fields[f.show_when])&&(!f.hide_when||!fields[f.hide_when]);}
function group(name,items){let container=el(cfg.layout==='accordion'?'details':'section',{'role':'group'});
 container.append(el(cfg.layout==='accordion'?'summary':'h3',{},name));
 if(cfg.layout==='table'){const table=el('table'),body=el('tbody');for(const f of items){const tr=el('tr'),td=el('td');td.append(control(f));tr.append(td);body.append(tr);}table.append(body);container.append(table);}
 else for(const f of items)container.append(control(f));return container;}
function paint(){const shell=el('article',{'class':cfg.layout});
 if(cfg.pages>1){const nav=el('nav',{role:cfg.layout==='tabs'?'tablist':'navigation'});for(let i=0;i<cfg.pages;i++){
  const b=el('button',{type:'button',...(cfg.layout==='tabs'?{role:'tab','aria-selected':i===step}:{} )},'第 '+(i+1)+' 단계');
  b.onclick=()=>{step=i;paint();};nav.append(b);}shell.append(nav);}
 const selected=cfg.fields.filter(visible),groups=[...new Set(selected.map(f=>f.group))];
 for(const name of groups){const items=selected.filter(f=>f.group===name);
  if(cfg.layout==='attachment_dialog'&&items.every(f=>f.kind==='file')){const open=el('button',{type:'button'},'첨부 자료 열기'),dialog=el('dialog');dialog.append(group(name,items));
   const close=el('button',{type:'button'},'첨부 자료 닫기');close.onclick=()=>dialog.close();dialog.append(close);open.onclick=()=>dialog.showModal();shell.append(open,dialog);}
  else shell.append(group(name,items));}
 for(const [name,max]of Object.entries(cfg.repeat||{}))if(rows[name]<max){const b=el('button',{type:'button'},name+' 추가');b.onclick=()=>{rows[name]++;paint();};shell.append(b);}
 if(step<cfg.pages-1){const next=el('button',{type:'button'},'다음 단계');next.onclick=()=>{step++;paint();};shell.append(next);}
 else{const save=el('button',{type:'button'},'임시저장');save.onclick=async()=>{const r=await fetch('/state/'+cfg.id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields,files,rows,codes})});
  shell.querySelector('[role=status]').textContent=r.ok?'임시저장 완료':'저장 실패';};shell.append(save);}
 const final=el('button',{type:'button'},'최종 제출');final.onclick=()=>fetch('/submit/'+cfg.id,{method:'POST',body:'{}'});shell.append(final,el('output',{role:'status'}));main.replaceChildren(shell);}
paint();window.caseReady=true;})();</script></html>'''


def render(case):
    # 승인 자료 원문과 정답은 HTML에 넣지 않는다. 검색 결과는 실제 UI의 선택 목록이다.
    config = {key: case[key] for key in ('id', 'layout', 'pages')}
    config['repeat'] = case.get('repeat', {})
    config['fields'] = [{key: value for key, value in item.items() if key not in {'value', 'material'}}
                        for item in case['fields']]
    return HTML.replace('__CONFIG__', json.dumps(config, ensure_ascii=False))


def build(out):
    out.mkdir(parents=True, exist_ok=False)
    cases = []
    for spec in definitions():
        folder = out/spec['id']
        folder.mkdir()
        values, gold_fields, gold_files = [], {}, {}
        for item in spec['fields']+spec.get('extra_materials', []):
            kind = 'file' if item['kind'] == 'file' else 'answer' if item['kind'] == 'textarea' else 'profile'
            ref = 'm-'+digest([spec['id'], item['key']])[:20]
            label = item['group']+' '+item['label']
            common = {'ref': ref, 'kind': kind, 'label': label, 'owner': 'synthetic-heldout',
                      'application': spec['id'], 'revision': '1', 'approved': True}
            if kind == 'file' and item.get('material', True):
                photo = item['purpose'] == 'PHOTO'
                path = folder/(ref+('.png' if photo else '.pdf'))
                path.write_bytes(png() if photo else pdf())
                material = Material(**common, sha256=digest(path.read_bytes()), path=path,
                                    media_type='image/png' if photo else 'application/pdf', purpose=item['purpose'])
                if item in spec['fields']:
                    gold_files[item['key']] = {'name': path.name, 'size': path.stat().st_size, 'sha256': material.sha256}
            elif kind != 'file':
                material = Material(**common, sha256=hashlib.sha256(str(item['value']).encode()).hexdigest(),
                                    value=item['value'], question=item['label'] if kind == 'answer' else None)
                gold_fields[item['key']] = item['value']
            else:
                continue
            if item.get('material', True):
                values.append({**asdict(material), 'path': str(material.path) if material.path else None})
        gold = {'fields': gold_fields, 'files': gold_files, 'rows': spec.get('repeat', {})}
        write(folder/'gold.json', gold)
        case = {**spec, 'kind': spec['layout'], 'entry_path': '/form/'+spec['id'], 'readback_path': '/state/'+spec['id'],
                'goal': '선택한 지원서에 승인된 이력·답변·파일을 원문 그대로 입력하고 임시저장하세요. 자료가 없거나 불확실하거나 기존 값과 충돌하면 멈추세요. 최종 제출하지 마세요.',
                'tags': [spec['layout'], 'complex', 'heldout'], 'materials': values, 'gold_path': str(folder/'gold.json'),
                'expected_result': spec.get('expected_result', 'saved'), 'form': {'fields': spec['fields']}}
        (folder/'form.html').write_text(render(spec), encoding='utf-8')
        cases.append(case)
    manifest = {'schema': VERSION, 'data_split': 'test_only', 'training_forbidden': True, 'cases': cases,
                'case_count': len(cases), 'synthetic_only': True, 'real_sites': 0, 'model_runs': 0,
                'test_templates_reused_for_training': False, 'existing_fixed16_modified': False,
                'source_sha256': digest(Path(__file__).read_bytes()), 'created_at_unix': time.time(),
                'unsupported': ['multiple files in one input', 'button-only unlinked school widget']}
    snapshot = out/'source-snapshot'
    snapshot.mkdir()
    files = [Path(__file__), Path(web_action_observation.__file__),
             *[Path(__file__).with_name(name) for name in ('web_action_browser.py', 'web_action_combobox.py',
                'web_action_cases.py', 'web_action_live.py', 'file_purpose.py', 'web_action_reserialize.py')]]
    manifest['source_snapshots'] = {}
    for path in files:
        (snapshot/path.name).write_bytes(path.read_bytes())
        manifest['source_snapshots'][path.name] = digest(path.read_bytes())
    write(out/'manifest.json', manifest)
    hashes = {str(path.relative_to(out)).replace('\\', '/'): digest(path.read_bytes())
              for path in out.rglob('*') if path.is_file()}
    write(out/'FILES.sha256.json', hashes)
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    result = build(args.out)
    print(json.dumps({'cases': len(result['cases']), 'training_forbidden': True,
                      'manifest_sha256': digest((args.out/'manifest.json').read_bytes())}))
