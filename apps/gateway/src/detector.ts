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
export class Detector extends EventEmitter {
  private proc: ChildProcess | null = null;
  private stopped = false;
  private buf: Buffer = Buffer.alloc(0);

  start(): void {
    this.stopped = false;
    this.spawn();
  }

  private spawn(): void {
    if (this.stopped) return;
    // `python -m` em vez do entrypoint `zelo-detector.exe`: o Controle de Aplicativo
    // do Windows bloqueia os .exe que o uv gera na .venv (o python.exe dela é liberado).
    const direto = existsSync(venvPython);
    const proc = direto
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
    this.emit("spawn");

    // Registros [tipo 1 byte][u32 LE tamanho][dados]: J = JSON; F = quadro já no formato
    // binário do painel (só o cabeçalho pequeno é lido, para saber o canal; o JPEG passa
    // direto). Registro de tipo desconhecido = fluxo dessincronizado: descarta o buffer.
    this.buf = Buffer.alloc(0);
    proc.stdout?.on("data", (chunk: Buffer) => {
      this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
      while (this.buf.length >= 5) {
        const tipo = this.buf[0];
        const n = this.buf.readUInt32LE(1);
        if (this.buf.length < 5 + n) break;
        const dados = this.buf.subarray(5, 5 + n);
        this.buf = this.buf.subarray(5 + n);
        if (tipo === 0x46 /* F */) {
          const cab = dados.readUInt32LE(0);
          const { channel } = JSON.parse(dados.toString("utf8", 4, 4 + cab)) as { channel: number };
          this.emit("quadro", channel, dados);
        } else if (tipo === 0x4a /* J */) {
          try {
            this.emit("message", JSON.parse(dados.toString("utf8")));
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
      console.error(`[detector] saiu (code=${code}); reiniciando em 2s`);
      setTimeout(() => this.spawn(), 2000);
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
    this.proc?.kill();
    this.proc = null;
  }
}
