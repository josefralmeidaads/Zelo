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
// DVR_RTSP=1 + RTSP_ATRASO_MS=60: canais 1–4 por RTSP com a ida e volta do caminho real (abrir.mjs).
// CENARIO=real8: as 8 do cliente (abaixo). CENARIO=real7: as 7 câmeras de hoje com gravações de 13/10 manhã (1–3 do DVR, a 5 da
// chácara, 6 Garagem e 7 Recanto, estas duas em HEVC de um stream só). DET="1,2,3,5,6,7"
// escolhe quem detecta (na ordem) e TETO=4|6|auto o teto de detecção.
// Derrubar: powershell -File scripts/bateria/mata9.ps1     Passo a passo: docs/specs/nove-cameras.md
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { freemem, tmpdir } from "node:os";
import { join } from "node:path";

// Guarda da produção (13/10, noite): a pilha ocupa ~350–450 MB e roda AO LADO da produção. Com menos
// de 400 MB livres ela empurraria a máquina para a RAM crítica (o detector de produção passaria ao
// 26n e pausaria câmeras). Recusa; RAM_MIN=0 desliga (só com a produção parada).
const RAM_MIN = Number(process.env.RAM_MIN ?? 400);
const LIVRE = Math.round(freemem() / 1e6);
if (LIVRE < RAM_MIN) {
  console.log(`PILHA9 RECUSADA: RAM livre ${LIVRE} MB (mínimo ${RAM_MIN}); feche programas ou espere`);
  process.exit(2);
}

