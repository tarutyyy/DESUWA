// 設定はすべて環境変数から読む(宛先・ポート・秘密を、コードに書かない)。
function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`環境変数 ${name} が未設定です`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 8080),
  hermesUrl: need("HERMES_URL"),
  hermesApiKey: need("HERMES_API_KEY"),
  hookSecret: need("HOOK_SECRET"),
  // 1回の発言の長さの上限(字)。省略なら既定値(65,536)。画面へは /chat/limits で配られる。
  maxChatChars: process.env.CHAT_MAX_CHARS ? Number(process.env.CHAT_MAX_CHARS) : undefined,
  // 1回の返事の長さの上限(ミリ秒)。これを超えたら、コアが失敗として終わらせる。省略なら10分。
  replyTimeoutMs: process.env.REPLY_TIMEOUT_MS ? Number(process.env.REPLY_TIMEOUT_MS) : undefined,
  // Hermes の cron の出力フォルダ(読み取り専用で見せたもの)。無ければ、cron の結果は流さない。
  cronOutputDir: process.env.CRON_OUTPUT_DIR,
  // 声の合成(irodori-cpu)の宛先。無ければ、声は出さない。
  ttsUrl: process.env.TTS_URL,
  ttsInstructions: process.env.TTS_INSTRUCTIONS,
  // 受信箱(会話の期限つき保存)のファイル。無ければ、何も保存しない。
  inboxPath: process.env.INBOX_PATH,
  // 保存する日数。省略なら30日。過ぎたものは消える(1 以上の整数でなければ、起動しない)。
  inboxRetentionDays: process.env.INBOX_RETENTION_DAYS ? Number(process.env.INBOX_RETENTION_DAYS) : undefined,
  // 画面(ビルドした静的ファイル)のフォルダ。無ければ、画面は配らず、窓口だけで動く。
  guiDir: process.env.GUI_DIR ?? "gui-dist",
};
