import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(new URL("../../../desktop/package.json", import.meta.url));
const { build } = require("esbuild");
const { chromium } = require("playwright");

test("PC 앱 Google 로그인은 GIS 팝업 대신 데스크톱 브리지를 사용한다", async () => {
  const web = fileURLToPath(new URL("../..", import.meta.url));
  const bundle = await build({
    stdin: {
      contents: `import React from "react";import{createRoot}from"react-dom/client";import{GoogleSignInButton}from"./src/features/auth/components/GoogleSignInButton";const root=createRoot(document.getElementById("root"));root.render(<GoogleSignInButton action="login" onCredential={value=>window.received=value} onUnavailable={value=>window.failure=value}/>);`,
      resolveDir: web,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID": '"web-client"' },
    plugins: [
      {
        name: "next-script",
        setup(buildApi) {
          buildApi.onResolve({ filter: /^next\/script$/ }, () => ({
            path: "next-script",
            namespace: "test",
          }));
          buildApi.onLoad({ filter: /.*/, namespace: "test" }, () => ({
            contents: "export default function Script(){window.gisScriptRendered=true;return null}",
          }));
        },
      },
    ],
  });
  const executablePath =
    process.env.JOBIS_TEST_BROWSER ??
    fileURLToPath(
      new URL("../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe", import.meta.url),
    );
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const page = await browser.newPage();
    let requests = 0;
    await page.route("**/*", (route) => {
      requests += 1;
      return route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' });
    });
    await page.goto("https://jobis.example.test/auth/");
    await page.evaluate(() => {
      window.desktopCalls = 0;
      window.jobisDesktop = {
        isDesktop: true,
        version: "test",
        startGoogleSignIn: async () => {
          window.desktopCalls += 1;
          return { ok: true, credential: "desktop-id-token" };
        },
        cancelGoogleSignIn: async () => ({ cancelled: true }),
      };
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByRole("button", { name: "Google로 로그인", exact: true }).click();
    await page.waitForFunction(() => window.received === "desktop-id-token");
    assert.equal(await page.evaluate(() => window.desktopCalls), 1);
    assert.equal(await page.evaluate(() => window.gisScriptRendered), undefined);
    assert.equal(requests, 1);
  } finally {
    await browser.close();
  }
});
