// Linha de base da PRODUÇÃO (16/10, Fase A do docs/prompt-otimizacao.md): só assiste, como um painel
// a mais. Fases intercaladas por rodada (a ordem gira): parado (ninguém deste medidor assistindo),
// 8 câmeras ao vivo no normal (JPEG) e no econômico (H.264). Em cada fase, ao mesmo tempo:
// fluidez.mjs (q/s, travadas na chegada e na pintura, atraso, kbps por câmera), cpu-proc.ps1 (CPU
// e RAM do detector e do gateway) e recursos.ps1 (GPU do detector, RAM livre, CPU da máquina).
// A CPU da máquina inclui o app do Claude rodando ao lado: vale só a dos processos do Zelo.
// Uso: node scripts/bateria/base-producao.mjs [--rodadas 3] [--seg 60] [--rotulo base]
//      Saída: medicoes/<data>_<rótulo>/base.jsonl (uma linha por fase e rodada)
import { execFile, execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const AQUI = import.meta.dirname;
const RAIZ = join(AQUI, "..", "..");
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const RODADAS = Number(arg("rodadas", 3));
const SEG = Number(arg("seg", 60));
const ROTULO = arg("rotulo", "base");
const roda = promisify(execFile);
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const d = new Date();
const pasta = join(RAIZ, "medicoes", `${d.toISOString().slice(0, 10)}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}_${ROTULO}`);
mkdirSync(pasta, { recursive: true });
const SAIDA = join(pasta, "base.jsonl");

// gateway da produção: node com dist/index.js que NÃO é o da pilha de teste (pilha9.pid)
const ps = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'dist[\\\\/]index' } | ForEach-Object { $_.ProcessId }`;
let pilha = "";
try {
  pilha = execFileSync("powershell", ["-NoProfile", "-Command", `Get-Content '${join(AQUI, "pilha9.pid")}'`], { encoding: "utf8" }).trim();
} catch {}
const gws = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).split(/\s+/).filter((p) => p && p !== pilha);
if (gws.length !== 1) throw new Error(`gateway da produção não identificado: ${gws.join(",") || "nenhum"}`);
const GW = gws[0];
console.log(`produção: gateway ${GW}; saída ${SAIDA}`);

async function fase(nome, rodada) {
  const vivo = nome !== "parado";
  const tarefas = [
    roda("powershell", ["-NoProfile", "-File", join(AQUI, "cpu-proc.ps1"), GW, String(SEG)]),
    roda("powershell", ["-NoProfile", "-File", join(AQUI, "recursos.ps1"), GW, String(Math.floor(SEG / 4)), "3"]),
  ];
  if (vivo)
    tarefas.push(
      roda(process.execPath, [
        "--experimental-transform-types", "--no-warnings", join(AQUI, "fluidez.mjs"), `${nome}-${rodada}`,
        "--porta=4800", `--seg=${SEG}`, "--aquece=6", ...(nome === "economico" ? ["--h264"] : []),
      ], { maxBuffer: 1 << 24 }),
    );
  const [cpu, rec, flu] = await Promise.all(tarefas);
  const r = { fase: nome, rodada, hora: new Date().toLocaleTimeString("pt-BR"), ...JSON.parse(cpu.stdout.trim()), ...JSON.parse(rec.stdout.trim()) };
  if (flu) r.fluidez = JSON.parse(flu.stdout.trim().split("\n").at(-1));
  appendFileSync(SAIDA, JSON.stringify(r) + "\n");
  console.log(`${nome}-${rodada}: detector ${r.detector_cpu}% ${r.detector_mb} MB · gateway ${r.gateway_cpu}% ${r.gateway_mb} MB · GPU ${r.gpu_detector}% · livre ${r.ram_livre_mb} MB` +
    (flu ? ` · ${r.fluidez.qps_media} q/s, travadas ${r.fluidez.travadas_total} (pintura ${r.fluidez.pinta_travadas_total})` : ""));
  await dorme(8000); // o ao vivo fecha (ZELO_VIVO_ESPERA_S) antes da próxima fase
}

const FASES = ["parado", "normal", "economico"];
for (let r = 1; r <= RODADAS; r++) {
  const ordem = [...FASES];
  for (let k = 0; k < (r - 1) % ordem.length; k++) ordem.push(ordem.shift());
  for (const f of ordem) await fase(f, r);
}
