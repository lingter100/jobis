import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { chromium } from "playwright";
import {
  captureInputPage,
  applyApprovedField,
  verifyAppliedFields,
  verifyExistingInputFields,
} from "../src/approved-input-page.mjs";

let browser;
const site = "https://careers.example.test";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=",
  "base64",
);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
before(async () => {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.JOBIS_TEST_BROWSER
      ? { executablePath: process.env.JOBIS_TEST_BROWSER }
      : {}),
  });
});
after(async () => {
  await browser?.close();
});
async function fixture(html, run) {
  const context = await browser.newContext();
  let snapshot;
  try {
    await context.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<!doctype html><meta charset="utf-8">' + html,
      }),
    );
    const page = await context.newPage();
    await page.goto(site + "/apply");
    snapshot = await captureInputPage(page, {
      allowedOrigin: site,
      expectedOwnerId: "1",
      postingId: "synthetic",
      positionId: "job",
      siteSessionId: randomUUID(),
    });
    await run(page, snapshot);
  } finally {
    await snapshot?.close();
    await context.close();
  }
}
function authority(snapshot, field, material, options = {}) {
  const approvalId = randomUUID(),
    observationHash = "a".repeat(64);
  let reads = 0;
  const params = {
    page: null,
    snapshot,
    approvalId,
    observationHash,
    device: { deviceId: randomUUID() },
    action: {
      action: material.kind === "file" ? "upload" : "fill",
      fieldRef: field.ref,
      materialRef: material.materialRef,
    },
    assertOwner: async () => {},
    client: {
      resolve: async () => {
        reads++;
        await options.beforeResolve?.(reads);
        return { approvalId, observationHash, fieldRef: field.ref, material };
      },
      file: async () => {
        await options.beforeFile?.();
        return Buffer.from(png);
      },
    },
  };
  return params;
}
const answer = (text) => ({
  materialRef: "answer:test:item",
  kind: "answer",
  text,
  sha256: sha(text),
});
const photo = {
  materialRef: "file:test",
  kind: "file",
  purpose: "PHOTO",
  file: {
    name: "photo.png",
    mimeType: "image/png",
    sizeBytes: png.length,
    sha256: sha(png),
  },
};

const groupedUpload = (
  handler = "document.getElementById('group-file').click()",
) =>
  `<div role="group" data-scope="field" data-part="root"><label id="group-label" for="missing-field">증명사진</label><div data-scope="file-upload" data-part="root"><div data-part="dropzone" role="button" tabindex="0" onclick="${handler}">파일 업로드</div><input id="group-file" type="file" hidden aria-hidden="true" accept="image/png"></div></div>`;

test("끊긴 파일 라벨 그룹은 실제 파일 선택기 대상이 일치해야 원본을 첨부한다", async () => {
  await fixture(groupedUpload(), async (page, snapshot) => {
    const field = snapshot.input.fields[0];
    assert.equal(field.filePurpose, "PHOTO");
    const receipt = await applyApprovedField({
      ...authority(snapshot, field, photo),
      page,
    });
    await verifyAppliedFields(page, snapshot, [receipt]);
    assert.equal(receipt.sha256, photo.file.sha256);
  });
});

test("재조회 뒤 서버 파일 표시만 남아 있어도 빈 칸으로 오판해 덮어쓰지 않는다", async () => {
  const html = groupedUpload().replace('<input id="group-file"', '<div data-part="item-name">existing.pdf</div><input id="group-file"');
  await fixture(html, async (page, snapshot) => {
    let downloads=0;
    const params=authority(snapshot,snapshot.input.fields[0],photo,{beforeFile:async()=>downloads++});
    await assert.rejects(applyApprovedField({...params,page}),/PC_EXISTING_FILE_REQUIRES_REVIEW/);
    assert.equal(downloads,0);
    assert.equal(await page.locator('input[type=file]').evaluate(e=>e.files.length),0);
  });
});

test("업로드 제공자는 원본 승인 재확인 뒤 검증하고 실패 때도 닫는다", async () => {
  for(const fail of [false,true]) await fixture(groupedUpload(), async (page,snapshot)=>{
    let checked=0,closed=0;
    const params=authority(snapshot,snapshot.input.fields[0],photo);
    const call=applyApprovedField({...params,page,prepareUpload:async({file,bytes,check})=>{
      assert.equal(file.sha256,sha(bytes));await check();checked++;
      return{verify:async()=>{if(fail)throw new Error('PC_AUTOEVER_UPLOAD_UNCONFIRMED');},close:async()=>closed++};
    }});
    if(fail)await assert.rejects(call,/UPLOAD_UNCONFIRMED/);else assert.equal((await call).inputVerified,true);
    assert.equal(checked,1);assert.equal(closed,1);
  });
});

