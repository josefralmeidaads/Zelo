// Simulação do controle de atraso (fluxo.ts) num 4G de verdade: banda que varia, paradas curtas
// da rádio (retransmissão, troca de célula) e confirmações que atrasam (o celular ocupado). É o
// que o enlace de mentira do fluxo.test.ts não tem — lá a rede é uma torneira de vazão fixa.
// Mostra, por cenário, quanto do vídeo chega e com que atraso. Sementes fixas: repetível.
// Rodar (dentro de apps/gateway): node --experimental-transform-types --no-warnings test/fluxo-lte.ts
import { Fluxo } from "../src/fluxo.ts";

const KB = 1000;

function sorteio(semente: number): () => number {
  let s = semente >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

export type Rede = {
  nome: string;
  kbps: [number, number]; // banda mínima e máxima; muda a cada `mudaMs`
  mudaMs: number;
  ms: number; // atraso por sentido
  paradaCadaMs: number; // 0 = sem paradas; senão uma a cada ~isto
  paradaMs: [number, number];
  ackMs: number; // atraso a mais, sorteado, em cada confirmação (celular ocupado + subida)
};

export const REDES: Rede[] = [
  { nome: "Wi-Fi (sem limite)", kbps: [500_000, 500_000], mudaMs: 1000, ms: 3, paradaCadaMs: 0, paradaMs: [0, 0], ackMs: 5 },
  { nome: "5G (50 Mbps, 20 ms)", kbps: [50_000, 50_000], mudaMs: 1000, ms: 20, paradaCadaMs: 0, paradaMs: [0, 0], ackMs: 10 },
  // O 4G do usuário em 13/10: 70 Mbps no pico, 60 ms de ping parado, 2 barras de sinal.
  { nome: "4G bom e nervoso (20–70 Mbps, 60 ms, paradas)", kbps: [20_000, 70_000], mudaMs: 400, ms: 60, paradaCadaMs: 900, paradaMs: [80, 260], ackMs: 60 },
  // 18/10: era 6–25 Mbps aqui e 2–8 Mbps no `scripts/rede4g.mjs`, que é a rede com que as
  // medidas de verdade são feitas. Com 3× mais banda do que a rede medida, a simulação nunca
  // chegava perto do congelamento que o dono relata. Agora os dois dizem a mesma coisa.
  { nome: "4G médio e nervoso (2–8 Mbps, 70 ms, paradas)", kbps: [2_000, 8_000], mudaMs: 400, ms: 70, paradaCadaMs: 700, paradaMs: [100, 350], ackMs: 80 },
  { nome: "4G bom parado (8 Mbps, 40 ms)", kbps: [8_000, 8_000], mudaMs: 1000, ms: 40, paradaCadaMs: 0, paradaMs: [0, 0], ackMs: 0 },
  { nome: "4G médio (3 Mbps, 70 ms, engasgos)", kbps: [3_000, 3_000], mudaMs: 1000, ms: 70, paradaCadaMs: 6000, paradaMs: [200, 600], ackMs: 0 },
  // O caso dos prints de 13/10: responde rápido, mas o caminho só leva 5 Mbps (porta 4907).
  { nome: "4G de resposta rápida e caminho estreito (5 Mbps, 11 ms)", kbps: [5_000, 5_000], mudaMs: 1000, ms: 11, paradaCadaMs: 0, paradaMs: [0, 0], ackMs: 0 },
  { nome: "4G ruim (1 Mbps, 120 ms, engasgos)", kbps: [1_000, 1_000], mudaMs: 1000, ms: 120, paradaCadaMs: 4000, paradaMs: [400, 1200], ackMs: 0 },
];

export type Fonte = { nome: string; fps: number; bytes: number; h264?: boolean };
export const FONTES: Fonte[] = [
  { nome: "normal, 7 câmeras (JPEG, ~15 Mbps)", fps: 105, bytes: 18 * KB },
  { nome: "normal, 1 câmera (JPEG, ~2,2 Mbps)", fps: 15, bytes: 18 * KB },
  { nome: "econômico, 7 câmeras (H.264, ~1,5 Mbps)", fps: 105, bytes: 1.2 * KB, h264: true },
];

export function roda(f: Fluxo, fonte: Fonte, rede: Rede, seg: number, semente = 7) {
  const rnd = sorteio(semente);
  let livreEm = 0;
  let kbps = rede.kbps[1];
  let mudaEm = 0;
  let paradaEm = rede.paradaCadaMs ? rede.paradaCadaMs * (0.5 + rnd()) : Infinity;
  const entregas: { em: number; n: number; enviado: number }[] = [];
  const acks: { em: number; n: number }[] = [];
  const atrasos: number[] = [];
  let env = 0;
  let pedidos = 0;
  let recebidos = 0;
  let ultAck = -1e9;
  let ackEm = 0;
  const passo = 1000 / fonte.fps;
  let proximo = 0;
  for (let t = 0; t < seg * 1000; t++) {
    if (t >= mudaEm) {
      kbps = rede.kbps[0] + (rede.kbps[1] - rede.kbps[0]) * rnd();
      mudaEm = t + rede.mudaMs * (0.5 + rnd());
    }
    if (t >= paradaEm) {
      livreEm = Math.max(livreEm, t) + rede.paradaMs[0] + (rede.paradaMs[1] - rede.paradaMs[0]) * rnd();
      paradaEm = t + rede.paradaCadaMs * (0.5 + rnd());
    }
    while (acks.length && acks[0]!.em <= t) f.recebeu(acks.shift()!.n, t);
    while (entregas.length && entregas[0]!.em <= t) {
      const e = entregas.shift()!;
      recebidos = e.n;
      if (t > 5000) atrasos.push(t - e.enviado);
    }
    if (recebidos > (acks.at(-1)?.n ?? 0) && (recebidos <= 16 || t - ultAck >= 100)) {
      ultAck = t;
      ackEm = Math.max(ackEm, t + rede.ms + rede.ackMs * rnd()); // em ordem, como no TCP
      acks.push({ em: ackEm, n: recebidos });
    }
    while (proximo <= t) {
      proximo += passo;
      if (t > 5000) pedidos++;
      const chave = fonte.h264 === true && env % 30 === 0;
      const bytes = chave ? fonte.bytes * 12 : fonte.bytes;
      if (f.passa(1 + (env % 7), false, false, bytes, false, t)) {
        env++;
        livreEm = Math.max(livreEm, t) + (bytes * 8) / kbps;
        entregas.push({ em: livreEm + rede.ms, n: env, enviado: t });
      }
    }
  }
  atrasos.sort((a, b) => a - b);
  const pct = (p: number) => Math.round(atrasos[Math.min(atrasos.length - 1, Math.floor(atrasos.length * p))] ?? 0);
  return { chegou: atrasos.length / Math.max(1, pedidos), mediana: pct(0.5), p95: pct(0.95), pior: pct(1) };
}

if (import.meta.url.endsWith(process.argv[1]?.replaceAll("\\", "/").split("/").pop() ?? "x")) {
  for (const fonte of FONTES) {
    console.log(`\n${fonte.nome}`);
    for (const rede of REDES) {
      const rs = [1, 2, 3].map((s) => {
        const f = new Fluxo();
        f.assiste([1, 2, 3, 4, 5, 6, 7], fonte.h264 === true, true);
        return roda(f, fonte, rede, 60, s);
      });
      const m = (k: "chegou" | "mediana" | "p95" | "pior") => rs.map((r) => r[k]).sort((a, b) => a - b)[1]!;
      console.log(
        `  ${rede.nome.padEnd(48)} chega ${(m("chegou") * 100).toFixed(0).padStart(3)}%  atraso mediana ${String(m("mediana")).padStart(4)} ms  p95 ${String(m("p95")).padStart(4)} ms  pior ${String(m("pior")).padStart(5)} ms`,
      );
    }
  }
}
