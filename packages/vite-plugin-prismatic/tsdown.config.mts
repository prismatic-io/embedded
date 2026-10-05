import { defineConfig } from "tsdown";

const common = {
  entry: { index: "src/index.ts" },
  clean: false,
  sourcemap: true,
} as const;

export default defineConfig([
  {
    ...common,
    format: "esm",
    dts: true,
    clean: true,
  },
  {
    ...common,
    format: "cjs",
    dts: true,
  },
]);