const AQUI = import.meta.dirname;
const RAIZ = join(AQUI, "..", "..").replaceAll("\\", "/");
const G = `${RAIZ}/apps/detector/gravacoes`;
const HORA = process.env.HORA === "noite" ? "noite" : "dia";
// CENARIO=real8 (14/10): as 8 câmeras do cliente = real7 + a 8 "Casa da Roça" (Xiongmai, HEVC 640x720,
// um stream só; no teste, a gravação da Garagem da tarde — ver abaixo).
const REAL8 = process.env.CENARIO === "real8";
const REAL7 = process.env.CENARIO === "real7" || REAL8;
const CAMS = REAL8 ? 8 : REAL7 ? 7 : Math.min(9, Math.max(5, Number(process.env.CAMS ?? 9)));
const DET = (process.env.DET ?? "1,2,3,5").split(",").map(Number).filter(Boolean);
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
  ZELO_MAX_DETECCOES: "6",
  ALARME_MAC: "001122334455",
  ALARME_SENHA: "1234",
  ZELO_ALARME_NUVEM: "127.0.0.1:9915",
  ZELO_AVISOS_SEMPRE: "1", // só nesta pilha de teste, com push falso
  NODE_TLS_REJECT_UNAUTHORIZED: "0",
  // Licença: nunca a da produção (o .env traz o endereço e a instalação de verdade e o gateway tem a
  // chave pública compilada). Desligada, salvo licença de TESTE em PILHA_LICENCA_URL/_INSTALACAO/_CHAVE.
  ZELO_LICENCA_URL: process.env.PILHA_LICENCA_URL ?? "",
  ZELO_LICENCA_INSTALACAO: process.env.PILHA_LICENCA_INSTALACAO ?? "",
  ZELO_LICENCA_CHAVE: process.env.PILHA_LICENCA_CHAVE ?? "",
};
if (env.ZELO_LICENCA_URL && !env.ZELO_LICENCA_CHAVE) {
  console.log("PILHA9 RECUSADA: licença de teste sem PILHA_LICENCA_CHAVE (cairia na chave da produção)");
  process.exit(2);
}
// nada da produção vaza para cá: as câmeras de endereço próprio são só as de mentira
for (let n = 1; n <= 9; n++) for (const v of ["RTSP", "CAMERA", "BUSCA", "VIVO_LARGURA", "ARQUIVO"]) env[`ZELO_${v}_${n}`] = "";
const DVR_REAL = ["dvr-m1310-canal1", "dvr-m1310-canal2", "dvr-m1310-canal3", "dvr-dia4-canal4"];
const servidas = [];
const url = (porta) => `rtsp://teste:senha123@127.0.0.1:${porta}/v`;
// DVR_RTSP=1 (14/10): os canais 1–4 vêm por RTSP de mentira (principal + substream, como o DVR)
// em vez de lidos do arquivo, para medir o tempo de abrir o ao vivo; com RTSP_ATRASO_MS=60 cada
// pedido RTSP paga a ida e volta do Tailscale até o escritório.
const DVR_RTSP = process.env.DVR_RTSP === "1";
for (let i = 1; i <= 4; i++) {
  const a = REAL7 ? DVR_REAL[i - 1] : DVR[i - 1];
  if (DVR_RTSP) {
    const [p, s] = [8600 + i * 10 + 1, 8600 + i * 10 + 2];
    // SUB_GOP=2|4 (14/10): substream recodificado com quadro-chave a cada 2 ou 4 s (simula mudar o
    // "intervalo de quadro I" do substream no DVR); sem ela, a gravação do substream como veio.
    const sub = process.env.SUB_GOP ? `sub2g${process.env.SUB_GOP}-${a}` : `sub2-${a}`;
    servidas.push(`${p}=${G}/${a}.dav`, `${s}=${G}/${sub}.mkv`);
    env[`ZELO_RTSP_${i}`] = `${url(p)}|${url(s)}`;
    env[`ZELO_ARQUIVO_${i}`] = "";
  } else if (process.env.DVR_PRINCIPAL) {
    // DVR_PRINCIPAL=<pasta> (16/10): stream de detecção dos canais 1–4 lido de <pasta>/<gravação>.mkv
    // (ex.: as mesmas gravações recodificadas a 30 e a 15 q/s, para medir o DVR a 15 sem tocar nele).
    env[`ZELO_ARQUIVO_${i}`] = `${process.env.DVR_PRINCIPAL}/${a}.mkv|${G}/sub2-${a}.mkv`;
  } else env[`ZELO_ARQUIVO_${i}`] = `${G}/${a}.dav|${G}/sub2-${a}.mkv`;
  // PILHA_ARQUIVO_<n>=<gravação> (17/10): o canal lê esta gravação nos dois papéis (ex.: as de 16/10 dos
  // canais 1 e 2 para medir o custo do ritmo rápido com o trânsito de verdade)
  if (process.env[`PILHA_ARQUIVO_${i}`]) {
    const f = process.env[`PILHA_ARQUIVO_${i}`];
    env[`ZELO_ARQUIVO_${i}`] = `${f}|${f}`;
    env[`ZELO_RTSP_${i}`] = "";
  }
}
for (let n = 5; n <= Math.min(7, CAMS); n++) {
  const porta = 8600 + n * 10;
  servidas.push(`${porta}=${G}/${REAL7 ? `cam${n}-1310-manha.mkv` : CHACARA}`);
  env[`ZELO_RTSP_${n}`] = `${url(porta)}|${url(porta)}`; // duas URLs iguais = uma conexão só
  env[`ZELO_CAMERA_${n}`] = `|${["Chácara (teste)", "Garagem (teste)", REAL7 ? "Recanto (teste)" : "Entrada (teste)"][n - 5]}`;
  env[`ZELO_VIVO_LARGURA_${n}`] = "352";
}
if (REAL8) {
  // A gravação da própria câmera 8 sai com 27% dos quadros indecodificáveis (o gravador perde os
  // quadros-chave da Xiongmai, que chegam sem dts): no lugar dela, a Garagem da tarde (mesmo tipo,
  // HEVC 640x720, decodifica inteira).
  servidas.push(`8680=${G}/cam6-1310-tarde.mkv`);
  env.ZELO_RTSP_8 = `${url(8680)}|${url(8680)}`;
  env.ZELO_CAMERA_8 = "|Casa da Roça (teste)";
  env.ZELO_VIVO_LARGURA_8 = "352";
}
for (let n = 8; n <= (REAL8 ? 0 : CAMS); n++) {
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
if (process.env.TETO) diz({ type: "tetoDeteccao", modo: process.env.TETO === "auto" ? "auto" : Number(process.env.TETO) });
for (const ch of [1, 2, 3, 4, 5, 6, 7, 8, 9]) if (!DET.includes(ch)) diz({ type: "detectar", channel: ch, enabled: false });
await dorme(300);
for (const ch of DET) diz({ type: "detectar", channel: ch, enabled: true });
diz({ type: "toggle", group: "animais", channel: 5, enabled: true });
diz({ type: "avisoAparelho", acao: "inscrever", inscricao });
const ZONAS = {
  invasao: [[0.0, 0.5], [0.5, 0.5], [0.5, 1.0], [0.0, 1.0]],
  campainha: [[0.5, 0.5], [1.0, 0.5], [1.0, 1.0], [0.5, 1.0]],
};
const cameras = {};
for (const ch of DET) {
  cameras[ch] = { pessoas: true, veiculos: true, sempre: true, ...(ch === 5 ? { animais: true } : {}) };
  for (const [zona, pontos] of Object.entries(ZONAS)) diz({ type: "zonaSalvar", channel: ch, zona, pontos });
}
diz({ type: "avisosCameras", cameras });
await dorme(500);
ws.close();
console.log(`PILHA9 NO AR: ${CAMS} câmeras, ${HORA}, porta 4801`);
