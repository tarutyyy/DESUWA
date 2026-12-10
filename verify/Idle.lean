/-
  待機中の遷移(core/src/engine/presentation.ts)の Lean モデル。

  対応づけ:
    present   ↔ presentation.ts の present(見せるものの確定)
    settle    ↔ settle(待機の次の切り替え時刻などを決め直す)
    targetOf  ↔ targetOf
    decideMode↔ mode.ts

  モデルが TypeScript と違うところ(わざと単純にしている):
    - 時刻はミリ秒の自然数(実装は浮動小数)
    - 乱数は「選ぶ番号 r」と「待機の間隔 iv」を外から渡す(どんな値でも成り立つことを示す)
    - 事実(Facts)は、モードを決めるのに必要な 4 つの真偽だけ
    - 作業の動作は w として外から渡す(作業の3種のどれか)
-/

set_option linter.deprecated false

namespace Idle

inductive Mode | idle | listen | talk | work
  deriving DecidableEq, Repr

inductive Act | tea | read | snack | window | listening | speaking | research | write | task
  deriving DecidableEq, Repr

def Act.isIdle : Act → Bool
  | .tea | .read | .snack | .window => true
  | _ => false

def Act.isWork : Act → Bool
  | .research | .write | .task => true
  | _ => false

def IdleActs : List Act := [.tea, .read, .snack, .window]

structure Shown where
  mode : Mode
  act : Act
  since : Nat
  idleSwitchAt : Option Nat
  lastIdle : Option Act
  deriving Repr

structure Facts where
  typing : Bool   -- typingUntil ≠ null
  tools : Bool    -- tools.length > 0
  talking : Bool
  active : Bool   -- lastActivityAt ≠ null

def decideMode (f : Facts) : Mode :=
  if f.typing then .listen
  else if f.tools then .work
  else if f.talking then .talk
  else if f.active then .listen
  else .idle

-- 待機の動作を 1 つ選ぶ。avoid は除く。
-- r は乱数を 1024 分の r にしたもの(実装の rng() = r / 1024)。選ぶ番号は floor(rng * 候補数)。
-- 1024 分の 1 にそろえると、小数の誤差なしで、実装と同じ答えになる(照らし合わせの試験のため)。
def pickIdle (r : Nat) (avoid : Option Act) : Act :=
  let cs := IdleActs.filter (fun a => some a != avoid)
  cs.getD (min (r * cs.length / 1024) (cs.length - 1)) .tea

-- 次の切り替えまでの時間。実装の idleInterval(最低 1 ミリ秒)。r は 1024 分の r。
def ivOf (idleMin idleMax r : Nat) : Nat :=
  max 1 (idleMin + r * (idleMax - idleMin) / 1024)

def targetOf (m : Mode) (prev : Option Shown) (now r : Nat) (w : Act) : Act :=
  match m with
  | .listen => .listening
  | .talk => .speaking
  | .work => w
  | .idle =>
    match prev with
    | none => pickIdle r none
    | some p =>
      if p.mode ≠ .idle then pickIdle r p.lastIdle
      else
        match p.idleSwitchAt with
        | some t => if t ≤ now then pickIdle r (some p.act) else p.act
        | none => p.act

def settle (prev : Option Shown) (m : Mode) (a : Act) (now iv : Nat) : Shown :=
  let fresh : Shown :=
    { mode := m, act := a, since := now
      idleSwitchAt := if m = .idle then some (now + iv) else none
      lastIdle :=
        if m = .idle then some a
        else match prev with
          | some p => if p.mode = .idle then some p.act else p.lastIdle
          | none => none }
  match prev with
  | some p => if p.mode = m ∧ p.act = a then p else fresh
  | none => fresh

-- 戻り値の 2 つ目は holdUntil(最低表示時間のせいで切り替えを遅らせているとき、その時刻)。
def present (prev : Option Shown) (f : Facts) (now minDisplay r iv : Nat) (w : Act) :
    Shown × Option Nat :=
  let m := decideMode f
  let a := targetOf m prev now r w
  match prev with
  | none => (settle none m a now iv, none)
  | some p =>
    if p.mode = m ∧ p.act = a then (settle (some p) m a now iv, none)
    else
      let typingNow := m = .listen ∧ f.typing = true
      let held := p.since + minDisplay
      if ¬typingNow ∧ now < held then (p, some held)
      else (settle (some p) m a now iv, none)

/-! ## 1. 選び方 -/

-- 待機の動作は、必ず待機の4つのどれかで、避けたいもの(avoid)にはならない。
theorem pickIdle_spec (r : Nat) (avoid : Option Act) :
    (pickIdle r avoid).isIdle = true ∧ some (pickIdle r avoid) ≠ avoid := by
  have key : ∀ (cs : List Act) (k : Nat), k < cs.length → cs.getD k .tea ∈ cs := by
    intro cs k hk
    simp [List.getD_eq_getElem?_getD, List.getElem?_eq_getElem hk]
  have hmem : ∀ avoid : Option Act, pickIdle r avoid ∈ IdleActs.filter (fun a => some a != avoid) := by
    intro avoid
    unfold pickIdle
    apply key
    have hne : (IdleActs.filter (fun a => some a != avoid)).length ≠ 0 := by
      cases avoid with
      | none => decide
      | some x => cases x <;> decide
    omega
  have h := hmem avoid
  simp only [List.mem_filter, bne_iff_ne, ne_eq] at h
  obtain ⟨h1, h2⟩ := h
  refine ⟨?_, ?_⟩
  · revert h1; simp [IdleActs, Act.isIdle]; intro h; rcases h with h | h | h | h <;> simp [h]
  · intro h; exact h2 (by simpa using h)

