import { join, resolve } from "node:path";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { loadConfig } from "./engine/config.ts";

const app = createApp({
  hookSecret: config.hookSecret,
  engineConfig: loadConfig(join(import.meta.dirname, "..", "config", "engine.json")),
  hermes: { baseUrl: config.hermesUrl, apiKey: config.hermesApiKey },
  hermesHealth: {}, // Hermes の /health を 5 秒ごとに見る(居眠りの条件)
  cron: config.cronOutputDir ? { dir: config.cronOutputDir } : undefined,
  tts: config.ttsUrl ? { baseUrl: config.ttsUrl, instructions: config.ttsInstructions } : undefined,
  inbox: config.inboxPath ? { path: config.inboxPath, retentionDays: config.inboxRetentionDays } : undefined,
  guiDir: resolve(config.guiDir),
  maxChatChars: config.maxChatChars,
  replyTimeoutMs: config.replyTimeoutMs,
  log: (m) => console.log(m),
});
app.driver.subscribe((state) => console.log(`state: ${JSON.stringify(state)}`));
console.log(`state: ${JSON.stringify(app.driver.current())}`);

app.startHealthCheck();
app.startCron();
app.server.listen(config.port, "0.0.0.0", () => console.log(`core: listening on ${config.port}`));

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    setTimeout(() => process.exit(0), 2000).unref();
    void app.stop().then(() => process.exit(0));
  });
}
