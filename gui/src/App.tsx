import { Chat } from "./Chat.tsx";
import { StatePanel } from "./StatePanel.tsx";

export function App() {
  return (
    <main>
      <StatePanel heading={<h1>DESUWA</h1>} />
      <Chat />
    </main>
  );
}
