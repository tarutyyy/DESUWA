import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatEvent } from "./chat-stream.ts";
import { createInbox, MAX_PAGE, parsePageQuery, parseReadBody } from "./inbox.ts";
import type { InboxEntry } from "./inbox.ts";
import { createSpeechRecorder } from "./speech-recorder.ts";

const DAY = 24 * 60 * 60_000;
const ojo = (text: string, over: Partial<InboxEntry> = {}): InboxEntry => ({ who: "ojo", kind: "chat", text, status: "done", ...over });
const me = (text: string): InboxEntry => ({ who: "me", kind: "chat", text, status: "done" });

function memory(t0 = 100 * DAY) {
  const clock = { t: t0 };
  const ticks: { fn: () => void; ms: number }[] = [];
  const cleared: unknown[] = [];
  const logs: string[] = [];
  const inbox = createInbox({
    path: ":memory:", now: () => clock.t, log: (m) => logs.push(m),
    timers: { set: (fn, ms) => ticks.push({ fn, ms }), clear: (h) => { cleared.push(h); } },
  });
  return { inbox, clock, ticks, cleared, logs };
}

test("入れた順に読める。limit 件ずつ、before でさかのぼれる", () => {
  const { inbox } = memory();
  for (let i = 1; i <= 5; i++) assert.equal(inbox.add(ojo(`${i}`)), i);
  const last = inbox.page(null, 2)!;
  assert.deepEqual(last.messages.map((m) => m.text), ["4", "5"]);
  assert.equal(last.hasMore, true);
  const first = inbox.page(4, 3)!;
  assert.deepEqual(first.messages.map((m) => m.text), ["1", "2", "3"]);
  assert.equal(first.hasMore, false);
});

test("未読は、お嬢様の言葉だけ。言葉の無い失敗は数えない", () => {
  const { inbox } = memory();
  inbox.add(me("やあ"));
  inbox.add(ojo("", { status: "failed" }));
  assert.deepEqual([inbox.page(null, 9)!.unread, inbox.page(null, 9)!.firstUnreadId], [0, null]);
  inbox.add(ojo("ごきげんよう"));
  inbox.add(ojo("雨ですわ", { kind: "cron" }));
  assert.deepEqual([inbox.page(null, 9)!.unread, inbox.page(null, 9)!.firstUnreadId], [2, 3]);
});

test("既読は後戻りしない。まだ無い番号を言われても、これから来る言葉は未読のまま", () => {
  const { inbox } = memory();
  for (const t of ["a", "b", "c"]) inbox.add(ojo(t));
  assert.equal(inbox.markRead(2), 1);
  assert.equal(inbox.markRead(1), 1);
  assert.equal(inbox.markRead(9999), 0);
  inbox.add(ojo("d"));
  assert.equal(inbox.page(null, 9)!.unread, 1);
});

test("30 日を過ぎたら、未読でも消える。ちょうど 30 日は残る。確認は 1 日 1 回", () => {
  const { inbox, clock, ticks, logs } = memory();
  inbox.add(ojo("古い秘密"));
  clock.t += 1;
  inbox.add(ojo("新しい"));
  clock.t += 30 * DAY;
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0]!.ms, DAY);
  ticks[0]!.fn();
  const p = inbox.page(null, 9)!;
  assert.deepEqual([p.messages.map((m) => m.text), p.unread], [["新しい"], 1]);
  assert.ok(!logs.join().includes("古い秘密"));
});

test("全部消えたあとも、番号を使い回さない(新しい言葉が既読にならない)", () => {
  const { inbox, clock, ticks } = memory();
  inbox.add(ojo("a"));
  inbox.markRead(1);
  clock.t += 31 * DAY;
  ticks[0]!.fn();
  assert.equal(inbox.add(ojo("b")), 2);
  assert.equal(inbox.page(null, 9)!.unread, 1);
});

