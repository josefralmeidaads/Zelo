// Quanto tempo cada câmera fica SEM IMAGEM no celular, no ao vivo econômico (18/10).
//
// Por que existe: o `fluxo-lte.ts` chama `passa(..., video=false, chave=false, ...)` — ele mede
// atraso e vazão, mas nunca entra no caminho do H.264, que é onde está a armadilha do
// quadro-chave. O congelamento que o dono relata ("trava, fica sem imagem") não aparece no atraso
// mediano: aparece como BURACO, a câmera que some por segundos enquanto as outras andam.
//
// As 8 câmeras são as de verdade: 1–5 passam o H.264 como vem (quadro-chave a cada 2 s, e elas
// NÃO atendem pedido de chave), 6–8 são recodificadas no detector (HEVC), onde o quadro-chave
// sai a cada 6 s (ZELO_ECON_CHAVE_S) mas pode ser PEDIDO (`pede_chave`, com CHAVE_MIN_S = 0,5 s
// desde o último). O gateway pede uma chave sempre que descarta um pacote de vídeo
// (`pedeChaveNaPerda`, no máximo um pedido por câmera por segundo) — tudo isso está modelado
// aqui, porque é justamente a dança entre pedido e descarte que congela a imagem.
// O que se mede é o maior intervalo entre dois quadros ENTREGUES de cada câmera.
//
// Rodar (dentro de apps/gateway):
//   node --experimental-transform-types --no-warnings test/buracos-lte.ts [--json]
import { Fluxo } from "../src/fluxo.ts";
import { REDES, type Rede } from "./fluxo-lte.ts";

const KB = 1000;
const CAMS = 8;
const FPS = 15;
const CHAVE_MS = 2000; // câmeras 1–5: a chave é a da câmera, de 2 em 2 s
const RECOD = 6; // da câmera 6 em diante: recodificada no detector
const CHAVE_RECOD_MS = 6000; // ZELO_ECON_CHAVE_S = 6 s
const CHAVE_MIN_MS = 500; // CHAVE_MIN_S do recodificador
const PEDIDO_CADA_MS = 1000; // CHAVE_PERDA_MS do gateway
const COMUM = 1.5 * KB;
const CHAVE = 30 * KB; // quadro-chave do DVR, medido
const AQUECE_MS = 5000;

function sorteio(semente: number): () => number {
  let s = semente >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

export function roda(rede: Rede, seg: number, semente: number) {
  const rnd = sorteio(semente);
  const f = new Fluxo();
  f.assiste(Array.from({ length: CAMS }, (_, i) => i + 1), true, true);
  let livreEm = 0;
  let kbps = rede.kbps[1];
  let mudaEm = 0;
  let paradaEm = rede.paradaCadaMs ? rede.paradaCadaMs * (0.5 + rnd()) : Infinity;
  const entregas: { em: number; n: number; ch: number }[] = [];
  const acks: { em: number; n: number }[] = [];
  let env = 0;
  let recebidos = 0;
  let ultAck = -1e9;
  let ackEm = 0;
  const ultimo = new Array<number>(CAMS + 1).fill(AQUECE_MS);
  const pior = new Array<number>(CAMS + 1).fill(0);
  const buracos = new Array<number>(CAMS + 1).fill(0);
  const chegou = new Array<number>(CAMS + 1).fill(0);
  const passo = 1000 / FPS;
  const proximo = new Array<number>(CAMS + 1).fill(0);
  const chaveEm = new Array<number>(CAMS + 1).fill(-1e9); // última chave de cada câmera
  const pedidoEm = new Array<number>(CAMS + 1).fill(-1e9); // último pedido do gateway
  const pedida = new Array<boolean>(CAMS + 1).fill(false);
  let chavesGastas = 0;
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
      if (t > AQUECE_MS) {
        const vao = t - ultimo[e.ch]!;
        if (vao > pior[e.ch]!) pior[e.ch] = vao;
        if (vao >= 1000) buracos[e.ch]!++;
        chegou[e.ch]!++;
      }
      ultimo[e.ch] = t;
    }
    if (recebidos > (acks.at(-1)?.n ?? 0) && (recebidos <= 16 || t - ultAck >= 100)) {
      ultAck = t;
      ackEm = Math.max(ackEm, t + rede.ms + rede.ackMs * rnd());
      acks.push({ em: ackEm, n: recebidos });
    }
    for (let ch = 1; ch <= CAMS; ch++) {
      if (proximo[ch]! > t) continue;
      proximo[ch] = proximo[ch]! + passo;
      let chave: boolean;
      if (ch < RECOD) {
        // 1–5: a chave é a da câmera, de 2 em 2 s, defasada. Pedido não muda nada.
        chave = (t + ch * 250) % CHAVE_MS < passo;
      } else {
        // 6–8: recodificada. Chave pelo relógio OU a pedido, nunca antes de CHAVE_MIN_MS.
        chave =
          t - chaveEm[ch]! >= CHAVE_RECOD_MS || (pedida[ch]! && t - chaveEm[ch]! >= CHAVE_MIN_MS);
      }
      if (chave) {
        chaveEm[ch] = t;
        pedida[ch] = false;
        chavesGastas++;
      }
      const bytes = chave ? CHAVE : COMUM;
      if (f.passa(ch, true, chave, bytes, false, t)) {
        env++;
        livreEm = Math.max(livreEm, t) + (bytes * 8) / kbps;
        entregas.push({ em: livreEm + rede.ms, n: env, ch });
      } else if (t - pedidoEm[ch]! >= PEDIDO_CADA_MS) {
        pedidoEm[ch] = t; // o gateway pede chave a cada descarte (uma por segundo por câmera)
        pedida[ch] = true;
      }
    }
  }
  const seg2 = seg - AQUECE_MS / 1000;
  return {
    qps: +(chegou.slice(1).reduce((a, b) => a + b, 0) / CAMS / seg2).toFixed(1),
    pior: Math.max(...pior.slice(1)),
    buracos: buracos.slice(1).reduce((a, b) => a + b, 0),
    semImagem: pior.slice(1).filter((p) => p >= 3000).length,
    resgates: f.resgates ?? 0,
    chaves: chavesGastas,
  };
}

const linhas = REDES.map((rede) => {
  const rs = [1, 2, 3].map((s) => roda(rede, 45, s));
  const m = <K extends keyof (typeof rs)[0]>(k: K) => rs.map((r) => r[k]).sort((a, b) => a - b)[1]!;
  return { rede: rede.nome, qps: m("qps"), pior: m("pior"), buracos: m("buracos"), semImagem: m("semImagem"), resgates: m("resgates"), chaves: m("chaves") };
});
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(linhas));
} else {
  for (const l of linhas) {
    console.log(
      `  ${l.rede.padEnd(48)} ${String(l.qps).padStart(5)} q/s  maior buraco ${String(l.pior).padStart(5)} ms  buracos>1s ${String(l.buracos).padStart(4)}  câmeras paradas>3s ${l.semImagem}  chaves ${String(l.chaves).padStart(4)}  resgates ${l.resgates}`,
    );
  }
}
