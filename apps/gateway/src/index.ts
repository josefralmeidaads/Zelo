import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { ClientMsg, HelloMsg, ModoModelo, ServerMsg } from "@zelo/protocol";
import { WebSocketServer, type WebSocket } from "ws";
import { config } from "./config.js";
import { Detector } from "./detector.js";

const here = dirname(fileURLToPath(import.meta.url));
const panelDir = resolve(here, "../../panel/dist");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

// ── Servidor HTTP: serve o painel buildado (SPA fallback para index.html) ──
const http = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
  let filePath = normalize(join(panelDir, urlPath));
  if (!filePath.startsWith(panelDir)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(panelDir, "index.html");
  }
  if (!existsSync(filePath)) {
    res.writeHead(404).end("painel não buildado: rode `pnpm build`");
    return;
  }
  res.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
  createReadStream(filePath).pipe(res);
});

// ── Hub WebSocket ──────────────────────────────────────────────────────
const wss = new WebSocketServer({ server: http, path: "/ws" });
const clients = new Set<WebSocket>();

// Modo escolhido no painel; começa pelo .env (híbrido se houver modelo da noite).
// Não persiste: reiniciar o gateway volta ao padrão do .env.
let modo: ModoModelo = config.modelNoite ? "hibrido" : "n";

const hello = (): HelloMsg => ({
  type: "hello",
  channels: config.channels,
  model: config.modelNoite ? `${config.model} / noite ${config.modelNoite}` : config.model,
  device: config.device,
  fonte: config.fonte,
  modo,
  hibridoDisponivel: Boolean(config.modelNoite),
});

// "Último frame vence" também na saída: cliente que não está lendo (janela
// minimizada congela a página no Edge, rede lenta) perde frames em vez de
// acumulá-los na memória do gateway. ~1 MB ≈ 1 s de vídeo dos 4 canais.
const MAX_BUFFERED = 1_000_000;

function broadcast(msg: ServerMsg): void {
  const data = JSON.stringify(msg);
  for (const ws of clients) {
    if (ws.readyState !== ws.OPEN) continue;
    if (msg.type === "frame" && ws.bufferedAmount > MAX_BUFFERED) continue;
    ws.send(data);
  }
}

const detector = new Detector();
detector.on("message", (msg: ServerMsg) => broadcast(msg));
// O detector sobe no modo do .env; reaplica o escolhido no painel se ele reiniciar.
detector.on("spawn", () => detector.send({ type: "modo", modo }));

wss.on("connection", (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify(hello()));
  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as ClientMsg;
      if (msg.type === "toggle") detector.send(msg); // repassa ao Python
      if (msg.type === "modo" && (msg.modo === "n" || (msg.modo === "hibrido" && config.modelNoite))) {
        modo = msg.modo;
        detector.send({ type: "modo", modo });
        broadcast({ type: "modo", modo }); // todos os painéis abertos mostram a troca
        console.log(`[painel] modo -> ${modo}`);
      }
    } catch {
      /* ignora lixo */
    }
  });
  ws.on("close", () => clients.delete(ws));
});

detector.start();
http.listen(config.port, () => {
  console.log(`Zelo gateway em http://localhost:${config.port}`);
  console.log(`  canais=${config.channels} modelo=${hello().model} device=${config.device}`);
  if (!config.dvr.host) console.warn("  ⚠ DVR_HOST vazio no .env — detector não terá o que conectar");
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    detector.stop();
    http.close();
    process.exit(0);
  });
}