/-! ## 2. 見せているものの整合(いつも成り立っていてほしい形) -/

-- 待機のとき、かつそのときだけ、待機の動作を見せていて、次の切り替え時刻を持っている。
def Inv (s : Shown) : Prop :=
  (s.mode = .idle ↔ s.act.isIdle = true) ∧ (s.mode = .idle ↔ s.idleSwitchAt.isSome = true)

theorem targetOf_coh (m : Mode) (prev : Option Shown) (now r : Nat) (w : Act)
    (hw : w.isWork = true) (hp : ∀ p, prev = some p → Inv p) :
    (m = .idle ↔ (targetOf m prev now r w).isIdle = true) := by
  cases m <;> simp only [targetOf]
  · -- idle
    cases prev with
    | none => simp [(pickIdle_spec r none).1]
    | some p =>
      have hi := hp p rfl
      by_cases h : p.mode ≠ .idle
      · simp [h, (pickIdle_spec r p.lastIdle).1]
      · simp only [h, ite_false]
        have hm : p.mode = .idle := by simpa using h
        have h1 := hi.1.mp hm
        have h2 := hi.2.mp hm
        cases hs : p.idleSwitchAt with
        | none => simp [hs] at h2
        | some t =>
          by_cases hn : t ≤ now
          · simp [hn, (pickIdle_spec r (some p.act)).1]
          · simp [hn, h1]
  · simp [Act.isIdle]
  · simp [Act.isIdle]
  · cases w <;> simp_all [Act.isIdle, Act.isWork]

theorem settle_inv (prev : Option Shown) (m : Mode) (a : Act) (now iv : Nat)
    (hp : ∀ p, prev = some p → Inv p) (hc : m = .idle ↔ a.isIdle = true) :
    Inv (settle prev m a now iv) := by
  have fresh : ∀ l : Option Act,
      Inv (Shown.mk m a now (if m = .idle then some (now + iv) else none) l) := by
    intro l
    refine ⟨hc, ?_⟩
    by_cases hm : m = .idle <;> simp [hm]
  unfold settle
  cases prev with
  | none => exact fresh _
  | some p =>
    simp only []
    split
    · exact hp p rfl
    · exact fresh _

theorem present_inv (prev : Option Shown) (f : Facts) (now minDisplay r iv : Nat) (w : Act)
    (hw : w.isWork = true) (hp : ∀ p, prev = some p → Inv p) :
    Inv (present prev f now minDisplay r iv w).1 := by
  have hc := targetOf_coh (decideMode f) prev now r w hw hp
  unfold present
  simp only []
  cases prev with
  | none => exact settle_inv _ _ _ _ _ hp hc
  | some p =>
    simp only []
    split
    · exact settle_inv _ _ _ _ _ hp hc
    · split
      · exact hp p rfl
      · exact settle_inv _ _ _ _ _ hp hc

/-! ## 3. 切り替えの時刻 -/

-- present を、場合分けのまま書き下したもの(証明で使いやすい形)。
theorem present_some (p : Shown) (f : Facts) (now minDisplay r iv : Nat) (w : Act) :
    present (some p) f now minDisplay r iv w =
      (let m := decideMode f
       let a := targetOf m (some p) now r w
       if p.mode = m ∧ p.act = a then (settle (some p) m a now iv, none)
       else if ¬(m = .listen ∧ f.typing = true) ∧ now < p.since + minDisplay then (p, some (p.since + minDisplay))
       else (settle (some p) m a now iv, none)) := rfl

-- 早すぎる切り替えはない: 待機の動作が替わるのは、
-- 切り替え時刻を過ぎていて、かつ最低表示時間も過ぎているときだけ。
theorem no_early_switch (p : Shown) (hp : Inv p) (hidle : p.mode = .idle)
    (f : Facts) (now minDisplay r iv : Nat) (w : Act)
    (hmode : (present (some p) f now minDisplay r iv w).1.mode = .idle)
    (hchg : (present (some p) f now minDisplay r iv w).1.act ≠ p.act) :
    ∃ t, p.idleSwitchAt = some t ∧ t ≤ now ∧ p.since + minDisplay ≤ now := by
  have h2 := hp.2.mp hidle
  obtain ⟨t, ht⟩ := Option.isSome_iff_exists.mp h2
  refine ⟨t, ht, ?_⟩
  rw [present_some] at hmode hchg
  simp only [] at hmode hchg
  by_cases c1 : p.mode = decideMode f ∧ p.act = targetOf (decideMode f) (some p) now r w
  · rw [if_pos c1] at hchg
    simp only [settle, if_pos c1] at hchg
    exact absurd rfl hchg
  · rw [if_neg c1] at hmode hchg
    by_cases c2 : ¬(decideMode f = .listen ∧ f.typing = true) ∧ now < p.since + minDisplay
    · rw [if_pos c2] at hchg
      exact absurd rfl hchg
    · rw [if_neg c2] at hmode hchg
      simp only [settle, if_neg c1] at hmode hchg
      -- hmode : decideMode f = idle,  hchg : targetOf .. ≠ p.act
      have hm : decideMode f = .idle := hmode
      refine ⟨?_, ?_⟩
      · refine Classical.byContradiction fun hn => ?_
        apply hchg
        simp [targetOf, hm, hidle, ht, hn]
      · refine Classical.byContradiction fun hn => ?_
        exact c2 ⟨by simp [hm], by omega⟩

