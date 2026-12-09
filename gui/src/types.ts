// コアの型を、型だけ読み込む(実行時の部品は共有しない。`import type` は、ビルドで消える)。
export type { EngineState, Mode, Activity, Expression } from "../../core/src/engine/types.ts";
export type { ChatEvent } from "../../core/src/chat-stream.ts";
