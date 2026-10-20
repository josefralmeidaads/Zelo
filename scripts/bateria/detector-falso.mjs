// Detector de mentira para medir o GATEWAY sozinho (sem câmera, sem GPU, sem Python): fala o
// mesmo protocolo do detector (registros [tipo][u32 LE tamanho][dados] no stdout; J = JSON,
// F = quadro no formato binário do painel) e lê os comandos do gateway no stdin.
// Uso: o gateway o sobe com ZELO_DETECTOR_CMD='["node","scripts/bateria/detector-falso.mjs"]'.
// Variáveis: FALSO_CAMS (8), FALSO_FPS (15), FALSO_KB (tamanho do "JPEG", 20).
// Os bytes do "JPEG" são fixos: o gateway não olha dentro deles (só repassa).
// FALSO_REAL=1 (teste do painel no navegador, 16/10): JPEGs de verdade (FALSO_JPEG_DIR, um quadro
// por arquivo), e cada ao vivo que abre imita o detector: fase "conectando", quadros da "ponte"
// (sem relógio, 5/s) por FALSO_ABRE_MS (700), depois "streaming" com o relógio da câmera (pts) e os
// quadros chegando aos pares (como pela rede); quem deixa de ser visto fecha em 8 s.
import { readFileSync, readdirSync, watch } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const CAMS = Number(process.env.FALSO_CAMS ?? 8);
const FPS = Number(process.env.FALSO_FPS ?? 15);
const KB = Number(process.env.FALSO_KB ?? 20);
const jpeg = Buffer.alloc(KB * 1024, 0xab);
const enc = new TextEncoder();

function registro(tipo, dados) {
  const cab = Buffer.alloc(5);
  cab[0] = tipo;
  cab.writeUInt32LE(dados.length, 1);
  process.stdout.write(Buffer.concat([cab, dados]));
}
const json = (o) => registro(0x4a, Buffer.from(JSON.stringify(o)));

const REAL = process.env.FALSO_REAL === "1";
const ABRE_MS = Number(process.env.FALSO_ABRE_MS ?? 700);
// FALSO_MUDO="8": câmeras cujo ao vivo diz "streaming" mas nunca manda quadro (testar o diagnóstico)
const MUDO = new Set((process.env.FALSO_MUDO ?? "").split(",").filter(Boolean).map(Number));
const DETECTAM = new Set((process.env.FALSO_DETECTAM ?? "1,2,3,4,5").split(",").map(Number));
const jpegs = REAL
  ? readdirSync(process.env.FALSO_JPEG_DIR)
      .filter((f) => f.endsWith(".jpg"))
      .sort()
      .map((f) => readFileSync(join(process.env.FALSO_JPEG_DIR, f)))
  : [];
// por câmera: quando o ao vivo abre (ms), base do relógio, quando fecha (deixou de ser visto)
const vivo = new Map();

let vendo = new Set();
// Rede (20/10): imita a sonda do rede.py. FALSO_REDE_DESVIO="1" marca essas câmeras como
// "responde direto mas está indo pelo Tailscale" — é o conflito que o modo de rede resolve.
let redeModo = "automatico";
const DESVIO = new Set((process.env.FALSO_REDE_DESVIO ?? "1").split(",").filter(Boolean).map(Number));
function dizRede() {
  json({
    type: "rede",
    modo: redeModo,
    quando: Date.now(),
    cameras: Array.from({ length: CAMS }, (_, i) => {
      const ch = i + 1;
      // em "local" a câmera com caminho direto passa a ser alcançada direto
      const direto = redeModo === "local" && DESVIO.has(ch);
      return {
        channel: ch,
        host: `10.0.0.${30 + ch}`,
        caminho: direto ? "direto" : "tailscale",
        ms: 10 + ch,
        candidatos: ch === 1 ? 2 : 1,
        ...(DESVIO.has(ch) && !direto ? { desvio: true } : {}),
      };
    }),
  });
}

createInterface({ input: process.stdin }).on("line", (l) => {
  try {
    const m = JSON.parse(l);
    if (m.type === "redeModo") {
      if (typeof m.modo === "string") redeModo = m.modo;
      dizRede();
    }
    if (m.type === "assistir") {
      const novo = new Set([...(m.channels ?? []), ...(m.h264 ?? [])]);
      if (REAL) mudaVendo(novo);
      vendo = novo;
    }
  } catch {
    /* linha torta */
  }
});

