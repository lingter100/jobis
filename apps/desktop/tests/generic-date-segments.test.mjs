import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { describeDateSegments, fillDateSegments, dateSegmentsMeta } from '../src/generic-date-segments.mjs';

// 년·월·일 조각 칸으로 된 날짜 입력을 흉내 낸 화면. 숫자 키를 받으면 aria-valuenow를 붙이고, 지우면 자리 표시 글자로 돌아간다.
const segment = (label, max) => `<div><div role="spinbutton" aria-valuemax="${max}" aria-valuemin="1" tabindex="0" contenteditable="true" inputmode="numeric" aria-label="${label}"><span aria-hidden="true">${label}</span></div></div>`;
const dateBox = `<div class="item"><div><div>${segment('년', 2026)}<div aria-hidden="true">.</div>${segment('월', 12)}<div aria-hidden="true">.</div>${segment('일', 31)}</div></div></div>`;
const PAGE = `<div class="field"><div><label>재직 기간</label></div><div class="box">${dateBox}<div role="separator">~</div>${dateBox}</div></div>
<div role="spinbutton" aria-label="수량" contenteditable="true">1</div>
<script>document.querySelectorAll('.field [role=spinbutton]').forEach(node=>{let typed='';
 node.addEventListener('keydown',event=>{event.preventDefault();
  if(event.key==='Backspace'){typed='';node.removeAttribute('aria-valuenow');node.innerHTML='<span aria-hidden=true>'+node.getAttribute('aria-label')+'</span>';return;}
  if(!/^[0-9]$/.test(event.key))return;typed+=event.key;node.setAttribute('aria-valuenow',String(Number(typed)));node.textContent=typed;});
 node.addEventListener('focus',()=>{typed='';});});</script>`;

test('날짜 조각 묶음은 첫 조각을 대표로 하나의 날짜 칸으로 읽고 조각별로 넣는다', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const spins = await page.$$('[role=spinbutton]');
    const described = [];
    for (const handle of spins) described.push(await handle.evaluate(describeDateSegments));
    // 같은 이름표 아래 날짜가 둘이면 시작일·종료일로 가른다. 묶음의 첫 조각만 대표다.
    assert.deepEqual(described.slice(0, 6).map(row => [row.first, row.name]), [
      [true, '재직 기간 시작일 (입사일)'], [false, '재직 기간 시작일 (입사일)'], [false, '재직 기간 시작일 (입사일)'],
      [true, '재직 기간 종료일 (퇴사일)'], [false, '재직 기간 종료일 (퇴사일)'], [false, '재직 기간 종료일 (퇴사일)']]);
    assert.equal(described[0].value, '');
    // 년·월·일 조각이 아닌 일반 spinbutton은 묶음으로 보지 않는다.
    assert.equal(described[6], null);
    assert.deepEqual(dateSegmentsMeta({ role: 'spinbutton', name: '년', state: '' }, described[0]),
      { role: 'textbox', type: 'date', name: '재직 기간 시작일 (입사일)', state: '', dateSegments: true });

    assert.equal(await fillDateSegments(page, spins[0], '2023-03-02'), '2023-03-02');
    assert.equal(await fillDateSegments(page, spins[3], '2025-12-31'), '2025-12-31');
    assert.equal((await spins[0].evaluate(describeDateSegments)).value, '2023-03-02');
    assert.equal((await spins[3].evaluate(describeDateSegments)).value, '2025-12-31');
    // 일 조각이 있는데 승인 값에 일이 없으면 넣지 않는다(일을 지어내지 않는다).
    await assert.rejects(fillDateSegments(page, spins[0], '2023-03'), { code: 'WEB_ACTION_MATERIAL_UNCERTAIN' });
    await assert.rejects(fillDateSegments(page, spins[0], '입사일'), { code: 'WEB_ACTION_MATERIAL_UNCERTAIN' });
    // 대표가 아닌 조각에서 시작하면 넣지 않는다.
    await assert.rejects(fillDateSegments(page, spins[1], '2023-03-02'), { code: 'PC_GENERIC_ELEMENT_CHANGED' });
  } finally { await browser.close(); }
});

test('사람이 적는 여러 표기의 날짜를 읽고, 추측이 필요한 표기는 받지 않는다',async()=>{
  const {normalizeDateText}=await import('../src/generic-date-segments.mjs');
  for(const text of ['2023-03-02','2023.3.2','2023/03/02','2023년 3월 2일','2023년3월2일','20230302','2023. 3. 2.'])assert.equal(normalizeDateText(text),'2023-03-02',text);
  for(const text of ['2023-03','2023년 3월','202303','2023.3'])assert.equal(normalizeDateText(text),'2023-03',text);
  // 두 자리 연도, 없는 달·날짜, 글자 표기는 받지 않는다.
  for(const text of ['23.03.02','2023-13-01','2023-02-30','삼월 이일','','2023'])assert.equal(normalizeDateText(text),null,text);
});
