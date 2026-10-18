// Tempo para abrir o ao vivo (14/10): do pedido "assistir" até o 1º quadro que o painel consegue
// mostrar (JPEG, ou H.264 a partir de um quadro-chave). Mede cada câmera "fria" (ninguém assistia
// havia mais que ZELO_VIVO_ESPERA_S, então o stream do ao vivo estava fechado) e o "Todas ao vivo"
// (as câmeras pedidas de uma vez). Confirma os quadros como o painel (recebi).
// Só contra a pilha de teste (4801, ou a rede lenta de mentira 49xx na frente dela). Para o tempo
// ser o do DVR, suba a pilha com DVR_RTSP=1 RTSP_ATRASO_MS=60 (ver pilha9.mjs).
// Uso: node scripts/bateria/abrir.mjs <rótulo> [--porta=4801] [--cams=7] [--rodadas=3] [--h264]
//        [--espera=10] [--saida=arquivo.jsonl]
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const rotulo = args[0] ?? "abrir";
const opc = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1] ?? d;
const PORTA = Number(opc("porta", "4801"));
const CAMS = Number(opc("cams", "7"));
const RODADAS = Number(opc("rodadas", "3"));
const H264 = args.includes("--h264");
const ESPERA = Number(opc("espera", "10")) * 1000;
const SAIDA = opc("saida", "");
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (v, p) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] : null);

const ws = new WebSocket(`ws://127.0.0.1:${PORTA}/ws`);
ws.binaryType = "arraybuffer";
await new Promise((ok, erro) => ((ws.onopen = ok), (ws.onerror = erro)));
let recebidos = 0;
let espera = null; // { canais: Set, t0, tempos: {} , ok }
ws.onmessage = (e) => {
  if (typeof e.data === "string") return;
  recebidos++;
  ws.send(JSON.stringify({ type: "recebi", n: recebidos }));
  if (!espera) return;
  const tam = new DataView(e.data).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(e.data, 4, tam)));
  const mostra = h.type === "frame" || h.key === true;
  if (!mostra || !espera.canais.has(h.channel) || h.channel in espera.tempos) return;
  espera.tempos[h.channel] = Date.now() - espera.t0;
  if (Object.keys(espera.tempos).length === espera.canais.size) espera.ok();
};
const assiste = (canais) =>
  ws.send(JSON.stringify({ type: "assistir", channels: canais, confirma: true, ...(H264 ? { h264: true } : {}) }));

async function abre(canais, prazo = 15000) {
  const tempos = {};
  await new Promise((ok) => {
    espera = { canais: new Set(canais), t0: Date.now(), tempos, ok };
    assiste(canais);
    setTimeout(ok, prazo);
  });
  espera = null;
  assiste([]);
  return tempos;
}

const porCam = {};
const todas = [];
const lista = Array.from({ length: CAMS }, (_, i) => i + 1);
assiste([]);
await dorme(ESPERA);
for (let r = 0; r < RODADAS; r++) {
  for (const c of lista) {
    const t = await abre([c]);
    (porCam[c] ??= []).push(t[c] ?? null);
    await dorme(ESPERA);
  }
  todas.push(await abre(lista));
  await dorme(ESPERA);
}
ws.close();
const valido = (v) => v.filter((x) => x != null);
const r = {
  rotulo,
  porta: PORTA,
  modo: H264 ? "economico" : "normal",
  uma_ms_mediana: Object.fromEntries(lista.map((c) => [c, pct(valido(porCam[c]), 0.5)])),
  uma_ms_todas: Object.fromEntries(lista.map((c) => [c, porCam[c]])),
  todas_ms_mediana: Object.fromEntries(lista.map((c) => [c, pct(valido(todas.map((t) => t[c] ?? null)), 0.5)])),
  todas_ultima_ms: todas.map((t) => Math.max(...lista.map((c) => t[c] ?? 15000))),
  falhas: lista.reduce((n, c) => n + porCam[c].filter((x) => x == null).length, 0),
};
console.log(JSON.stringify(r));
if (SAIDA) appendFileSync(SAIDA, JSON.stringify(r) + "\n");
process.exit(0);
