// Detector de mentira para medir o GATEWAY sozinho (sem câmera, sem GPU, sem Python): fala o
// mesmo protocolo do detector (registros [tipo][u32 LE tamanho][dados] no stdout; J = JSON,
// F = quadro no formato binário do painel) e lê os comandos do gateway no stdin.
// Uso: o gateway o sobe com ZELO_DETECTOR_CMD='["node","scripts/bateria/detector-falso.mjs"]'.
// Variáveis: FALSO_CAMS (8), FALSO_FPS (15), FALSO_KB (tamanho do "JPEG", 20).
// Os bytes do "JPEG" são fixos: o gateway não olha dentro deles (só repassa).
import { watch } from "node:fs";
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

let vendo = new Set();
createInterface({ input: process.stdin }).on("line", (l) => {
  try {
    const m = JSON.parse(l);
    if (m.type === "assistir") vendo = new Set([...(m.channels ?? []), ...(m.h264 ?? [])]);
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

for (let ch = 1; ch <= CAMS; ch++) json({ type: "phase", channel: ch, phase: "streaming", stream: "deteccao" });
setInterval(() => json({ type: "vivo" }), 5000);

const seq = new Array(CAMS + 1).fill(0);
const t0 = performance.now();
setInterval(() => {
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
