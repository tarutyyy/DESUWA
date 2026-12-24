// コアの型を、型だけ読み込む(実行時の部品は共有しない。`import type` は、ビルドで消える)。
export type { EngineState, Mode, Activity, Expression } from "../../core/src/engine/types.ts";
export type { ChatEvent } from "../../core/src/chat-stream.ts";
export type { InboxMessage, InboxPage } from "../../core/src/inbox.ts";

// コアから届く状態。link は、Hermes・モデルへのつながりの調子(degraded のときは、お嬢様は居眠りする)。
export type LinkQuality = "ok" | "degraded";