test("파일 선택 버튼이 다른 입력칸을 열면 어느 칸에도 파일을 전달하지 않는다", async () => {
  await fixture(
    groupedUpload("document.getElementById('other-file').click()") +
      '<input id="other-file" type="file" hidden>',
    async (page, snapshot) => {
      await assert.rejects(
        applyApprovedField({
          ...authority(snapshot, snapshot.input.fields[0], photo),
          page,
        }),
        /PC_UPLOAD_CHOOSER_MISMATCH/,
      );
      assert.deepEqual(
        await page
          .locator("input[type=file]")
          .evaluateAll((es) => es.map((e) => e.files.length)),
        [0, 0],
      );
    },
  );
});

test("업로드 후 선택 버튼이 사라져도 같은 파일·칸을 확인하고 다음 답변을 입력한다", async () => {
  for (const wrongName of [false,true]) await fixture(groupedUpload()+'<label>지원 동기<textarea></textarea></label>',async(page,snapshot)=>{
    await page.locator('#group-file').evaluate((input,wrong)=>input.addEventListener('change',()=>{
      const root=input.parentElement;root.querySelector('[data-part=dropzone]').remove();
      const item=document.createElement('div');item.dataset.part='item';item.dataset.type='accepted';
      const name=document.createElement('span');name.dataset.part='item-name';name.dataset.type='accepted';
      name.textContent=wrong?'other.png':input.files[0].name;item.append(name);
      const remove=document.createElement('button');remove.dataset.scope='tooltip';remove.dataset.part='trigger';remove.textContent='삭제';item.append(remove);root.prepend(item);
    }),wrongName);
    const action=()=>applyApprovedField({...authority(snapshot,snapshot.input.fields[0],photo),page});
    if(wrongName){await assert.rejects(action,/PC_INPUT_PAGE_CHANGED/);return;}
    const receipt=await action();await verifyAppliedFields(page,snapshot,[receipt]);
    const current=await captureInputPage(page,snapshot.context);
    try{assert.equal(current.input.pageRevision,snapshot.input.pageRevision);}finally{await current.close();}
    await applyApprovedField({...authority(snapshot,snapshot.input.fields[1],answer('원문')),page});
    assert.equal(await page.locator('textarea').inputValue(),'원문');
  });
});
test("그룹 파일 버튼이나 라벨이 교체되면 승인 자료를 조회하기 전에 멈춘다", async () => {
  for (const selector of ["[data-part=dropzone]", "#group-label"]) await fixture(groupedUpload(), async (page, snapshot) => {
    const auth = authority(snapshot, snapshot.input.fields[0], photo);
    let reads = 0;
    auth.client.resolve = async () => {
      reads++;
      throw new Error("should not resolve");
    };
    await page
      .locator(selector)
      .evaluate((e) => e.replaceWith(e.cloneNode(true)));
    await assert.rejects(
      applyApprovedField({ ...auth, page }),
      /PC_INPUT_ELEMENT_CHANGED/,
    );
    assert.equal(reads, 0);
  });
});

test("모호하거나 숨겨진 파일 그룹은 관찰 후보로 올리지 않는다", async () => {
  const cases = [
    groupedUpload().replace(
      "파일 업로드</div>",
      '파일 업로드</div><button data-part="trigger">추가 업로드</button>',
    ),
    groupedUpload().replace("<label id=", "<label>다른 문항</label><label id="),
    groupedUpload().replace('role="group"', 'role="group" hidden'),
    groupedUpload().replace('for="missing-field"', 'for="elsewhere"') +
      '<input id="elsewhere" hidden>',
    groupedUpload().replace('data-scope="file-upload"', 'data-scope="unknown"'),
  ];
  for (const html of cases)
    await fixture(
      "<label>문항<textarea></textarea></label>" + html,
      async (_page, snapshot) => {
        assert.deepEqual(
          snapshot.input.fields.map((f) => f.kind),
          ["TEXT"],
        );
      },
    );
});

test("명시적 표시 라벨의 숨김 첨부칸에 승인 파일 원본을 입력하고 다시 확인한다", async () => {
  await fixture('<label for="photo">증명사진</label><input id="photo" type="file" hidden aria-hidden="true" accept="image/png">', async (page, snapshot) => {
    assert.equal(snapshot.input.fields.length, 1);
    const field = snapshot.input.fields[0];
    assert.equal(field.filePurpose, "PHOTO");
    const receipt = await applyApprovedField({...authority(snapshot, field, photo), page});
    await verifyAppliedFields(page, snapshot, [receipt]);
    await verifyExistingInputFields(page, snapshot);
    assert.equal(receipt.sha256, photo.file.sha256);
    assert.equal(receipt.persisted, false);
    await page.locator('label').evaluate(e => e.hidden = true);
    await assert.rejects(verifyAppliedFields(page, snapshot, [receipt]), /PC_INPUT_PREVIOUS_FIELD_CHANGED/);
  });
});

