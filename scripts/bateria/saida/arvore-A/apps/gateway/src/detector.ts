import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const detectorDir = resolve(here, "../../detector");
// Python da .venv chamado direto: sem `cmd` + `uv.exe` no meio (~30 MB a menos e
// partida mais rápida). Sem a .venv, cai no `uv run` (que também a cria/sincroniza).
const venvPython = resolve(
  detectorDir,
  process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python",
);

/**
 * Supervisiona o detector Python: inicia pela .venv (ou `uv run`), encaminha linhas NDJSON
 * (uma mensagem JSON por linha) como eventos 'message' e reinicia se cair.
 * Cada frame já chega com as caixas daquele frame — vídeo e overlay juntos.
 */
/** O que o gateway lê do cabeçalho de cada quadro para saber a quem mandar. */
export interface CabecalhoQuadro {
  channel: number;
  type?: "frame" | "video";
  key?: boolean;
  ponte?: boolean;
}

// Sem nenhum byte do detector por este tempo, ele é dado como travado. O sinal de vida vem
// a cada 5 s; 75 s cobre a carga do modelo na partida (o sinal só começa depois dela).
const SILENCIO_MS = 75_000;

// Só para teste (bateria do gateway, scripts/bateria/gateway-carga.mjs): troca o Python por outro
// programa que fala o mesmo protocolo, ex.: ZELO_DETECTOR_CMD='["node","detector-falso.mjs"]'.
function comandoDeTeste(): string[] | null {
  try {
    const v = JSON.parse(process.env.ZELO_DETECTOR_CMD ?? "null") as unknown;
    return Array.isArray(v) && v.length && v.every((x) => typeof x === "string") ? (v as string[]) : null;
  } catch {
    return null;
  }
}

export class Detector extends EventEmitter {
  private proc: ChildProcess | null = null;
  private stopped = false;
  private buf: Buffer = Buffer.alloc(0);
  // Espera antes de religar: dobra a cada queda rápida (até 60 s). Detector que não
  // sobe (DLL bloqueada, .env errado) não vira um loop de Python a cada 2 s.
  private espera = 2000;
  private subiuEm = 0;
  // Cão de guarda de fora: o detector manda um sinal de vida a cada 5 s. Em 11/10 ele ficou
  // parado 16 min com o processo vivo e nada o religou. Calado por SILENCIO_MS = travado:
  // mata o processo, e o "exit" abaixo o sobe de novo.
  ouvidoEm = 0;
  private calado = 0; // conferências seguidas em silêncio (2 = travado; 1 pode ser o PC acordando)
  private vigia: NodeJS.Timeout | undefined;

  start(): void {
    this.stopped = false;
    this.spawn();
  }

  private spawn(): void {
    if (this.stopped) return;
    // `python -m` em vez do entrypoint `zelo-detector.exe`: o Controle de Aplicativo
    // do Windows bloqueia os .exe que o uv gera na .venv (o python.exe dela é liberado).
    const teste = comandoDeTeste();
    const direto = existsSync(venvPython);
    const proc = teste
      ? spawn(teste[0], teste.slice(1), { stdio: ["pipe", "pipe", "inherit"] })
      : direto
      ? spawn(venvPython, ["-m", "zelo_detector", "--ndjson"], {
          cwd: detectorDir,
          stdio: ["pipe", "pipe", "inherit"],
        })
      : spawn("uv", ["run", "python", "-m", "zelo_detector", "--ndjson"], {
          cwd: detectorDir,
          stdio: ["pipe", "pipe", "inherit"],
          shell: process.platform === "win32",
        });
    this.proc = proc;
    this.subiuEm = Date.now();
    this.emit("spawn");

    // Registros [tipo 1 byte][u32 LE tamanho][dados]: J = JSON; F = quadro já no formato
    // binário do painel (só o cabeçalho pequeno é lido, para saber o canal; o JPEG passa
    // direto). Registro de tipo desconhecido = fluxo dessincronizado: descarta o buffer.
    this.buf = Buffer.alloc(0);
    this.ouvidoEm = Date.now();
    clearInterval(this.vigia);
    this.vigia = setInterval(() => {
      if (this.proc !== proc) return;
      if (Date.now() - this.ouvidoEm < SILENCIO_MS) {
        this.calado = 0;
        return;
      }
      if (++this.calado < 2) return;
      this.calado = 0;
      console.error(`[detector] calado há ${Math.round((Date.now() - this.ouvidoEm) / 1000)} s: encerrando para religar`);
      this.ouvidoEm = Date.now();
      proc.kill();
    }, 15_000);
    this.vigia.unref();
    proc.stdout?.on("data", (chunk: Buffer) => {
      this.ouvidoEm = Date.now();
      this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
      while (this.buf.length >= 5) {
        const tipo = this.buf[0];
        const n = this.buf.readUInt32LE(1);
        if (this.buf.length < 5 + n) break;
        const dados = this.buf.subarray(5, 5 + n);
        this.buf = this.buf.subarray(5 + n);
        if (tipo === 0x46 /* F */) {
          const cab = dados.readUInt32LE(0);
          // cabeçalho pequeno: canal e, no H.264, se é pacote de vídeo e quadro-chave
          this.emit("quadro", JSON.parse(dados.toString("utf8", 4, 4 + cab)) as CabecalhoQuadro, dados);
        } else if (tipo === 0x4a /* J */) {
          try {
            const msg = JSON.parse(dados.toString("utf8")) as { type?: string };
            if (msg.type !== "vivo") this.emit("message", msg); // sinal de vida: só para o cão de guarda
          } catch {
            /* JSON torto: ignora */
          }
        } else {
          this.buf = Buffer.alloc(0);
          break;
        }
      }
    });

    proc.on("exit", (code) => {
      this.proc = null;
      if (this.stopped) return;
      // Rodou mais de 1 min: queda isolada, volta rápido. Caiu logo: espera mais.
      this.espera = Date.now() - this.subiuEm > 60_000 ? 2000 : Math.min(this.espera * 2, 60_000);
      console.error(`[detector] saiu (code=${code}); reiniciando em ${this.espera / 1000}s`);
      setTimeout(() => this.spawn(), this.espera);
    });

    proc.on("error", (err) => {
      console.error(`[detector] erro ao iniciar: ${err.message}`);
    });
  }

  /** Envia um comando (ex.: toggle) ao detector via stdin, uma linha JSON. */
  send(obj: unknown): void {
    this.proc?.stdin?.write(`${JSON.stringify(obj)}\n`);
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.vigia);
    this.proc?.kill();
    this.proc = null;
  }
}
