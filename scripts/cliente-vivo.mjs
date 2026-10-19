// Painel de teste: pede ao vivo das câmeras indicadas por N segundos e mede o que chega.
// Uso: node scripts/cliente-vivo.mjs 1,2,3,4 120 [saida.json]
// Mede quadros/s e Mbps entregues pelo gateway e a inferência/modelo de cada câmera.
import { writeFileSync } from "node:fs";

const canais = (process.argv[2] ?? "").split(",").filter(Boolean).map(Number);
const seg = Number(process.argv[3] ?? 60);
const saida = process.argv[4];
const ws = new WebSocket("ws://127.0.0.1:4800/ws");
ws.binaryType = "arraybuffer";
let bytes = 0;
const por = {};
ws.onmessage = (e) => {
  if (!(e.data instanceof ArrayBuffer)) return;
  bytes += e.data.byteLength;
  const n = new DataView(e.data).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(e.data, 4, n)));
  const p = (por[h.channel] ??= { quadros: 0, inf: [], model: "" });
  p.quadros++;
  if (h.stats?.inferMs) p.inf.push(h.stats.inferMs);
  if (h.stats?.model) p.model = h.stats.model;
};
ws.onopen = () => ws.send(JSON.stringify({ type: "assistir", channels: canais }));
setTimeout(() => {
  const mediana = (v) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : 0);
  const res = {
    canais,
    segundos: seg,
    mbps: +((bytes * 8) / seg / 1e6).toFixed(2),
    cameras: Object.fromEntries(
      Object.entries(por).map(([ch, p]) => [
        ch,
        { fps: +(p.quadros / seg).toFixed(1), inferMs: mediana(p.inf), model: p.model },
      ]),
    ),
  };
  console.log(JSON.stringify(res));
  if (saida) writeFileSync(saida, JSON.stringify(res, null, 2));
  ws.send(JSON.stringify({ type: "assistir", channels: [] }));
  setTimeout(() => process.exit(0), 300);
}, seg * 1000);
