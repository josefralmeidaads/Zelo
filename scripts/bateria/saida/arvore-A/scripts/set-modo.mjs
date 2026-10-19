// Troca o modo do modelo pelo WebSocket (n | hibrido | s | auto), sem pedir vídeo.
// Uso: node scripts/set-modo.mjs s
const ws = new WebSocket("ws://127.0.0.1:4800/ws");
ws.onopen = () => {
  ws.send(JSON.stringify({ type: "modo", modo: process.argv[2] }));
  setTimeout(() => process.exit(0), 500);
};
ws.onerror = () => process.exit(1);
