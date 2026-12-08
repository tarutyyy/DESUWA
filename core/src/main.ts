import { createServer, type IncomingMessage } from "node:http";
import { config } from "./config.ts";
import { verifySignature } from "./hook.ts";

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

// 段階0: 受け口の骨だけ。本文は読まずに捨て、出来事の名前だけをログに出す。
const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"status":"ok"}');
    return;
  }
  if (req.method === "POST" && req.url === "/hook") {
    const body = await readBody(req);
    if (!verifySignature(config.hookSecret, body, req.headers["x-hermes-signature-256"] as string | undefined)) {
      res.writeHead(401).end();
      return;
    }
    console.log(`hook: ${req.headers["x-hermes-event"] ?? "?"}`);
    res.writeHead(204).end();
    return;
  }
  res.writeHead(404).end();
});

server.listen(config.port, "0.0.0.0", () => console.log(`core: listening on ${config.port}`));