-- 待機に入るとき、直前に見せていた待機の動作とは別のものになる(同じ動作が続けて出ない)。
theorem enter_idle_differs (p : Shown) (hnot : p.mode ≠ .idle)
    (f : Facts) (now minDisplay r iv : Nat) (w : Act)
    (hmode : (present (some p) f now minDisplay r iv w).1.mode = .idle) :
    some (present (some p) f now minDisplay r iv w).1.act ≠ p.lastIdle := by
  rw [present_some] at hmode ⊢
  simp only [] at hmode ⊢
  by_cases c1 : p.mode = decideMode f ∧ p.act = targetOf (decideMode f) (some p) now r w
  · rw [if_pos c1] at hmode
    simp only [settle, if_pos c1] at hmode
    exact absurd hmode hnot
  · rw [if_neg c1] at hmode ⊢
    by_cases c2 : ¬(decideMode f = .listen ∧ f.typing = true) ∧ now < p.since + minDisplay
    · rw [if_pos c2] at hmode
      exact absurd hmode hnot
    · rw [if_neg c2] at hmode ⊢
      simp only [settle, if_neg c1] at hmode ⊢
      have hm : decideMode f = .idle := hmode
      have := (pickIdle_spec r p.lastIdle).2
      simpa [targetOf, hm, hnot] using this

-- 止まらない: 待機を見せているときは、必ず「次の切り替え時刻」か「最低表示時間の明ける時刻」が、
-- いまより先にある(= 次に起きる時刻が決まっている)。ただし、待機の間隔が 1 ミリ秒以上のとき。
theorem no_stall (p : Shown) (hp : Inv p) (hiv : 1 ≤ iv)
    (f : Facts) (now minDisplay r : Nat) (w : Act)
    (hmode : (present (some p) f now minDisplay r iv w).1.mode = .idle) :
    (∃ t, (present (some p) f now minDisplay r iv w).1.idleSwitchAt = some t ∧ now < t) ∨
    (∃ h, (present (some p) f now minDisplay r iv w).2 = some h ∧ now < h) := by
  rw [present_some] at hmode ⊢
  simp only [] at hmode ⊢
  by_cases c1 : p.mode = decideMode f ∧ p.act = targetOf (decideMode f) (some p) now r w
  · rw [if_pos c1] at hmode ⊢
    simp only [settle, if_pos c1] at hmode ⊢
    left
    have hidle : p.mode = .idle := hmode
    obtain ⟨t, ht⟩ := Option.isSome_iff_exists.mp (hp.2.mp hidle)
    refine ⟨t, ht, ?_⟩
    refine Classical.byContradiction fun hn => ?_
    have hle : t ≤ now := by omega
    have h3 := c1.2
    have hm : decideMode f = .idle := by rw [← c1.1]; exact hidle
    simp [targetOf, hm, hidle, ht, hle] at h3
    exact (pickIdle_spec r (some p.act)).2 (by rw [← h3])
  · rw [if_neg c1] at hmode ⊢
    by_cases c2 : ¬(decideMode f = .listen ∧ f.typing = true) ∧ now < p.since + minDisplay
    · rw [if_pos c2]
      right
      exact ⟨_, rfl, c2.2⟩
    · rw [if_neg c2] at hmode ⊢
      simp only [settle, if_neg c1] at hmode ⊢
      have hm : decideMode f = .idle := hmode
      left
      exact ⟨now + iv, by simp [hm], by omega⟩

/-! ## 4. 見つかったこと: 間隔が 0 だと止まる -/

-- 待機の間隔が 0 になりうると、切り替えた直後の「次の切り替え時刻」が「いま」になり、
-- 次に起きる時刻が決まらない(no_stall の前提 1 ≤ iv が崩れる)。
example :
    let p : Shown := ⟨.idle, .tea, 0, some 100, some .tea⟩
    let res := present (some p) ⟨false, false, false, false⟩ 100 0 0 0 .task
    res.1.mode = .idle ∧ res.1.idleSwitchAt = some 100 ∧ res.2 = none := by
  decide

end Idle

#print axioms Idle.present_inv
#print axioms Idle.no_early_switch
#print axioms Idle.enter_idle_differs
#print axioms Idle.no_stall