test("파일을 가져오는 동안 연결 라벨이 바뀌면 업로드를 시작하지 않는다", async () => {
  await fixture('<label for="photo">증명사진</label><input id="photo" type="file" style="width:0;height:0;opacity:0">', async (page, snapshot) => {
    const auth = authority(snapshot, snapshot.input.fields[0], photo, {beforeFile:async () => {
      await page.locator('label').evaluate(e => e.replaceWith(e.cloneNode(true)));
    }});
    await assert.rejects(applyApprovedField({...auth, page}), /PC_INPUT_ELEMENT_CHANGED/);
    assert.equal(await page.locator('input').evaluate(e => e.files.length), 0);
  });
});

test("숨긴 조건부 구역·중복 id·복수 라벨·연결 없는 첨부칸은 허용하지 않는다", async () => {
  const cases = [
    '<label for="file">증명사진</label><section hidden><input type="file" id="file" hidden></section>',
    '<label for="file">증명사진</label><input type="file" id="file" hidden><input type="file" id="file" hidden>',
    '<label for="file">증명사진</label><label for="file">포트폴리오</label><input type="file" id="file" hidden>',
    '<label>증명사진</label><input type="file" hidden>',
    '<label for="file" style="opacity:0">증명사진</label><input type="file" id="file" hidden>',
    '<label for="file">증명사진</label><section inert><input type="file" id="file" hidden></section>',
  ];
  for (const html of cases) await fixture('<label>지원 동기<textarea></textarea></label>' + html, async (page, snapshot) => {
    assert.deepEqual(snapshot.input.fields.map(f => f.kind), ["TEXT"]);
    assert.ok(snapshot.unreadReasons.includes("HIDDEN_UPLOAD_CONTROL"));
  });
});

function radioForm(options = "") {
  return `<fieldset><legend>졸업 상태</legend><label>재학<input type="radio" name="status" value="same"></label><label>졸업<input type="radio" name="status" value="same" ${options}></label></fieldset>`;
}

const groupedQuestion = (question = "지원 동기 (최대 12자)") =>
  `<div role="group"><label for="missing-label-target">${question}</label><div><textarea></textarea><div>0/12</div></div></div>`;

test("한 문항 그룹의 끊긴 라벨을 연결하고 표시 분량을 넘는 원문은 입력하지 않는다", async () => {
  await fixture(groupedQuestion(), async (page, snapshot) => {
    assert.equal(snapshot.input.fields.length, 1);
    const field = snapshot.input.fields[0];
    assert.equal(field.label, "지원 동기 (최대 12자)");
    assert.equal(field.maxLength, 12);
    assert.equal(field.lengthUnit, "UTF16");
    await assert.rejects(applyApprovedField({...authority(snapshot, field, answer("가".repeat(13))), page}), /PC_ANSWER_LENGTH_EXCEEDED/);
    assert.equal(await page.locator('textarea').inputValue(), "");
    const original = "  원문 😀\n유지  ";
    assert.equal(original.length, 12);
    const receipt = await applyApprovedField({...authority(snapshot, field, answer(original)), page});
    assert.equal(await page.locator('textarea').inputValue(), original);
    assert.equal(receipt.persisted, false);
  });
});

test("그룹 안에 여러 문항·라벨 또는 다른 칸의 라벨이 있으면 추측하지 않는다", async () => {
  const cases = [
    '<div role="group"><label>공통 문항</label><textarea></textarea><textarea></textarea></div>',
    '<div role="group"><label>지원 동기</label><label>경험</label><textarea></textarea></div>',
    '<input id="elsewhere" hidden><div role="group"><label for="elsewhere">지원 동기</label><textarea></textarea></div>',
    '<div role="group"><label hidden>지원 동기</label><textarea></textarea></div>',
    '<div><label>지원 동기</label><textarea></textarea></div>',
    groupedQuestion("지원 동기 (최소 2자, 최대 12자)"),
    groupedQuestion("지원 동기 (최대 12바이트)"),
  ];
  for (const html of cases) await fixture('<label>명시적 문항<textarea></textarea></label>' + html, async (page, snapshot) => {
    assert.deepEqual(snapshot.input.fields.map(f => f.label), ["명시적 문항"]);
  });
});

test("그룹 문항의 분량이 승인 후 바뀌면 원문 조회 전에 재관찰한다", async () => {
  await fixture(groupedQuestion(), async (page, snapshot) => {
    const auth = authority(snapshot, snapshot.input.fields[0], answer("승인 원문"));
    let reads = 0;
    auth.client.resolve = async () => { reads++; throw new Error("should not resolve"); };
    await page.locator('label').evaluate(e => e.textContent = "지원 동기 (최대 6자)");
    await assert.rejects(applyApprovedField({...auth, page}), /PC_INPUT_FIELD_CHANGED/);
    assert.equal(reads, 0);
  });
});

const isolatedInput = (label = "전화번호", attributes = 'type="tel"') =>
  `<div id="isolated"><label>${label}</label><div><div><div><input ${attributes}></div></div></div></div>`;

