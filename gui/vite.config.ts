import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 開発用の中継先。箱の中では http://core:8080(compose.dev.yaml が CORE_URL で渡す)。
const core = process.env.CORE_URL ?? "http://127.0.0.1:8080";
const paths = ["/health", "/state/stream", "/chat", "/chat/stream", "/chat/limits", "/events", "/inbox", "/tts"];

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    // 手元のフォルダを箱へ見せているので、変更の検知は、一定間隔の確認にする(確実に動く)。
    watch: { usePolling: true, interval: 300 },
    proxy: Object.fromEntries(paths.map((p) => [p, { target: core, changeOrigin: true }])),
  },
});
