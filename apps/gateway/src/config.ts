import { config as loadEnv } from "dotenv";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

export const config = {
  port: num(process.env.ZELO_PORT, 4800),
  // Só esta máquina por padrão: o painel não tem senha. Acesso de fora (celular)
  // entra pelo `tailscale serve` (HTTPS, só o tailnet), que fala com 127.0.0.1.
  host: process.env.ZELO_HOST?.trim() || "127.0.0.1",
  channels: num(process.env.DVR_CHANNELS, 4),
  model: process.env.ZELO_MODEL ?? "yolo26n",
  // Opcional: modelo usado por canal quando a câmera entra em IR (ver detector/dianoite.py).
  modelNoite: process.env.ZELO_MODEL_NOITE?.trim() || undefined,
  device: process.env.ZELO_DEVICE ?? "AUTO",
  detectFps: num(process.env.ZELO_DETECT_FPS, 5),
  fonte: process.env.ZELO_VIDEO_FONTE ?? "principal",
  // Central de alarme (Intelbras pelo Cloud). Sem os dois, o Zelo segue sem alarme.
  alarme: { mac: process.env.ALARME_MAC, senha: process.env.ALARME_SENHA },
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
