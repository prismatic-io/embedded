import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [react(), tailwindcss()],
  // The app shell includes Prismatic's embedded SDK, which is large.
  build: { chunkSizeWarningLimit: 1000 },
  server: {
    port: 5173,
    // The backend serves the REST API and the pretend apps (Chatter and
    // Pipeline CRM). In Docker, the Caddy proxy does this instead.
    proxy: {
      "/api": "http://localhost:4000",
      "/mock": "http://localhost:4000",
    },
  },
  preview: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:4000",
      "/mock": "http://localhost:4000",
    },
  },
});
