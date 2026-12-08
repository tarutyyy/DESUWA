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
};
