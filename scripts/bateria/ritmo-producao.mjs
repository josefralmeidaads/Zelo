// Ritmo da detecção e idade da caixa na PRODUÇÃO (17/10), só assistindo como um painel (normal/JPEG):
// por câmera, inferências por segundo (instantes `bts` distintos que chegam nos quadros), fração do tempo
// em ritmo rápido (intervalo entre inferências < 150 ms), idade da caixa no quadro exibido (ts − bts) com
// veículo andando, e a velocidade de quem anda (fração do quadro/s). Leve: abre o ao vivo das câmeras pedidas.
// Uso: node scripts/bateria/ritmo-producao.mjs [segundos=120] [canais=1,2] [--porta=4800] [--saida=x.jsonl]
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const opc = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1] ?? d;
const SEG = Number(args[0] ?? 120);
const CAMS = (args[1] ?? "1,2").split(",").map(Number);
const PORTA = opc("porta", "4800");
const SAIDA = opc("saida", "");
const ws = new WebSocket(`ws://127.0.0.1:${PORTA}/ws`);
ws.binaryType = "arraybuffer";
let n = 0;
const por = Object.fromEntries(CAMS.map((c) => [c, { bts: [], idades: [], vels: [], ultimo: 0 }]));
ws.onopen = () => ws.send(JSON.stringify({ type: "assistir", channels: CAMS, confirma: true }));
ws.onmessage = (e) => {
  if (typeof e.data === "string") return;
  n++;
  if (n % 5 === 0) ws.send(`{"type":"recebi","n":${n}}`);
  const k = new DataView(e.data).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(e.data, 4, k)));
  const c = por[h.channel];
  if (!c || h.ponte || !h.bts) return;
  if (h.bts !== c.ultimo) {
    c.bts.push(h.bts);
    c.ultimo = h.bts;
  }
  const andam = (h.boxes ?? []).filter((b) => (b.cls === "CARRO" || b.cls === "MOTO") && (b.vx || b.vy));
  if (andam.length) {
    c.idades.push(h.ts - h.bts);
    for (const b of andam) c.vels.push(Math.hypot(b.vx ?? 0, b.vy ?? 0));
  }
};
const q = (v, p) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.floor(p * (s.length - 1))] * 1000) / 1000 : null;
};
setTimeout(() => {
  const res = { hora: new Date().toTimeString().slice(0, 8), segundos: SEG, quadros: n, cameras: {} };
  for (const [ch, c] of Object.entries(por)) {
    const iv = c.bts.slice(1).map((t, i) => t - c.bts[i]).filter((x) => x > 0 && x < 2000);
    const dur = c.bts.length > 1 ? (c.bts.at(-1) - c.bts[0]) / 1000 : 0;
    res.cameras[ch] = {
      inferencias_s: dur ? Math.round((100 * (c.bts.length - 1)) / dur) / 100 : 0,
      tempo_rapido_pct: iv.length ? Math.round((1000 * iv.filter((x) => x < 150).reduce((s, x) => s + x, 0)) / iv.reduce((s, x) => s + x, 0)) / 10 : 0,
      idade_ms_andando: { p50: q(c.idades, 0.5), p90: q(c.idades, 0.9), max: q(c.idades, 1), n: c.idades.length },
      velocidade: { p50: q(c.vels, 0.5), p90: q(c.vels, 0.9), max: q(c.vels, 1), n: c.vels.length },
    };
  }
  console.log(JSON.stringify(res));
  if (SAIDA) appendFileSync(SAIDA, JSON.stringify(res) + "\n");
  ws.send(JSON.stringify({ type: "assistir", channels: [] }));
  setTimeout(() => process.exit(0), 300);
}, SEG * 1000);
