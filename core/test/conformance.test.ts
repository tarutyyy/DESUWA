// 照らし合わせの試験: 待機の切り替え(presentation.ts の present)を、Lean のモデル(verify/Idle.lean)と同じ入力で動かし、
// 毎回の答えが一致することを確かめる。食い違ったら、実装かモデルのどちらかが古い。
// Lean(lake)が無い環境では飛ばす。ただし REQUIRE_LEAN=1 のとき(CI)は、無ければ失敗にする。
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "../src/engine/config.ts";
import type { Facts } from "../src/engine/facts.ts";
import { present } from "../src/engine/presentation.ts";
import type { Shown } from "../src/engine/presentation.ts";
import type { ToolKind } from "../src/engine/types.ts";

const verifyDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "verify");
const cfg = resolveConfig({ minDisplayMs: 1500, idleSwitchMinMs: 20480, idleSwitchMaxMs: 40960 });
const KINDS: ToolKind[] = ["research", "write", "task"]; // Lean 側の w = 0, 1, 2

// 決まった並びを出す乱数(同じ種なら、いつも同じ試験になる)
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Step = { typing: boolean; tools: boolean; talking: boolean; active: boolean; now: number; k1: number; k2: number; w: number };

// 境目(最低表示時間 1500、待機の間隔 20480〜40960)のまわりを、多めに出す
const GAPS = [0, 1, 2, 1499, 1500, 1501, 3000, 20479, 20480, 20481, 30000, 40959, 40960, 40961];

function makeSequences(seed: number, count: number, length: number): Step[][] {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const chance = (p: number) => rnd() < p;
  const seqs: Step[][] = [];
  for (let i = 0; i < count; i++) {
    const steps: Step[] = [];
    let now = int(3) * 1000;
    for (let j = 0; j < length; j++) {
      now += chance(0.7) ? GAPS[int(GAPS.length)]! : int(50_000);
      steps.push({
        typing: chance(0.1), tools: chance(0.15), talking: chance(0.15), active: chance(0.3),
        now, k1: int(1024), k2: int(1024), w: int(3),
      });
    }
    seqs.push(steps);
  }
  return seqs;
}

const render = (s: Shown, hold: number | null) =>
  `${s.mode} ${s.activity} ${s.since} ${s.idleSwitchAt ?? "-"} ${s.lastIdle ?? "-"} ${hold ?? "-"}`;

function factsOf(s: Step): Facts {
  return {
    typingUntil: s.typing ? s.now + 3000 : null,
    tools: s.tools ? [{ id: "t", kind: KINDS[s.w]!, expiresAt: s.now + 1_000_000 }] : [],
    talking: s.talking,
    lastActivityAt: s.active ? s.now : null,
    farewellPending: false,
  };
}

// TypeScript 側: 実装の present を、同じ入力で動かして、各回の答えを文字にする。
function runTs(seqs: Step[][]): string[] {
  const out: string[] = [];
  for (const steps of seqs) {
    let prev: Shown | null = null;
    for (const s of steps) {
      const draws = [s.k1 / 1024, s.k2 / 1024]; // 1024 分の何か。小数の誤差が出ない
      let used = 0;
      const rng = () => {
        if (used >= draws.length) throw new Error("乱数を 3 回以上使った(モデルは 2 回まで)");
        return draws[used++]!;
      };
      const r = present(prev, factsOf(s), s.now, cfg, rng);
      prev = r.shown;
      out.push(render(r.shown, r.holdUntil));
    }
  }
  return out;
}

function inputFor(seqs: Step[][]): string {
  const lines = [`CONFIG ${cfg.minDisplayMs} ${cfg.idleSwitchMinMs} ${cfg.idleSwitchMaxMs}`];
  for (const steps of seqs) {
    lines.push("RESET");
    for (const s of steps) {
      const b = (x: boolean) => (x ? 1 : 0);
      lines.push(`STEP ${b(s.typing)} ${b(s.tools)} ${b(s.talking)} ${b(s.active)} ${s.now} ${s.k1} ${s.k2} ${s.w}`);
    }
  }
  return lines.join("\n") + "\n";
}

const hasLake = spawnSync("lake", ["--version"], { cwd: verifyDir }).status === 0;

test("待機の切り替え: 実装(present)と Lean のモデルが、同じ入力で、毎回同じ答えを出す", (t) => {
  if (!hasLake) {
    if (process.env.REQUIRE_LEAN === "1") assert.fail("lake が見つからない(REQUIRE_LEAN=1)");
    t.skip("lake(Lean)が無いので飛ばす");
    return;
  }
  const seed = Number(process.env.CONFORMANCE_SEED ?? 20261211);
  const seqs = makeSequences(seed, 300, 40);
  execFileSync("lake", ["build", "conformance"], { cwd: verifyDir, stdio: "pipe" });
  const lean = execFileSync(join(verifyDir, ".lake", "build", "bin", "conformance"), {
    input: inputFor(seqs), encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  }).trim().split("\n");
  const ts = runTs(seqs);
  assert.equal(lean.length, ts.length, "答えの数が違う");
  for (let i = 0; i < ts.length; i++) {
    if (lean[i] !== ts[i]) {
      const seqIdx = Math.floor(i / 40), stepIdx = i % 40;
      assert.fail(
        `${seqIdx} 番めの列の ${stepIdx} 回めで食い違い(種 ${seed})\n  実装   : ${ts[i]}\n  モデル : ${lean[i]}\n` +
        `  この列の入力:\n${seqs[seqIdx]!.slice(0, stepIdx + 1).map((s) => "    " + JSON.stringify(s)).join("\n")}`,
      );
    }
  }
  // 試験が空振りしていないか: 待機の切り替え・保留・傾聴への割り込みが、実際に起きている
  const modes = new Set(ts.map((l) => l.split(" ")[0]));
  assert.deepEqual([...modes].sort(), ["idle", "listen", "talk", "work"]);
  assert.ok(ts.some((l) => !l.endsWith(" -")), "最低表示時間の保留が、一度も起きていない");
});
