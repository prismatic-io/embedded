import { defineConfig } from "tsdown";

// Bundles the connector into one self-contained CommonJS file, dist/index.js,
// with the icon beside it. That folder is what `prism components:publish` uploads.
export default defineConfig({
  entry: { index: "src/index.ts" },
  format: "cjs",
  outDir: "dist",
  platform: "node",
  target: "node22",
  clean: true,
  minify: true,
  dts: false,
  checks: { legacyCjs: false },
  deps: {
    alwaysBundle: () => true,
    onlyBundle: false,
  },
  outExtensions: () => ({ js: ".js" }),
  outputOptions: { exports: "named", codeSplitting: false },
  copy: [{ from: "assets/**/*", to: "dist", flatten: false }],
});
