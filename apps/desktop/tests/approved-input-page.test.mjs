import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { chromium } from "playwright";
import {
  captureInputPage,
  applyApprovedField,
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

test("이력서·경력기술서·교육증명서의 용도를 구분하고 혼합 라벨은 보류한다", async () => {
  await fixture(
    '<label>이력서<input type="file"></label><label>경력 기술서<input type="file"></label>' +
      '<label>교육 수료증<input type="file"></label><label>이력서 또는 경력기술서<input type="file"></label>',
    async (page, snapshot) => {
      assert.deepEqual(
        snapshot.input.fields.map((f) => f.filePurpose),
        ["RESUME", "CAREER_STATEMENT", "EDUCATION", null],
      );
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
test("현재 값과 비밀번호는 중앙 관찰에 포함하지 않는다", async () => {
  await fixture(
    '<label>지원 동기<textarea>개인 원문</textarea></label><label>비밀번호<input type="password" value="secret"></label>',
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