test("가까운 단일 일반 입력의 끊긴 라벨을 읽고 승인 원문을 그대로 입력한다", async () => {
  await fixture(isolatedInput(), async (page, snapshot) => {
    assert.equal(snapshot.input.fields.length, 1);
    const field=snapshot.input.fields[0];assert.equal(field.label,"전화번호");
    const original="010-0000-0000";
    const receipt=await applyApprovedField({...authority(snapshot,field,{...answer(original),kind:"profile",materialRef:"profile:contact:phone"}),page});
    assert.equal(await page.locator("input").inputValue(),original);assert.equal(receipt.sha256,sha(original));
  });
});

test("일반 입력의 복수 칸·숨김 라벨·다른 대상·먼 라벨·선택 위젯은 추측하지 않는다", async () => {
  const cases=[
    '<div><label>이름</label><input placeholder="성"><input placeholder="이름"></div>',
    isolatedInput().replace('<label>','<label hidden>'),
    isolatedInput().replace('<label>','<label style="display:none">'),
    isolatedInput().replace('<label>','<label for="missing">'),
    '<input id="other" hidden>'+isolatedInput().replace('<label>','<label for="other">'),
    isolatedInput().replace('<label>전화번호</label>','<label>이름</label><label>전화번호</label>'),
    isolatedInput().replace('<input type="tel">','<div><input type="tel"></div>'),
    isolatedInput("이메일",'role="combobox"'),
    '<label>이메일<input role="combobox"></label>',
  ];
  for(const html of cases)await fixture('<label>명시적 문항<textarea></textarea></label>'+html,async(_page,snapshot)=>{
    assert.deepEqual(snapshot.input.fields.map(f=>f.label),["명시적 문항"]);
  });
});

test("일반 입력 라벨·단일 연결이 바뀌면 원문을 가져오거나 입력하지 않는다", async () => {
  for(const mutation of ["label","extra"])
    await fixture(isolatedInput(),async(page,snapshot)=>{
      const auth=authority(snapshot,snapshot.input.fields[0],answer("합성 원문"));let reads=0;
      auth.client.resolve=async()=>{reads++;throw Error("should not resolve");};
      if(mutation==="label")await page.locator("label").evaluate(el=>el.textContent="다른 문항");
      else await page.locator("#isolated").evaluate(el=>el.insertAdjacentHTML("beforeend","<input>"));
      await assert.rejects(applyApprovedField({...auth,page}),/PC_INPUT_FIELD_CHANGED/);
      assert.equal(reads,0);assert.equal(await page.locator("input").first().inputValue(),"");
    });
});

test("날짜의 contenteditable spinbutton은 자소서 편집기로 분류하지 않는다", async () => {
  await fixture('<label>지원 동기<textarea></textarea></label>' +
    '<div contenteditable="true" role="spinbutton" aria-label="년" aria-valuemin="1900" aria-valuemax="2100"></div>' +
    '<div contenteditable="true" role="textbox" aria-label="기존 답변"></div>', async (page, snapshot) => {
    assert.deepEqual(snapshot.input.fields.map(f => f.label), ["지원 동기", "기존 답변"]);
    assert.ok(snapshot.unreadReasons.includes("CUSTOM_WIDGET_REQUIRES_REVIEW"));
    assert.equal(await page.locator('[role=spinbutton]').innerText(), "");
  });
});