// SIGUSR1 = alerta de zona (invasão) de verdade na câmera FALSO_ZONA_CANAL (3): para testar o que
// depende de alerta (ex.: a licença libera o ao vivo dessa câmera para o celular). O Windows não tem
// SIGUSR1: lá (e em qualquer sistema) escrever no arquivo FALSO_ZONA_ARQ faz o mesmo.
const zona = () => {
  const ch = Number(process.env.FALSO_ZONA_CANAL ?? 3);
  const ts = Date.now();
  json({ type: "zona", channel: ch, zona: "invasao", visita: `${ch}-i-${ts}`, ts });
};
if (process.platform !== "win32") process.on("SIGUSR1", zona);
if (process.env.FALSO_ZONA_ARQ) {
  // fs.watch avisa mais de uma vez por escrita: um alerta a cada 500 ms no máximo
  let ultimo = 0;
  watch(process.env.FALSO_ZONA_ARQ, () => {
    if (Date.now() - ultimo < 500) return;
    ultimo = Date.now();
    zona();
  });
}

function mudaVendo(novo) {
  const agora = performance.now();
  for (const ch of novo) {
    const v = vivo.get(ch);
    if (v && v.fecha === null) continue; // já aberto
    if (v && agora < v.fecha) {
      v.fecha = null; // voltou a ser visto antes de fechar: continua aberto
      continue;
    }
    vivo.set(ch, { abre: agora + ABRE_MS, base: Math.round(Math.random() * 1e6), fecha: null, disse: false });
    json({ type: "phase", channel: ch, phase: "conectando", stream: "video" });
  }
  for (const [ch, v] of vivo) if (!novo.has(ch) && v.fecha === null) v.fecha = agora + 8000;
}
if (REAL) {
  setInterval(() => {
    const agora = performance.now();
    for (const [ch, v] of vivo) {
      if (v.fecha !== null && agora >= v.fecha) {
        vivo.delete(ch);
        json({ type: "phase", channel: ch, phase: "parado", stream: "video" });
      }
    }
  }, 200);
}

for (let ch = 1; ch <= CAMS; ch++)
  if (!REAL || DETECTAM.has(ch)) json({ type: "phase", channel: ch, phase: "streaming", stream: "deteccao" });
setInterval(() => json({ type: "vivo" }), 5000);

const seq = new Array(CAMS + 1).fill(0);
const t0 = performance.now();
function quadro(ch, extra) {
  const img = REAL ? jpegs[(seq[ch] + ch * 7) % jpegs.length] : jpeg;
  const header = {
    type: "frame",
    channel: ch,
    seq: ++seq[ch],
    ts: Date.now(),
    boxes: [{ x: 0.1, y: 0.1, w: 0.1, h: 0.2, label: "PESSOA", conf: 0.8 }],
    stats: { width: 352, height: 240, fps: FPS, codec: "h264", decodeMs: 1, encodeMs: 1, inferMs: 10, detectFps: 5, device: "GPU", model: "falso" },
    ...extra,
  };
  const cab = enc.encode(JSON.stringify(header));
  const dados = Buffer.alloc(4 + cab.length + img.length);
  dados.writeUInt32LE(cab.length, 0);
  dados.set(cab, 4);
  dados.set(img, 4 + cab.length);
  registro(0x46, dados);
}
if (REAL) {
  // ponte: 5/s enquanto o ao vivo abre (só quem detecta); ao vivo: 15/s, aos pares a cada 133 ms
  let tique = 0;
  setInterval(() => {
    tique++;
    const agora = performance.now();
    for (const ch of vendo) {
      const v = vivo.get(ch);
      if (!v || ch < 1 || ch > CAMS) continue;
      if (agora < v.abre) {
        if (DETECTAM.has(ch) && !MUDO.has(ch) && tique % 3 === 0) quadro(ch, { ponte: true });
        continue;
      }
      if (!v.disse) {
        v.disse = true;
        json({ type: "phase", channel: ch, phase: "streaming", stream: "video" });
      }
      if (tique % 2 === 0 && !MUDO.has(ch)) {
        const pts = v.base + Math.round((agora - v.abre) / 66.7) * 66.7;
        quadro(ch, { pts: Math.round(pts - 66.7) });
        quadro(ch, { pts: Math.round(pts) });
      }
    }
  }, 1000 / FPS);
} else setInterval(() => {
  for (const ch of vendo) {
    if (ch < 1 || ch > CAMS) continue;
    const header = {
      type: "frame",
      channel: ch,
      seq: ++seq[ch],
      ts: Date.now(),
      pts: Math.round(performance.now() - t0),
      boxes: [{ x: 0.1, y: 0.1, w: 0.1, h: 0.2, label: "PESSOA", conf: 0.8 }],
      stats: { width: 352, height: 240, fps: FPS, codec: "h264", decodeMs: 1, encodeMs: 1, inferMs: 10, detectFps: 5, device: "GPU", model: "falso" },
    };
    const cab = enc.encode(JSON.stringify(header));
    const dados = Buffer.alloc(4 + cab.length + jpeg.length);
    dados.writeUInt32LE(cab.length, 0);
    dados.set(cab, 4);
    dados.set(jpeg, 4 + cab.length);
    registro(0x46, dados);
  }
}, 1000 / FPS);