test("開き直しても、履歴と既読の位置が残る。期限切れは起動時に消え、ファイルにも本文が残らない", () => {
  const path = join(mkdtempSync(join(tmpdir(), "inbox-")), "sub", "inbox.db");
  let t = 100 * DAY;
  const open = () => createInbox({ path, now: () => t });
  const first = open();
  first.add(ojo("KIERU-HONBUN"));
  t += 10 * DAY;
  first.add(ojo("b"));
  first.markRead(1);
  first.close();
  assert.ok(readFileSync(path).includes("KIERU-HONBUN"));

  t += 21 * DAY;
  const second = open();
  assert.deepEqual(second.page(null, 9)!.messages.map((m) => m.text), ["b"]);
  assert.equal(second.page(null, 9)!.unread, 1);
  second.close();
  assert.ok(!readFileSync(path).includes("KIERU-HONBUN"));
});

test("開けないとき・閉じたあとも、投げずに null を返す。本文はログに出ない", () => {
  const file = join(mkdtempSync(join(tmpdir(), "inbox-")), "file");
  writeFileSync(file, "SQLite ではない中身".repeat(100));
  const logs: string[] = [];
  const broken = createInbox({ path: file, log: (m) => logs.push(m) });
  assert.equal(broken.add(ojo("ないしょ")), null);
  assert.equal(broken.page(null, 9), null);
  assert.equal(broken.markRead(1), null);
  broken.close();
  assert.ok(logs.length > 0 && !logs.join().includes("ないしょ"));

  const { inbox, cleared } = memory();
  inbox.close();
  inbox.close();
  assert.equal(inbox.add(ojo("x")), null);
  assert.ok(cleared.length > 0);
});

test("保存日数がおかしければ、作るときに断る(全部消してしまわないように)", () => {
  for (const retentionDays of [0, -1, 1.5, NaN]) assert.throws(() => createInbox({ path: ":memory:", retentionDays }));
});

test("問い合わせと本文の検査", () => {
  const q = (s: string) => parsePageQuery(new URLSearchParams(s));
  assert.deepEqual(q(""), { before: null, limit: 50 });
  assert.deepEqual(q("before=7&limit=3"), { before: 7, limit: 3 });
  assert.deepEqual(q("limit=5000"), { before: null, limit: MAX_PAGE });
  for (const bad of ["before=0", "before=x", "before=-1", "limit=", "limit=1.5", "before=99999999999999999999"]) assert.equal(q(bad), null, bad);
  const b = (s: string) => parseReadBody(Buffer.from(s));
  assert.equal(b('{"upTo":3}'), 3);
  for (const bad of ["{", "null", "[]", "{}", '{"upTo":0}', '{"upTo":"3"}', '{"upTo":1.5}', '{"upTo":3,"x":1}']) assert.equal(b(bad), null, bad);
});

function recorder(add: (e: InboxEntry) => number | null) {
  const out: ChatEvent[] = [];
  return { out, say: createSpeechRecorder({ kind: "chat", add, publish: (e) => out.push(e) }) };
}

test("返事は1件にまとめ、保存してから、番号付きで終わりを流す。失敗は届いたところまで", () => {
  const saved: InboxEntry[] = [];
  const { out, say } = recorder((e) => {
    assert.ok(!out.some((o) => "id" in o && o.id === saved.length + 1)); // 流すより先に保存する
    return saved.push(e);
  });
  say({ type: "speech.delta", text: "ごき" });
  say({ type: "speech.delta", text: "げんよう" });
  assert.equal(saved.length, 0);
  say({ type: "speech.final" });
  say({ type: "speech.delta", text: "途中" });
  say({ type: "speech.failed" });
  say({ type: "speech.final" }); // 言葉の無い返事は残さない
  assert.deepEqual(saved, [ojo("ごきげんよう"), ojo("途中", { status: "failed" })]);
  assert.deepEqual(out.filter((e) => e.type !== "speech.delta"), [{ type: "speech.final", id: 1 }, { type: "speech.failed", id: 2 }, { type: "speech.final" }]);
});

test("保存できなくても、言葉はそのまま流れる", () => {
  const { out, say } = recorder(() => null);
  say({ type: "speech.delta", text: "あ" });
  say({ type: "speech.final" });
  assert.deepEqual(out, [{ type: "speech.delta", text: "あ" }, { type: "speech.final" }]);
});