test("승인 후 편집기가 숫자 위젯으로 바뀌면 자료를 가져오기 전에 중단한다", async () => {
  await fixture('<div contenteditable="true" role="textbox" aria-label="지원 동기"></div>', async (page, snapshot) => {
    const field = snapshot.input.fields[0];
    await page.locator('[contenteditable]').evaluate(e => e.setAttribute('role', 'spinbutton'));
    const auth = authority(snapshot, field, answer("승인된 원문"));
    let resolved = 0;
    auth.client.resolve = async () => { resolved++; throw new Error("should not resolve"); };
    await assert.rejects(applyApprovedField({...auth, page}), /PC_INPUT_FIELD_CHANGED/);
    assert.equal(resolved, 0);
    assert.equal(await page.locator('[contenteditable]').innerText(), "");
  });
});
function radioAuthority(snapshot, field, text = "졸업") {
  const params = authority(snapshot, field, {
    ...answer(text),
    kind: "profile",
    materialRef: "profile:school:graduationStatus",
  });
  params.action.action = "check";
  return params;
}
test("라디오 그룹은 같은 내부 코드도 승인한 표시 원문과 실제 요소로 구분한다", async () => {
  await fixture(radioForm(), async (page, snapshot) => {
    assert.equal(snapshot.input.fields.length, 1);
    const field = snapshot.input.fields[0];
    assert.equal(field.kind, "RADIO");
    assert.equal(field.label, "졸업 상태");
    assert.equal("value" in field.options[0], false);
    const receipt = await applyApprovedField({
      ...radioAuthority(snapshot, field),
      page,
    });
    assert.equal(
      await page.locator('input[type="radio"]').nth(0).isChecked(),
      false,
    );
    assert.equal(
      await page.locator('input[type="radio"]').nth(1).isChecked(),
      true,
    );
    assert.equal(receipt.sha256, sha("졸업"));
    assert.equal(receipt.persisted, false);
  });
});
test("같은 이름의 라디오도 서로 다른 form이면 별도 학교 이력으로 처리한다", async () => {
  await fixture(
    `<form>${radioForm()}</form><form>${radioForm()}</form>`,
    async (page, snapshot) => {
      assert.equal(snapshot.input.fields.length, 2);
      await applyApprovedField({
        ...radioAuthority(snapshot, snapshot.input.fields[1]),
        page,
      });
      assert.equal(
        await page.locator("form").nth(0).locator("input:checked").count(),
        0,
      );
      assert.equal(
        await page.locator("form").nth(1).locator("input:checked").count(),
        1,
      );
    },
  );
});
test("open Shadow DOM의 같은 이름 라디오를 문서 그룹과 섞지 않는다", async () => {
  await fixture(radioForm() + '<div id="shadow"></div>', async (page, initial) => {
    await page.locator("#shadow").evaluate((element, html) => {
      element.attachShadow({ mode: "open" }).innerHTML = html;
    }, radioForm());
    const snapshot = await captureInputPage(page, initial.context);
    try {
      assert.equal(snapshot.input.fields.length, 2);
      await applyApprovedField({ ...radioAuthority(snapshot, snapshot.input.fields[1]), page });
      assert.equal(await page.locator("#shadow input:checked").count(), 1);
      assert.equal(await page.evaluate(() => document.querySelectorAll('input:checked').length), 0);
    } finally { await snapshot.close(); }
  });
});
test("라디오의 중복 표시·비활성 항목·불일치 원문은 선택하지 않는다", async () => {
  for (const [html, text] of [
    [radioForm().replace(">재학<", ">졸업<"), "졸업"],
    [radioForm("disabled"), "졸업"],
    [radioForm(), " 졸업 "],
  ]) {
    await fixture(html, async (page, snapshot) => {
      await assert.rejects(
        () =>
          applyApprovedField({
            ...radioAuthority(snapshot, snapshot.input.fields[0], text),
            page,
          }),
        /PC_INPUT_OPTION_REQUIRES_REVIEW/,
      );
      assert.equal(await page.locator("input:checked").count(), 0);
    });
  }
});
test("라디오의 기존 선택은 덮어쓰지 않고 승인 뒤 교체된 요소도 거부한다", async () => {
  await fixture(
    radioForm().replace('value="same"', 'value="same" checked'),
    async (page, snapshot) => {
      await assert.rejects(
        () =>
          applyApprovedField({
            ...radioAuthority(snapshot, snapshot.input.fields[0]),
            page,
          }),
        /PC_EXISTING_VALUE_REQUIRES_REVIEW/,
      );
    },
  );
  await fixture(radioForm(), async (page, snapshot) => {
    await page
      .locator("input")
      .nth(1)
      .evaluate((e) => e.replaceWith(e.cloneNode(true)));
    await assert.rejects(
      () =>
        applyApprovedField({
          ...radioAuthority(snapshot, snapshot.input.fields[0]),
          page,
        }),
      /PC_INPUT_ELEMENT_CHANGED/,
    );
    assert.equal(await page.locator("input:checked").count(), 0);
  });
});
test("라디오 선택 이벤트가 다른 선택으로 바꾸면 결과 확인에 실패하고 재실행을 막는다", async () => {
  await fixture(
    radioForm("onchange=\"document.querySelector('input').checked=true\""),
    async (page, snapshot) => {
      await assert.rejects(
        () =>
          applyApprovedField({
            ...radioAuthority(snapshot, snapshot.input.fields[0]),
            page,
          }),
        /PC_INPUT_SELECTION_MISMATCH|did not change its state/,
      );
      assert.equal(snapshot.blocked, true);
    },
  );
});
test("라디오 선택으로 조건부 필드가 나타나면 이전 관찰의 다음 입력을 중단한다", async () => {
  await fixture(
    radioForm(
      "onchange=\"document.querySelector('#conditional').hidden=false\"",
    ) +
      '<label>학교명<input id="school"></label><label id="conditional" hidden>졸업일<input></label>',
    async (page, snapshot) => {
      await applyApprovedField({
        ...radioAuthority(snapshot, snapshot.input.fields[0]),
        page,
      });
      await assert.rejects(
        () =>
          applyApprovedField({
            ...authority(snapshot, snapshot.input.fields[1], answer("학교")),
            page,
          }),
        /PC_INPUT_PAGE_CHANGED/,
      );
      assert.equal(await page.locator("#school").inputValue(), "");
    },
  );
});
test("동의·숨김·이름 없는 라디오와 잘못 분리된 같은 그룹은 보류한다", async () => {
  for (const html of [
    radioForm().replace("졸업 상태", "개인정보 동의"),
    radioForm('style="display:none"'),
    radioForm().replaceAll('name="status"', ""),
    radioForm() + radioForm(),
  ]) {
    await fixture(
      html + "<label>학교명<input></label>",
      async (page, snapshot) => {
        assert.equal(snapshot.input.fields.length, 1);
        assert.equal(snapshot.input.fields[0].kind, "TEXT");
        assert.ok(snapshot.unreadReasons.includes("RADIO_REQUIRES_REVIEW"));
      },
    );
  }
});

