import { defineConfig } from "vitest/config";

export default defineConfig({
  // Load documentation.md as a string, as tsdown's text loader does in the build.
  plugins: [
    {
      name: "markdown-as-text",
      transform: (code, id) =>
        id.endsWith(".md") ? `export default ${JSON.stringify(code)};` : undefined,
    },
  ],
  test: {
    globals: true,
    environment: "node",
  },
});
