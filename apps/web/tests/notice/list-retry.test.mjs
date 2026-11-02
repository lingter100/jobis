import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);

test("더 보기 실패 후 실패한 페이지를 재요청하고 기존 공지를 중복 표시하지 않는다", async () => {
  const values = [];
  let cursor = 0;
  let mounted = false;
  let pageOneCalls = 0;
  const calls = [];
  const row = (id) => ({
    id,
    title: `공지 ${id}`,
    pinned: false,
    publishedAt: "2026-11-02T00:00:00Z",
  });
  const exports = {};
  const source = readFileSync(
    new URL("../../src/features/notice/components/NoticeList.tsx", import.meta.url),
    "utf8",
  );
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      exports,
      Set,
      require(name) {
        if (name === "react/jsx-runtime") return require(name);
        if (name === "react")
          return {
            useState(initial) {
              const slot = cursor++;
              if (!(slot in values)) values[slot] = initial;
              return [
                values[slot],
                (next) => {
                  values[slot] = typeof next === "function" ? next(values[slot]) : next;
                },
              ];
            },
            useCallback(fn) {
              return fn;
            },
            useEffect(fn) {
              if (!mounted) {
                mounted = true;
                fn();
              }
            },
          };
        if (name === "next/link") return { default: "a" };
        if (name === "lucide-react") return { Pin: "svg" };
        if (name.endsWith("/button")) return { Button: "button" };
        if (name.endsWith("/routes"))
          return { ROUTES: { noticeView: (id) => `/notices/view/?id=${id}` } };
        if (name.endsWith("/date")) return { formatDateTime: () => "2026년 11월 2일 09:00" };
        if (name.endsWith("/api"))
          return {
            noticeApi: {
              async list(page) {
                calls.push(page);
                if (page === 0) return { items: [row(1)], hasNext: true };
                if (++pageOneCalls === 1) throw new Error("일시 오류");
                return { items: [row(1), row(2)], hasNext: false };
              },
            },
          };
        throw new Error(name);
      },
    },
  );
  const render = () => {
    cursor = 0;
    return exports.NoticeList();
  };
  const nodes = (value) =>
    !value || typeof value !== "object"
      ? []
      : Array.isArray(value)
        ? value.flatMap(nodes)
        : [value, ...nodes(value.props?.children)];
  const click = (tree, label) =>
    nodes(tree)
      .find((node) => node.type === "button" && node.props.children === label)
      .props.onClick();
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  render();
  await flush();
  click(render(), "더 보기");
  await flush();
  click(render(), "다시 시도");
  await flush();
  assert.deepEqual(calls, [0, 1, 1]);
  assert.equal(nodes(render()).filter((node) => node.type === "a").length, 2);
});
