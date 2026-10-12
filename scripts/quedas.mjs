// Vigia de quedas: fica ligado ao gateway como um painel que NÃO pede vídeo e anota cada
// mudança de estado das conexões das câmeras (a da detecção e a do ao vivo), com a hora.
// Não abre stream nenhum: custo ~0. No fim diz, por câmera, quantas quedas houve, quanto
// tempo ficou fora e o maior buraco.
// Uso: node scripts/quedas.mjs [minutos=10] [saida.jsonl] [porta=4800]
import { appendFileSync } from "node:fs";

const MIN = Number(process.argv[2] ?? 10);
const SAIDA = process.argv[3];
const PORTA = Number(process.argv[4] ?? 4800);
const ws = new WebSocket(`ws://127.0.0.1:${PORTA}/ws`);
const hora = (t = Date.now()) => new Date(t).toLocaleTimeString("pt-BR");
const estado = new Map(); // "canal/stream" -> { fase, desde, quedas, fora, maior }
const linhas = [];

function anota(o) {
  linhas.push(o);
  if (SAIDA) appendFileSync(SAIDA, `${JSON.stringify(o)}\n`);
}

ws.onmessage = (e) => {
  if (typeof e.data !== "string") return;
  const m = JSON.parse(e.data);
  if (m.type === "busca") return anota({ t: Date.now(), hora: hora(), busca: m });
  if (m.type !== "phase") return;
  const chave = `${m.channel}/${m.stream ?? "video"}`;
  const agora = Date.now();
  const s = estado.get(chave) ?? { fase: "", desde: agora, quedas: 0, fora: 0, maior: 0, caiu: 0 };
  if (s.fase === "streaming" && m.phase !== "streaming" && m.phase !== "parado") {
    s.quedas++;
    s.caiu = agora;
  }
  if (m.phase === "streaming" && s.caiu) {
    const d = agora - s.caiu;
    s.fora += d;
    s.maior = Math.max(s.maior, d);
    s.caiu = 0;
  }
  if (m.phase === "parado") s.caiu = 0; // fechado de propósito não é queda
  if (m.phase !== s.fase) anota({ t: agora, hora: hora(agora), canal: m.channel, stream: m.stream ?? "video", fase: m.phase, detalhe: m.detail });
  s.fase = m.phase;
  estado.set(chave, s);
};
ws.onerror = () => {
  console.error("sem gateway na porta", PORTA);
  process.exit(1);
};

setTimeout(() => {
  const agora = Date.now();
  const res = {};
  for (const [chave, s] of [...estado].sort()) {
    if (s.caiu) {
      s.fora += agora - s.caiu;
      s.maior = Math.max(s.maior, agora - s.caiu);
    }
    res[chave] = { quedas: s.quedas, fora_s: +(s.fora / 1000).toFixed(1), maior_s: +(s.maior / 1000).toFixed(1), agora: s.fase };
  }
  console.log(JSON.stringify({ minutos: MIN, de: hora(agora - MIN * 60_000), ate: hora(agora), cameras: res }));
  for (const l of linhas.filter((l) => l.fase === "erro").slice(-12)) console.log(`  ${l.hora} câmera ${l.canal} ${l.stream}: ${l.detalhe ?? ""}`);
  process.exit(0);
}, MIN * 60_000);