test("이력서·자기소개서·경력기술서·증빙의 용도를 구분하고 혼합 라벨은 보류한다", async () => {
  await fixture(
    '<label>이력서<input type="file"></label><label>경력 기술서<input type="file"></label>' +
      '<label>교육 수료증<input type="file"></label><label>이력서 또는 경력기술서<input type="file"></label>' +
      '<label>자기소개서<input type="file"></label><label>자기소개서 또는 이력서<input type="file"></label>',
    async (page, snapshot) => {
      assert.deepEqual(
        snapshot.input.fields.map((f) => f.filePurpose),
        ["RESUME", "CAREER_STATEMENT", "EDUCATION", null, "COVER_LETTER", null],
      );
      await assert.rejects(
        applyApprovedField({
          ...authority(snapshot, snapshot.input.fields[4], {
            ...photo,
            purpose: "RESUME",
          }),
          page,
        }),
        /PC_FILE_PURPOSE_MISMATCH/,
      );
      assert.equal(snapshot.blocked, false); // 자료 종류 검사에서 입력 전에 거절했다.
      await assert.rejects(
        () =>
          applyApprovedField({
            ...authority(snapshot, snapshot.input.fields[1], {
              ...photo,
              purpose: "RESUME",
            }),
            page,
          }),
        /PC_FILE_PURPOSE_MISMATCH/,
      );
      await applyApprovedField({
        ...authority(snapshot, snapshot.input.fields[0], {
          ...photo,
          purpose: "RESUME",
        }),
        page,
      });
      assert.equal(
        await page
          .locator("input")
          .nth(0)
          .evaluate((e) => e.files.length),
        1,
      );
      assert.equal(
        await page
          .locator("input")
          .nth(1)
          .evaluate((e) => e.files.length),
        0,
      );
    },
  );
});

