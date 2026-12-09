import { Chat } from "./Chat.tsx";
import { StatePanel } from "./StatePanel.tsx";

export function App() {
  return (
    <main>
      <h1>DESUWA</h1>
      <StatePanel />
      <Chat />
    </main>
  );
}
