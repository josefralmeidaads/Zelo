import { MAX_DETECCOES } from "@zelo/protocol";
import { config as loadEnv } from "dotenv";
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lerLocais } from "./locais.js";

// Carrega o .env da raiz do monorepo (…/Zelo/.env), onde quer que o gateway rode.
function findEnv(): string | undefined {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const candidate = resolve(dir, ".env");
    if (existsSync(candidate)) return candidate;
    dir = dirname(dir);
  }
  return undefined;
}

loadEnv({ path: findEnv() });

const num = (v: string | undefined, def: number) =>
  v && !Number.isNaN(Number(v)) ? Number(v) : def;

// Teto de câmeras do painel (espelha detector/config.py:MAX_CAMERAS).
const MAX_CAMERAS = 9;

// Câmeras -> nome: uma por canal do DVR, mais ZELO_CAMERA_<n>="<canal do DVR>|<nome>" e as
// de endereço próprio (ZELO_RTSP_<n>, com o nome em ZELO_CAMERA_<n>="|<nome>"). Espelha
// detector/config.py:_cameras. Numeração contínua a partir de 1. O gateway só olha se a
// ZELO_RTSP_<n> existe: a URL (com a senha) é assunto do detector.
function cameras(dvrCanais: number): Record<number, string> {
  const nomes: Record<number, string> = {};
  for (let ch = 1; ch <= dvrCanais; ch++) nomes[ch] = `Canal ${ch}`;
  for (let n = 1; n <= MAX_CAMERAS; n++) {
    if (/^rtsps?:\/\//i.test(process.env[`ZELO_RTSP_${n}`]?.trim() ?? "")) nomes[n] ??= `Canal ${n}`;
    const valor = process.env[`ZELO_CAMERA_${n}`]?.trim();
    if (!valor) continue;
    const [canal, ...resto] = valor.split("|");
    if (Number.isNaN(Number(canal))) continue;
    nomes[n] = resto.join("|").trim() || `Canal ${n}`;
  }
  const out: Record<number, string> = {};
  for (let n = 1; nomes[n] !== undefined && n <= MAX_CAMERAS; n++) out[n] = nomes[n];
  return out;
}

const nomes = cameras(num(process.env.DVR_CHANNELS, 4));
// Câmeras de endereço próprio com busca (ZELO_BUSCA_<n> = a rede dela; ver detector/busca.py).
// O gateway só precisa saber quais são, para o painel mostrar o botão.
const busca = Object.keys(nomes)
  .map(Number)
  .filter(
    (n) =>
      /^rtsps?:\/\//i.test(process.env[`ZELO_RTSP_${n}`]?.trim() ?? "") &&
      Boolean(process.env[`ZELO_BUSCA_${n}`]?.trim()),
  );

// Onde cada uma é procurada, só para o painel mostrar ("Garagem · 192.168.1.0/24").
const buscaFaixa: Record<number, string> = Object.fromEntries(
  busca.map((n) => [n, process.env[`ZELO_BUSCA_${n}`]?.trim() ?? ""]),
);

// Câmeras com a opção de detectar cachorro: ZELO_CACHORRO="5,…"; sem ela, as câmeras fora do
// DVR (ZELO_RTSP_<n>) — hoje, a da chácara. Nas outras o grupo "animais" nem pode ser ligado.
const cachorroEnv = process.env.ZELO_CACHORRO?.trim();
const animais = Object.keys(nomes)
  .map(Number)
  .filter((n) =>
    cachorroEnv !== undefined
      ? cachorroEnv.split(",").map(Number).includes(n)
      : /^rtsps?:\/\//i.test(process.env[`ZELO_RTSP_${n}`]?.trim() ?? ""),
  );

// Locais vigiados (locais.ts): ZELO_LOCAIS="Escritório=1,2,3,4,6,7;Chácara=5,8". Um local sem
// nenhuma câmera transmitindo por ZELO_LOCAL_FORA_S (padrão 5 min) avisa no celular; a volta
// avisa depois de ZELO_LOCAL_VOLTA_S (padrão 60 s) de pé. Sem ZELO_LOCAIS: nada.
const locais = lerLocais(process.env.ZELO_LOCAIS, Object.keys(nomes).length);

// Licença de uso (licenca.ts, docs/licenciamento.md): liga só com o endereço da licença desta
// instalação, o identificador dela e a chave pública (licenca-chave.ts ou ZELO_LICENCA_CHAVE).
// ZELO_LICENCA=0 desliga (comparação com e sem; o .env fica na conta de administrador do dono).
const licencaUrl = process.env.ZELO_LICENCA_URL?.trim() || "";
const licencaInstalacao = process.env.ZELO_LICENCA_INSTALACAO?.trim() || "";

export const config = {
  port: num(process.env.ZELO_PORT, 4800),
  // Só esta máquina por padrão: o painel não tem senha. Acesso de fora (celular)
  // entra pelo `tailscale serve` (HTTPS, só o tailnet), que fala com 127.0.0.1.
  host: process.env.ZELO_HOST?.trim() || "127.0.0.1",
  channels: Object.keys(nomes).length,
  nomes,
  busca,
  buscaFaixa,
  animais,
  locais,
  localForaS: Math.max(10, num(process.env.ZELO_LOCAL_FORA_S, 300)),
  localVoltaS: Math.max(0, num(process.env.ZELO_LOCAL_VOLTA_S, 60)),
  model: process.env.ZELO_MODEL ?? "yolo26n",
  // Opcional: modelo usado por canal quando a câmera entra em IR (ver detector/dianoite.py).
  modelNoite: process.env.ZELO_MODEL_NOITE?.trim() || undefined,
  device: process.env.ZELO_DEVICE ?? "AUTO",
  detectFps: num(process.env.ZELO_DETECT_FPS, 5),
  // Câmeras com detecção ao mesmo tempo. Padrão 4 (orçamento medido da GPU). Subir só com
  // medida: ZELO_MAX_DETECCOES=8 foi medido em 11/10 (ver docs/relatorio-2026-10-11.md).
  maxDeteccoes: Math.min(16, Math.max(1, Math.round(num(process.env.ZELO_MAX_DETECCOES, MAX_DETECCOES)))),
  fonte: process.env.ZELO_VIDEO_FONTE ?? "principal",
  // Central de alarme (Intelbras pelo Cloud). Sem os dois, o Zelo segue sem alarme.
  alarme: {
    mac: process.env.ALARME_MAC,
    senha: process.env.ALARME_SENHA,
    // Vigia (vigia.ts): de quanto em quanto a central é lida para o estado chegar sozinho.
    // Com painel visível / sem painel, mas com aparelho que quer o aviso do alarme. 0 = não lê.
    vigiaS: Math.max(0, num(process.env.ZELO_ALARME_VIGIA_S, 10)),
    vigiaFundoS: Math.max(0, num(process.env.ZELO_ALARME_VIGIA_FUNDO_S, 30)),
    // Só para teste: "host:porta" de uma central de mentira no lugar do Cloud da Intelbras.
    nuvem: process.env.ZELO_ALARME_NUVEM?.trim() || undefined,
  },
  licenca: {
    ligada: process.env.ZELO_LICENCA !== "0" && /^https?:\/\//i.test(licencaUrl) && Boolean(licencaInstalacao),
    url: licencaUrl,
    instalacao: licencaInstalacao,
    chave: process.env.ZELO_LICENCA_CHAVE?.trim() || "",
    maquina: hostname(),
    // consulta normal / com renovação pendente / 1ª depois de subir (s)
    consultaS: Math.max(600, num(process.env.ZELO_LICENCA_CONSULTA_S, 86_400)),
    pendenteS: Math.max(15, num(process.env.ZELO_LICENCA_PENDENTE_S, 60)),
    inicioS: Math.max(0, num(process.env.ZELO_LICENCA_INICIO_S, 30)),
  },
  dvr: {
    host: process.env.DVR_HOST ?? "",
    user: process.env.DVR_USER ?? "admin",
    rtspPort: num(process.env.DVR_RTSP_PORT, 554),
    subtype: num(process.env.DVR_SUBTYPE, 1),
    // senha fica só no ambiente; nunca logar nem expor pela API/WS
    hasPassword: Boolean(process.env.DVR_PASSWORD),
  },
};

export type ZeloConfig = typeof config;