test("실제 입력칸에서 공백·emoji 원문과 사진 바이트를 검증하되 저장 성공으로 표시하지 않는다", async () => {
  await fixture(
    '<label>지원 동기<textarea maxlength="500"></textarea></label><label>증명사진<input type="file" accept="image/png"></label>',
    async (page, snapshot) => {
      const text = "  한글 😀\n원문 그대로  ";
      const filled = await applyApprovedField({
        ...authority(snapshot, snapshot.input.fields[0], answer(text)),
        page,
      });
      assert.equal(await page.locator("textarea").inputValue(), text);
      assert.equal(filled.inputVerified, true);
      assert.equal(filled.persisted, false);
      const uploaded = await applyApprovedField({
        ...authority(snapshot, snapshot.input.fields[1], photo),
        page,
      });
      assert.equal(uploaded.sha256, sha(png));
      assert.equal(uploaded.submissionAuthorized, false);
    },
  );
});
test("지원 양식의 현재 값과 숨겨진 비밀번호는 중앙 관찰에 포함하지 않는다", async () => {
  await fixture(
    '<label>지원 동기<textarea>개인 원문</textarea></label><label hidden>비밀번호<input type="password" value="secret"></label>',
    async (page, snapshot) => {
      assert.equal(snapshot.input.fields.length, 1);
      assert.doesNotMatch(JSON.stringify(snapshot.input), /개인 원문|secret/);
      await assert.rejects(
        () =>
          applyApprovedField({
            ...authority(
              snapshot,
              snapshot.input.fields[0],
              answer("다른 원문"),
            ),
            page,
          }),
        /PC_EXISTING_VALUE_REQUIRES_REVIEW/,
      );
      assert.equal(await page.locator("textarea").inputValue(), "개인 원문");
    },
  );
});
test("승인한 반복 이력 항목을 지정한 칸에만 원문 그대로 넣는다", async () => {
  await fixture(
    "<fieldset><legend>학력 1</legend><label>전공<input></label></fieldset><fieldset><legend>학력 2</legend><label>전공<input></label></fieldset>",
    async (page, snapshot) => {
      const material = {
        ...answer("  합성 전공 😀  "),
        kind: "profile",
        materialRef: "profile:row2:major",
      };
      await applyApprovedField({
        ...authority(snapshot, snapshot.input.fields[1], material),
        page,
      });
      assert.equal(await page.locator("input").nth(0).inputValue(), "");
      assert.equal(
        await page.locator("input").nth(1).inputValue(),
        material.text,
      );
    },
  );
});
test("승인 뒤 필드 교체·다른 탭 입력·조건부 새 문항 추가를 감지한다", async () => {
  for (const change of [
    (page) =>
      page
        .locator("textarea")
        .evaluate((e) => e.replaceWith(e.cloneNode(true))),
    (page) => page.locator("textarea").fill("사용자가 수정"),
    (page) =>
      page.evaluate(() =>
        document.body.insertAdjacentHTML(
          "beforeend",
          "<label>새 문항<textarea></textarea></label>",
        ),
      ),
  ])
    await fixture(
      "<label>지원 동기<textarea></textarea></label>",
      async (page, snapshot) => {
        await change(page);
        await assert.rejects(
          () =>
            applyApprovedField({
              ...authority(
                snapshot,
                snapshot.input.fields[0],
                answer("기존 승인 답변"),
              ),
              page,
            }),
          /PC_INPUT_(?:ELEMENT|VALUE|PAGE)_CHANGED/,
        );
        assert.notEqual(
          await page.locator("textarea").first().inputValue(),
          "기존 승인 답변",
        );
      },
    );
});
test("open Shadow DOM과 같은 출처 iframe의 그룹·문항을 구분한다", async () => {
  await fixture(
    `<div id="host"></div><iframe srcdoc='<label>다른 직무<textarea></textarea></label>'></iframe>
    <script>document.querySelector('#host').attachShadow({mode:'open'}).innerHTML='<fieldset><legend>첫 직무</legend><label>지원 동기<textarea></textarea></label></fieldset>'</script>`,
    async (page, snapshot) => {
      assert.equal(snapshot.input.fields.length, 2);
      const shadow = snapshot.input.fields.find(
        (f) => f.label === "첫 직무\n지원 동기",
      );
      assert.ok(shadow);
      await applyApprovedField({
        ...authority(snapshot, shadow, answer("해당 직무 원문")),
        page,
      });
      assert.equal(
        await page.locator("textarea").inputValue(),
        "해당 직무 원문",
      );
      assert.equal(await page.frames()[1].locator("textarea").inputValue(), "");
    },
  );
});
test("동일 PDF 형식이어도 다른 용도의 파일은 입력하지 않는다", async () => {
  await fixture(
    '<label>졸업증명서<input type="file" accept="application/pdf"></label>',
    async (page, snapshot) => {
      await assert.rejects(
        () =>
          applyApprovedField({
            ...authority(snapshot, snapshot.input.fields[0], {
              ...photo,
              purpose: "TRANSCRIPT",
            }),
            page,
          }),
        /PC_FILE_PURPOSE_MISMATCH/,
      );
      assert.equal(
        await page.locator("input").evaluate((e) => e.files.length),
        0,
      );
    },
  );
});
test("파일을 받은 동안 승인 철회나 계정 전환이 발생하면 입력하지 않는다", async () => {
  await fixture(
    '<label>증명사진<input type="file"></label>',
    async (page, snapshot) => {
      const options = {
        beforeResolve: async (count) => {
          if (count === 2) throw new Error("INPUT_APPROVAL_INACTIVE");
        },
      };
      await assert.rejects(
        () =>
          applyApprovedField({
            ...authority(snapshot, snapshot.input.fields[0], photo, options),
            page,
          }),
        /INPUT_APPROVAL_INACTIVE/,
      );
      let count = 0;
      const assertOwner = async () => {
        if (++count === 2) throw new Error("PC_APP_ACCOUNT_CHANGED");
      };
      await assert.rejects(
        () =>
          applyApprovedField({
            ...authority(snapshot, snapshot.input.fields[0], photo),
            page,
            assertOwner,
          }),
        /PC_APP_ACCOUNT_CHANGED/,
      );
      assert.equal(
        await page.locator("input").evaluate((e) => e.files.length),
        0,
      );
    },
  );
});
test("모델의 제출·자유 코드·임의 selector는 실행하지 않는다", async () => {
  await fixture(
    '<label>지원 동기<textarea></textarea></label><button onclick="window.submitted=true">제출</button>',
    async (page, snapshot) => {
      const base = {
        ...authority(snapshot, snapshot.input.fields[0], answer("답변")),
        page,
      };
      for (const action of [
        { ...base.action, action: "submit" },
        { ...base.action, script: "window.submitted=true" },
        { ...base.action, selector: "button" },
      ])
        await assert.rejects(
          () => applyApprovedField({ ...base, action }),
          /PC_INPUT_ACTION_INVALID/,
        );
      assert.equal(await page.evaluate(() => window.submitted), undefined);
    },
  );
});

