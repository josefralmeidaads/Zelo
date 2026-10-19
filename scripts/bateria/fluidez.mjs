// Fluidez do ao vivo câmera a câmera (15/10, etapa final): fica SEG segundos como um painel
// (confirma os quadros com `recebi`, igual ao painel) e anota, por câmera:
//   q/s recebidos; intervalo entre quadros na chegada (p50, p95, maior); travadas (intervalos
//   > 200 ms: o olho vê o vídeo parar) e tempo total travado; intervalo na SAÍDA do detector
//   (pelo `ts` do cabeçalho: separa o que é o detector do que é a rede); atraso (chegada − ts,
//   mesmo relógio só quando o medidor roda na máquina do Zelo); kbps.
// Com o relógio da câmera no cabeçalho (pts, 15/10) calcula também a PINTURA pelo compasso do
// painel (apps/panel/src/lib/compasso.ts, o mesmo código): intervalo entre quadros pintados,
// travadas e o atraso que o compasso acrescenta.
// Serve à produção (só assiste, como um painel) e à pilha de teste.
// Uso: node --experimental-transform-types --no-warnings scripts/bateria/fluidez.mjs <rótulo> [--porta=4800] [--host=127.0.0.1] [--seg=30]
//        [--h264] [--cams=1,2,3,4,5,6,7,8] [--aquece=4] [--saida=arquivo.jsonl]
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const rotulo = args[0] ?? "fluidez";
const opc = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1] ?? d;
const PORTA = Number(opc("porta", "4800"));
const HOST = opc("host", "127.0.0.1");
const SEG = Number(opc("seg", "30"));
const H264 = args.includes("--h264");
const CAMS = opc("cams", "1,2,3,4,5,6,7,8").split(",").map(Number);
const AQUECE = Number(opc("aquece", "4"));
const SAIDA = opc("saida", "");
// --traco=arquivo: grava a chegada de cada quadro ([câmera, pts, chegada ms]) para repassar depois
// pelo compasso com outros ajustes, nos mesmos dados (scripts/bateria/compasso-replay.mjs).
const TRACO = opc("traco", "");
const traco = [];
const TRAVA_MS = 200;
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (v, p) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] : null);
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

const { Compasso } = await import(new URL("../../apps/panel/src/lib/compasso.ts", import.meta.url).href);
const ws = new WebSocket(`ws://${HOST}:${PORTA}/ws`);
ws.binaryType = "arraybuffer";
await new Promise((ok, erro) => ((ws.onopen = ok), (ws.onerror = erro)));
let recebidos = 0;
let confirmadoEm = 0;
let medindo = false;
const cam = new Map(); // canal -> { chegadas:[], ts:[], atraso:[], bytes }
ws.onmessage = (e) => {
  if (typeof e.data === "string") return;
  recebidos++;
  const agora = performance.now();
  // como o painel: as 16 primeiras na hora, depois no máximo a cada 100 ms
  if (recebidos <= 16 || agora - confirmadoEm >= 100) {
    confirmadoEm = agora;
    ws.send(`{"type":"recebi","n":${recebidos}}`);
  }
  if (!medindo) return;
  const tam = new DataView(e.data).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(e.data, 4, tam)));
  if (h.ponte) return;
  let c = cam.get(h.channel);
  if (!c) cam.set(h.channel, (c = { chegadas: [], ts: [], atraso: [], bytes: 0, chaves: 0, comp: new Compasso(h.channel), pintas: [], segura: [], comPts: 0 }));
  c.chegadas.push(agora);
  if (Number.isFinite(h.pts)) {
    c.comPts++;
    if (TRACO) traco.push([h.channel, h.pts, Math.round(agora * 10) / 10]);
  }
  const em = Math.max(agora, c.comp.quando(h.pts, agora));
  c.pintas.push(em);
  c.segura.push(em - agora);
  c.ts.push(h.ts);
  c.atraso.push(Date.now() - h.ts);
  c.bytes += e.data.byteLength;
  if (h.key) c.chaves++;
};
ws.send(JSON.stringify({ type: "assistir", channels: CAMS, confirma: true, ...(H264 ? { h264: true } : {}) }));
await dorme(AQUECE * 1000);
medindo = true;
const t0 = performance.now();
await dorme(SEG * 1000);
medindo = false;
const dur = (performance.now() - t0) / 1000;
ws.send(JSON.stringify({ type: "assistir", channels: [] }));
await dorme(200);
ws.close();

const porCam = {};
for (const ch of CAMS) {
  const c = cam.get(ch);
  if (!c || c.chegadas.length < 2) {
    porCam[ch] = { qps: 0 };
    continue;
  }
  const iv = c.chegadas.slice(1).map((t, i) => t - c.chegadas[i]);
  const ivTs = c.ts.slice(1).map((t, i) => t - c.ts[i]);
  const travas = iv.filter((x) => x > TRAVA_MS);
  const pintas = [...c.pintas].sort((a, b) => a - b);
  const ivP = pintas.slice(1).map((t, i) => t - pintas[i]);
  const travasP = ivP.filter((x) => x > TRAVA_MS);
  porCam[ch] = {
    qps: r1(c.chegadas.length / dur),
    iv_p50: r1(pct(iv, 0.5)),
    iv_p95: r1(pct(iv, 0.95)),
    iv_max: Math.round(Math.max(...iv)),
    travadas: travas.length,
    travado_ms: Math.round(travas.reduce((a, b) => a + b, 0)),
    saida_p95: r1(pct(ivTs, 0.95)),
    saida_max: Math.round(Math.max(...ivTs)),
    atraso_p50: Math.round(pct(c.atraso, 0.5)),
    atraso_p95: Math.round(pct(c.atraso, 0.95)),
    kbps: Math.round((c.bytes * 8) / dur / 1000),
    com_pts: c.comPts === c.chegadas.length,
    // pintura pelo compasso (igual à chegada quando não há pts)
    pinta_p05: r1(pct(ivP, 0.05)),
    pinta_p50: r1(pct(ivP, 0.5)),
    pinta_p95: r1(pct(ivP, 0.95)),
    pinta_travadas: travasP.length,
    compasso_ms_p50: Math.round(pct(c.segura, 0.5)),
    compasso_ms_p95: Math.round(pct(c.segura, 0.95)),
  };
}
const todos = Object.values(porCam);
const r = {
  rotulo,
  modo: H264 ? "economico" : "normal",
  seg: Math.round(dur),
  hora: new Date().toLocaleTimeString("pt-BR"),
  qps_media: r1(todos.reduce((a, c) => a + (c.qps ?? 0), 0) / todos.length),
  travadas_total: todos.reduce((a, c) => a + (c.travadas ?? 0), 0),
  pinta_travadas_total: todos.reduce((a, c) => a + (c.pinta_travadas ?? 0), 0),
  cams: porCam,
};
console.log(JSON.stringify(r));
if (SAIDA) appendFileSync(SAIDA, JSON.stringify(r) + "\n");
if (TRACO) appendFileSync(TRACO, JSON.stringify({ rotulo, modo: r.modo, quadros: traco }) + "\n");
process.exit(0);
