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
  private buf = "";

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

    proc.stdout?.on("data", (chunk: Buffer) => {
      this.buf += chunk.toString("utf8");
      let nl: number;
      while ((nl = this.buf.indexOf("\n")) >= 0) {
        const line = this.buf.slice(0, nl).trim();
        this.buf = this.buf.slice(nl + 1);
        if (!line) continue;
        try {
          this.emit("message", JSON.parse(line));
        } catch {
          // linha não-JSON (log do Python) — ignora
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
