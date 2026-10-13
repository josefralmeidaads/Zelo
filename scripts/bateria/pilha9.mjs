// Pilha de teste isolada com as 9 câmeras do teto (o cenário do cliente: 4 do DVR, a da
// chácara, mais duas iguais a ela, e duas "tipo Intelbras" de endereço próprio). Gateway na
// porta 4801, pasta de dados temporária; a produção (4800) fica no ar e intocada.
//   1–4  canais do DVR: gravações em laço (principal 720p H.265 + substream 352x240)
//   5–7  tipo CareCam: UM stream de 640x360 por RTSP (câmera de mentira), ao vivo normal em 352
//   8–9  tipo Intelbras fora do DVR: dois streams por RTSP (principal + substream)
// Detectam 1, 2, 3 e 5 (a 5 também cachorro); as 4 avisam (pessoas, veículos, zonas) para o
// serviço de push falso, que anota o atraso de cada aviso (linhas LAT). Central de alarme de
// mentira. Tudo isso só aqui: ZELO_AVISOS_SEMPRE nunca vai para a produção.
// Uso: HORA=dia|noite [FPS_MODO=auto|11..15] [RES_MODO=auto|inteira|menor] [CAMS=9] node scripts/bateria/pilha9.mjs
// Derrubar: powershell -File scripts/bateria/mata9.ps1     Passo a passo: docs/specs/nove-cameras.md
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const AQUI = import.meta.dirname;
const RAIZ = join(AQUI, "..", "..").replaceAll("\\", "/");
const G = `${RAIZ}/apps/detector/gravacoes`;
const HORA = process.env.HORA === "noite" ? "noite" : "dia";
const CAMS = Math.min(9, Math.max(5, Number(process.env.CAMS ?? 9)));
const DVR = {
  dia: ["dvr-dia-canal1", "dvr-dia-canal2", "dvr-loja-canal3", "dvr-dia4-canal4"],
  noite: ["dvr-noite-canal1", "dvr-noite-canal2", "dvr-c4noite2-canal4", "dvr-c4noite-canal4"],
}[HORA];
const CHACARA = HORA === "noite" ? "chacara-noite-sub.mkv" : "chacara-sub.mkv";
const FORA = { dia: ["dvr-placa-canal1", "dvr-ciclista-canal1"], noite: ["dvr-n1210-canal1", "dvr-n1210-canal2"] }[HORA];
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const sobe = (cmd, args, opts) => {
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
  p.stdout.on("data", (d) => process.stdout.write(d));
  p.stderr.on("data", (d) => process.stdout.write(d));
  return p;
};
sobe("node", ["--experimental-transform-types", "--no-warnings", "test/central-falsa.ts", "9915", "9916"], { cwd: `${RAIZ}/apps/gateway` });
sobe("node", [join(AQUI, "push-falso.mjs")], { cwd: AQUI });

const env = {
  ...process.env,
  ZELO_PORT: "4801",
  ZELO_DADOS: mkdtempSync(join(tmpdir(), "zelo-9c-")),
  DVR_CHANNELS: "4",
  ZELO_MAX_DETECCOES: "4",
  ALARME_MAC: "001122334455",
  ALARME_SENHA: "1234",
  ZELO_ALARME_NUVEM: "127.0.0.1:9915",
  ZELO_AVISOS_SEMPRE: "1", // só nesta pilha de teste, com push falso
  NODE_TLS_REJECT_UNAUTHORIZED: "0",
};
// nada da produção vaza para cá: as câmeras de endereço próprio são só as de mentira
for (let n = 1; n <= 9; n++) for (const v of ["RTSP", "CAMERA", "BUSCA", "VIVO_LARGURA", "ARQUIVO"]) env[`ZELO_${v}_${n}`] = "";
for (let i = 1; i <= 4; i++) env[`ZELO_ARQUIVO_${i}`] = `${G}/${DVR[i - 1]}.dav|${G}/sub2-${DVR[i - 1]}.mkv`;
const servidas = [];
const url = (porta) => `rtsp://teste:senha123@127.0.0.1:${porta}/v`;
for (let n = 5; n <= Math.min(7, CAMS); n++) {
  const porta = 8600 + n * 10;
  servidas.push(`${porta}=${G}/${CHACARA}`);
  env[`ZELO_RTSP_${n}`] = `${url(porta)}|${url(porta)}`; // duas URLs iguais = uma conexão só
  env[`ZELO_CAMERA_${n}`] = `|${["Chácara (teste)", "Garagem (teste)", "Entrada (teste)"][n - 5]}`;
  env[`ZELO_VIVO_LARGURA_${n}`] = "352";
}
for (let n = 8; n <= CAMS; n++) {
  const [a, b] = [8600 + n * 10 + 1, 8600 + n * 10 + 2];
  servidas.push(`${a}=${G}/${FORA[n - 8]}.dav`, `${b}=${G}/sub2-${FORA[n - 8]}.mkv`);
  env[`ZELO_RTSP_${n}`] = `${url(a)}|${url(b)}`;
  env[`ZELO_CAMERA_${n}`] = `|${["Recanto (teste)", "Nona (teste)"][n - 8]}`;
}
env.ZELO_CACHORRO = "5";
sobe(`${RAIZ}/apps/detector/.venv/Scripts/python.exe`, [`${RAIZ}/scripts/rtsp-teste.py`, ...servidas], { cwd: `${RAIZ}/apps/detector` });
await dorme(2500);
const inscricao = JSON.parse(readFileSync(join(AQUI, "inscricao.json"), "utf8"));
const gw = sobe("node", ["dist/index.js"], { cwd: `${RAIZ}/apps/gateway`, env });
writeFileSync(join(AQUI, "pilha9.pid"), String(gw.pid));

let ws;
for (let i = 0; i < 90 && !ws; i++) {
  try {
    const w = new WebSocket("ws://127.0.0.1:4801/ws");
    await new Promise((ok, erro) => ((w.onopen = ok), (w.onerror = erro)));
    ws = w;
  } catch {
    await dorme(1000);
  }
}
const diz = (m) => ws.send(JSON.stringify(m));
diz({ type: "modo", modo: process.env.MODO ?? "auto" });
if (process.env.RES_MODO) diz({ type: "fpsVivo", res: process.env.RES_MODO });
if (process.env.FPS_MODO) diz({ type: "fpsVivo", modo: process.env.FPS_MODO === "auto" ? "auto" : Number(process.env.FPS_MODO) });
diz({ type: "detectar", channel: 4, enabled: false });
await dorme(300);
diz({ type: "detectar", channel: 5, enabled: true });
diz({ type: "toggle", group: "animais", channel: 5, enabled: true });
diz({ type: "avisoAparelho", acao: "inscrever", inscricao });
const ZONAS = {
  invasao: [[0.0, 0.5], [0.5, 0.5], [0.5, 1.0], [0.0, 1.0]],
  campainha: [[0.5, 0.5], [1.0, 0.5], [1.0, 1.0], [0.5, 1.0]],
};
const cameras = {};
for (const ch of [1, 2, 3, 5]) {
  cameras[ch] = { pessoas: true, veiculos: true, sempre: true, ...(ch === 5 ? { animais: true } : {}) };
  for (const [zona, pontos] of Object.entries(ZONAS)) diz({ type: "zonaSalvar", channel: ch, zona, pontos });
}
diz({ type: "avisosCameras", cameras });
await dorme(500);
ws.close();
console.log(`PILHA9 NO AR: ${CAMS} câmeras, ${HORA}, porta 4801`);
