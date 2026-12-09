import { Chat } from "./Chat.tsx";
import { StageDebug } from "./StageDebug.tsx";
import { isStageDebug } from "./stageDebug.ts";
import { StatePanel } from "./StatePanel.tsx";

export function App() {
  if (isStageDebug(window.location.hash)) return <StageDebug />; // 開発用: /#stage
  return (
    <main>
      <StatePanel heading={<h1>DESUWA</h1>} />
      <Chat />
    </main>
  );
}
