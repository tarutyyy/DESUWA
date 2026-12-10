/-
  TypeScript の実装(core/src/engine/presentation.ts の present)との照らし合わせ用の実行プログラム。
  標準入力から、次の行を読む(core/test/conformance.test.ts が作る):
    CONFIG <minDisplay> <idleMin> <idleMax>
    RESET                                    ← 新しい列の始まり(前に見せていたものを、なしにする)
    STEP <typing> <tools> <talking> <active> <now> <k1> <k2> <w>
         typing/tools/talking/active は 0 か 1。k1, k2 は乱数の 1024 分の何か(0〜1023)。w は作業の種類(0=research 1=write 2=task)
  STEP ごとに、1 行を出す:
    <mode> <activity> <since> <idleSwitchAt|-> <lastIdle|-> <holdUntil|->
-/
import Idle

open Idle

def Idle.Mode.name : Mode → String
  | .idle => "idle" | .listen => "listen" | .talk => "talk" | .work => "work"

def Idle.Act.name : Act → String
  | .tea => "tea" | .read => "read" | .snack => "snack" | .window => "window"
  | .listening => "listening" | .speaking => "speaking"
  | .research => "research" | .write => "write" | .task => "task"

def optNat : Option Nat → String
  | some n => toString n
  | none => "-"

def optAct : Option Act → String
  | some a => a.name
  | none => "-"

def render (s : Shown) (hold : Option Nat) : String :=
  s!"{s.mode.name} {s.act.name} {s.since} {optNat s.idleSwitchAt} {optAct s.lastIdle} {optNat hold}"

def workOf : Nat → Act
  | 0 => .research
  | 1 => .write
  | _ => .task

partial def loop (stdin : IO.FS.Stream) (stdout : IO.FS.Stream)
    (cfg : Nat × Nat × Nat) (prev : Option Shown) : IO Unit := do
  let line ← stdin.getLine
  if line.isEmpty then return
  let ws := (line.trimAscii.toString.splitOn " ").filter (· ≠ "")
  match ws with
  | [] => loop stdin stdout cfg prev
  | ["CONFIG", a, b, c] => loop stdin stdout (a.toNat!, b.toNat!, c.toNat!) prev
  | ["RESET"] => loop stdin stdout cfg none
  | ["STEP", ty, tl, ta, ac, now, k1, k2, w] =>
    let f : Facts := ⟨ty == "1", tl == "1", ta == "1", ac == "1"⟩
    let (s, hold) := present prev f now.toNat! cfg.1 k1.toNat!
      (ivOf cfg.2.1 cfg.2.2 k2.toNat!) (workOf w.toNat!)
    stdout.putStrLn (render s hold)
    loop stdin stdout cfg (some s)
  | _ => throw (IO.userError s!"読めない行: {line}")

def main : IO Unit := do
  loop (← IO.getStdin) (← IO.getStdout) (1500, 20480, 40960) none