function selection(snapshot, text) {
  const material = {
    ...answer(text),
    kind: "profile",
    materialRef: "profile:education:graduationStatus",
  };
  const params = authority(snapshot, snapshot.input.fields[0], material);
  return { ...params, action: { ...params.action, action: "select" } };
}
test("표시 원문이 유일하면 중복 내부 코드에도 정확한 선택 인덱스를 사용한다", async () => {
  await fixture(
    '<label>졸업 상태<select><option value="">선택</option><option value="opaque-private-code">재학</option><option value="opaque-private-code">졸업</option></select></label>',
    async (page, snapshot) => {
      assert.equal(snapshot.input.fields[0].kind, "SELECT");
      assert.doesNotMatch(
        JSON.stringify(snapshot.input),
        /opaque-private-code/,
      );
      const receipt = await applyApprovedField({
        ...selection(snapshot, "졸업"),
        page,
      });
      assert.equal(
        await page.locator("select").evaluate((e) => e.selectedIndex),
        2,
      );
      assert.equal(receipt.sha256, sha("졸업"));
      assert.equal(receipt.persisted, false);
    },
  );
});
test("중복 표시·비활성 선택지·없는 원문은 임의로 선택하지 않는다", async () => {
  for (const options of [
    '<option value="1">졸업</option><option value="2">졸업</option>',
    '<optgroup label="미지원" disabled><option value="1">졸업</option></optgroup>',
    '<option value="1">졸업예정</option>',
  ])
    await fixture(
      `<label>졸업 상태<select><option value="">선택</option>${options}</select></label>`,
      async (page, snapshot) => {
        await assert.rejects(
          () => applyApprovedField({ ...selection(snapshot, "졸업"), page }),
          /PC_INPUT_OPTION_REQUIRES_REVIEW/,
        );
        assert.equal(await page.locator("select").inputValue(), "");
      },
    );
});
test("이미 선택한 다른 값과 승인 후 바뀐 옵션을 덮어쓰지 않는다", async () => {
  const html =
    '<label>졸업 상태<select><option value="">선택</option><option value="1">재학</option><option value="2">졸업</option></select></label>';
  await fixture(
    html.replace('<option value="1">', '<option value="1" selected>'),
    async (page, snapshot) => {
      await assert.rejects(
        () => applyApprovedField({ ...selection(snapshot, "졸업"), page }),
        /PC_EXISTING_VALUE_REQUIRES_REVIEW/,
      );
      assert.equal(await page.locator("select").inputValue(), "1");
    },
  );
  await fixture(html, async (page, snapshot) => {
    await page
      .locator("option")
      .last()
      .evaluate((e) => {
        e.value = "changed";
      });
    await assert.rejects(
      () => applyApprovedField({ ...selection(snapshot, "졸업"), page }),
      /PC_INPUT_FIELD_CHANGED/,
    );
    assert.equal(await page.locator("select").inputValue(), "");
  });
});
test("선택 변경 이벤트가 다른 값을 넣으면 실패 후 재실행하지 않는다", async () => {
  await fixture(
    '<label>졸업 상태<select onchange="this.selectedIndex=0"><option value="">선택</option><option value="1">졸업</option></select></label>',
    async (page, snapshot) => {
      const params = { ...selection(snapshot, "졸업"), page };
      await assert.rejects(
        () => applyApprovedField(params),
        /PC_INPUT_SELECTION_MISMATCH/,
      );
      await assert.rejects(
        () => applyApprovedField(params),
        /PC_INPUT_SESSION_BUSY_OR_BLOCKED/,
      );
    },
  );
});
test("선택 후 조건부 문항이 생기면 옛 관찰로 다음 입력을 진행하지 않는다", async () => {
  await fixture(
    `<label>졸업 상태<select onchange="document.body.insertAdjacentHTML('beforeend','<label>추가 문항<input></label>')"><option value="">선택</option><option value="1">졸업</option></select></label><label>전공<input></label>`,
    async (page, snapshot) => {
      await applyApprovedField({ ...selection(snapshot, "졸업"), page });
      await assert.rejects(
        () =>
          applyApprovedField({
            ...authority(
              snapshot,
              snapshot.input.fields[1],
              answer("전공 원문"),
            ),
            page,
          }),
        /PC_INPUT_PAGE_CHANGED/,
      );
      assert.equal(await page.locator("input").first().inputValue(), "");
    },
  );
});
test("동의·복수 선택·비활성 제어는 실행 가능한 필드로 내보내지 않는다", async () => {
  await fixture(
    "<label>전공<input></label><label>확인<select><option>동의함</option></select></label><label>학위<select multiple><option>학사</option></select></label><fieldset disabled><label>이름<input></label></fieldset>",
    async (_page, snapshot) => {
      assert.equal(snapshot.input.fields.length, 1);
      assert.ok(snapshot.unreadReasons.includes("SELECT_REQUIRES_REVIEW"));
    },
  );
});
test("브라우저가 답변을 자동 변형하면 실패로 남기고 자동 재시도하지 않는다", async () => {
  await fixture(
    '<label>지원 동기<textarea oninput="this.value=this.value.trim()"></textarea></label>',
    async (page, snapshot) => {
      const params = {
        ...authority(snapshot, snapshot.input.fields[0], answer("  원문  ")),
        page,
      };
      await assert.rejects(
        () => applyApprovedField(params),
        /PC_EXACT_FILL_MISMATCH/,
      );
      await assert.rejects(
        () => applyApprovedField(params),
        /PC_INPUT_SESSION_BUSY_OR_BLOCKED/,
      );
    },
  );
});
