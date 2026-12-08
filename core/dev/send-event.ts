// 開発用: 動いているコアの /events に、入力中の知らせを送る。
// 使い方(core/ で): node dev/send-event.ts [type]   (初期値 user.typing)
const type = process.argv[2] ?? "user.typing";
const url = process.env.CORE_URL ?? "http://localhost:8080";
const res = await fetch(`${url}/events`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type }) });
console.log(`${type}: ${res.status}`);
