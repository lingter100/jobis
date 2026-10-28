import { build } from "esbuild";
await build({ entryPoints: ["src/main.ts"], outfile: "dist/main.cjs", bundle: true, platform: "node", format: "cjs",
  target: "node24", external: ["electron", "playwright"] });
await build({ entryPoints: ["src/preload.ts"], outfile: "dist/preload.cjs", bundle: true, platform: "node", format: "cjs",
  target: "node24", external: ["electron"] });
