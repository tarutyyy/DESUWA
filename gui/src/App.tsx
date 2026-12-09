import { useEffect, useState } from "react";
import type { EngineState } from "./types.ts";

type Link = "checking" | "up" | "down";

// 4-1 の土台: コアの /health を、数秒おきに確かめて、つながっているかを出すだけ。
export function App() {
  const [link, setLink] = useState<Link>("checking");
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const r = await fetch("/health");
        if (alive) setLink(r.ok ? "up" : "down");
      } catch {
        if (alive) setLink("down");
      }
    };
    void check();
    const t = setInterval(check, 3000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const _typeCheck: Partial<EngineState> = {}; // 型の共有が通っていることの確認(4-3 で本物の使い方に置き換わる)
  void _typeCheck;
  return (
    <main style={{ fontFamily: "sans-serif", padding: 16 }}>
      <h1>DESUWA</h1>
      <p>コア: {link === "checking" ? "確かめています…" : link === "up" ? "つながっています" : "つながっていません"}</p>
    </main>
  );
}
