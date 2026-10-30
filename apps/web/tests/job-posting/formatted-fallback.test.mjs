import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import * as runtime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

function component(state) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(
        new URL("../../src/features/job-posting/components/FormattedPosting.tsx", import.meta.url),
        "utf8",
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText,
    {
      exports,
      require(name) {
        if (name === "react/jsx-runtime") return runtime;
        if (name === "react")
          return {
            useEffect() {},
            useState(initial) {
              return [initial?.status === "loading" ? state : initial, () => {}];
            },
          };
        if (name.endsWith(".module.css")) return { default: {} };
        if (name.endsWith("/api")) return { AI_API_URL: "http://localhost:8000" };
        throw new Error(name);
      },
    },
  );
  return exports.FormattedPosting;
}
for (const status of ["loading", "pending", "error", "unavailable"]) {
  test(`표 상태가 ${status}여도 저장 원문을 표시한다`, () => {
    const html = renderToStaticMarkup(
      React.createElement(component({ status }), {
        path: "/api/v1/posting-formats/351",
        sourceUrl: "https://example.com/jobs",
        title: "개발자",
        fallback: React.createElement("article", null, "저장된 모집 원문"),
      }),
    );
    assert.match(html, /저장된 모집 원문/);
    assert.doesNotMatch(html, /다시 조회/);
  });
}
test("준비된 표 결과는 원문 대체 화면보다 먼저 표시한다", () => {
  const state = {
    status: "ready",
    result: {
      inputType: "image",
      images: [{ id: "one", url: "https://example.com/posting.png" }],
      fields: [],
      positions: [],
    },
  };
  const html = renderToStaticMarkup(
    React.createElement(component(state), {
      path: "/api/v1/posting-formats/351",
      sourceUrl: "https://example.com",
      title: "개발자",
      fallback: React.createElement("p", null, "대체 원문"),
    }),
  );
  assert.match(html, /posting.png/);
  assert.doesNotMatch(html, /대체 원문/);
});
test("저장 원문이 없는 오류는 조회 실패를 안내한다", () => {
  const html = renderToStaticMarkup(
    React.createElement(component({ status: "error", message: "조회 실패" }), {
      path: "/api/v1/posting-formats/351",
      sourceUrl: "https://example.com",
      title: "개발자",
    }),
  );
  assert.match(html, /조회 실패/);
  assert.match(html, /다시 조회/);
});
