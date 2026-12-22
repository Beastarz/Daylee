import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // `npm run dev` talks to a running `uv run diary web --no-open`.
  server: { proxy: { "/api": process.env.DIARY_API ?? "http://127.0.0.1:8765" } },
});
