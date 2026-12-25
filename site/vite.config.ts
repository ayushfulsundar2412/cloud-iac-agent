import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// base "/" because pages have real paths like /app/scans/7. The host must serve index.html for unknown paths.
export default defineConfig({
  base: "/",
  plugins: [react(), tailwindcss()],
  // The page and the API share one address in the browser, so there is no cross-site call to allow.
  // Run the API on port 8000 (uvicorn app.main:app) and the worker (python -m app.worker).
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
  preview: { proxy: { "/api": "http://127.0.0.1:8000" } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
