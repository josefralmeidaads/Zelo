// Mede o GATEWAY sozinho sob carga de vídeo (detector falso, sem câmera nem GPU): partida, CPU,
// memória, quadros/s entregues por câmera e atraso detector→painel (mesma máquina, mesmo relógio).
// Feito para comparar o gateway com e sem um recurso (ex.: licença ligada × desligada) e rodar em
// qualquer máquina, inclusive sem o DVR. NUNCA aponta para a produção: porta própria e pasta de
// dados temporária.
// Uso: node scripts/bateria/gateway-carga.mjs [--s 30] [--aquece 5] [--cams 8] [--fps 15] [--porta 4810]
//        [--env '{"ZELO_LICENCA_URL":"..."}'] [--rotulo nome]
// Saída: uma linha JSON (CARGA {...}) com as medidas; erros e o registro do gateway vão ao stderr.
import { execFile, execFileSync, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const AQUI = import.meta.dirname;
const RAIZ = join(AQUI, "..", "..");
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const S = Number(arg("s", 30));
const AQUECE = Number(arg("aquece", 5));
const CAMS = Number(arg("cams", 8));
const FPS = Number(arg("fps", 15));
const PORTA = Number(arg("porta", 4810));
const EXTRA = JSON.parse(arg("env", "{}"));
const ROTULO = arg("rotulo", "");
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

const env = {
  ...process.env,
  ZELO_PORT: String(PORTA),
  ZELO_HOST: "127.0.0.1",
  ZELO_DADOS: mkdtempSync(join(tmpdir(), "zelo-carga-")),
  DVR_CHANNELS: String(CAMS),
  DVR_HOST: "falso",
  ZELO_VIDEO_FONTE: "hibrido",
  ZELO_DETECTOR_CMD: JSON.stringify(["node", join(AQUI, "detector-falso.mjs")]),
  FALSO_CAMS: String(CAMS),
  FALSO_FPS: String(FPS),
  // sem alarme, sem push de verdade, sem licença (a não ser que --env ponha)
  ALARME_MAC: "",
  ALARME_SENHA: "",
  ZELO_LICENCA_URL: "",
  ...EXTRA,
};
const t0 = performance.now();
const gw = spawn(process.execPath, [join(RAIZ, "apps/gateway/dist/index.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
let registro = "";
gw.stdout.on("data", (d) => (registro += d));
gw.stderr.on("data", (d) => (registro += d));
const sai = (c) => {
  gw.kill();
  process.exit(c);
};

// Partida: até /saude responder
let saudeMs = null;
for (let i = 0; i < 200 && saudeMs === null; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${PORTA}/saude`);
    if (r.ok) saudeMs = performance.now() - t0;
  } catch {
    await dorme(25);
  }
}
if (saudeMs === null) {
  process.stderr.write(registro);
  console.error("gateway não subiu");
  sai(1);
}

// Linux lê /proc; no Windows (16/10) o PowerShell dá a CPU e o tasklist, mais leve, a RAM de cada segundo.
const WIN = process.platform === "win32";
const cpuDe = (pid) => {
  if (WIN) {
    const ps = `(Get-Process -Id ${pid}).TotalProcessorTime.TotalSeconds`;
    return Number(execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).trim().replace(",", "."));
  }
  const c = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
  return (Number(c[11]) + Number(c[12])) / 100; // utime + stime, s (CLK_TCK = 100)
};
const rssDe = async (pid) => {
  if (WIN) {
    // assíncrono: o síncrono travava o laço deste medidor (que faz o papel do painel) a cada segundo
    const { stdout: csv } = await promisify(execFile)("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8" });
    return Number(csv.split('","')[4].replace(/\D/g, "")) / 1024; // "123.456 K" (separador do idioma)
  }
  return Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1]) / 1024;
};

const ws = new WebSocket(`ws://127.0.0.1:${PORTA}/ws`);
ws.binaryType = "arraybuffer";
let medindo = false;
let primeiroQuadroMs = null;
let n = 0;
const porCam = new Map();
const atrasos = [];
const textos = new Map();
ws.onmessage = (ev) => {
  if (typeof ev.data === "string") {
    const t = JSON.parse(ev.data).type;
    textos.set(t, (textos.get(t) ?? 0) + 1);
    return;
  }
  n++;
  const buf = ev.data;
  const k = new DataView(buf).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, k)));
  if (primeiroQuadroMs === null) primeiroQuadroMs = performance.now() - t0;
  if (!medindo) return;
  porCam.set(h.channel, (porCam.get(h.channel) ?? 0) + 1);
  atrasos.push(Date.now() - h.ts);
};
await new Promise((r) => (ws.onopen = r));
const chans = Array.from({ length: CAMS }, (_, i) => i + 1);
ws.send(JSON.stringify({ type: "assistir", channels: chans, confirma: true }));
const conf = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ type: "recebi", n })), 100);

await dorme(AQUECE * 1000);
// A leitura de CPU no Windows bloqueia este processo ~1 s: fica FORA da janela dos quadros (a da
// CPU é a dela, pelos instantes das leituras).
const cpu0 = cpuDe(gw.pid);
const tc0 = performance.now();
await dorme(300); // quadros represados durante a leitura saem antes de contar
medindo = true;
const tm0 = performance.now();
let rssMax = 0;
const rss = [];
for (let i = 0; i < S; i++) {
  await dorme(1000);
  const r = await rssDe(gw.pid);
  rss.push(r);
  rssMax = Math.max(rssMax, r);
}
const dur = (performance.now() - tm0) / 1000;
medindo = false;
const cpu1 = cpuDe(gw.pid);
const durCpu = (performance.now() - tc0) / 1000;
clearInterval(conf);
ws.close();

const q = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null;
};
const fpsCam = Object.fromEntries([...porCam].sort((a, b) => a[0] - b[0]).map(([c, k]) => [c, +(k / dur).toFixed(2)]));
const out = {
  rotulo: ROTULO,
  s: +dur.toFixed(1),
  cams: CAMS,
  fps_alvo: FPS,
  partida_saude_ms: Math.round(saudeMs),
  partida_1o_quadro_ms: primeiroQuadroMs === null ? null : Math.round(primeiroQuadroMs),
  cpu_pct_nucleo: +(((cpu1 - cpu0) / durCpu) * 100).toFixed(2),
  rss_mb_mediana: +q(rss, 0.5).toFixed(1),
  rss_mb_max: +rssMax.toFixed(1),
  fps_por_camera: fpsCam,
  fps_min: Math.min(...Object.values(fpsCam)),
  atraso_ms: { n: atrasos.length, p50: q(atrasos, 0.5), p95: q(atrasos, 0.95), p99: q(atrasos, 0.99), max: q(atrasos, 1) },
  mensagens_texto: Object.fromEntries(textos),
};
console.log(`CARGA ${JSON.stringify(out)}`);
if (process.env.CARGA_REGISTRO === "1") process.stderr.write(registro);
sai(0);
