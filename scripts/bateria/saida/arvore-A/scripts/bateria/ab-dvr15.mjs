// A/B INTERCALADO (16/10): quanto o detector economizaria se o DVR mandasse o stream PRINCIPAL a 15
// quadros/s em vez de 30 — sem tocar no DVR. As mesmas gravações dos canais 1–4 recodificadas com o
// mesmo codificador, a mesma taxa de bits e quadro-chave a cada 2 s, uma a 30 e outra a 15 q/s
// (pastas --a30 e --a15, arquivos <gravação>.mkv); a pilha de teste lê de DVR_PRINCIPAL. Os 4 canais do
// DVR detectam (teto 4); com --vivo, um painel assiste às 8 câmeras durante a medida.
// Mede: CPU/RAM do detector e do gateway (cpu-proc.ps1), GPU e RAM livre (recursos.ps1).
// Uso: node scripts/bateria/ab-dvr15.mjs --a30 <pasta> --a15 <pasta> [--rodadas 4] [--seg 45] [--vivo]
import { execFile, execFileSync, spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const AQUI = import.meta.dirname;
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PASTAS = { "30": arg("a30"), "15": arg("a15") };
const RODADAS = Number(arg("rodadas", 4));
const SEG = Number(arg("seg", 45));
const VIVO = process.argv.includes("--vivo");
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const roda = promisify(execFile);
mkdirSync(join(AQUI, "saida"), { recursive: true });
const SAIDA = join(AQUI, "saida", `ab-dvr15${VIVO ? "-vivo" : ""}.jsonl`);
const derruba = () => {
  try {
    execFileSync("powershell", ["-NoProfile", "-File", join(AQUI, "mata9.ps1"), "-Rede"], { stdio: "ignore" });
  } catch {}
};

async function mede(lado, rodada) {
  derruba();
  await dorme(3000);
  const env = { ...process.env, CENARIO: "real8", DET: "1,2,3,4", TETO: "4", DVR_PRINCIPAL: PASTAS[lado] };
  const p = spawn("node", [join(AQUI, "pilha9.mjs")], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  p.stdout.on("data", (d) => (log += d));
  p.stderr.on("data", (d) => (log += d));
  const t0 = Date.now();
  while (!log.includes("PILHA9 NO AR")) {
    if (log.includes("PILHA9 RECUSADA")) throw new Error(/PILHA9 RECUSADA.*/.exec(log)[0]);
    if (Date.now() - t0 > 150_000) throw new Error("pilha não subiu em 150 s");
    await dorme(200);
  }
  await dorme(25_000); // câmeras abrindo, modelos carregados
  const gw = readFileSync(join(AQUI, "pilha9.pid"), "utf8").trim();
  const tarefas = [
    roda("powershell", ["-NoProfile", "-File", join(AQUI, "cpu-proc.ps1"), gw, String(SEG)]),
    roda("powershell", ["-NoProfile", "-File", join(AQUI, "recursos.ps1"), gw, String(Math.floor(SEG / 4)), "3"]),
  ];
  if (VIVO)
    tarefas.push(roda(process.execPath, ["--experimental-transform-types", "--no-warnings", join(AQUI, "fluidez.mjs"), `${lado}-${rodada}`, "--porta=4801", `--seg=${SEG}`]));
  const [cpu, rec, flu] = await Promise.all(tarefas);
  const saude = await fetch("http://127.0.0.1:4801/saude").then((r) => r.json()).catch(() => ({}));
  const r = {
    lado, rodada, hora: new Date().toLocaleTimeString("pt-BR"),
    ...JSON.parse(cpu.stdout.trim()), ...JSON.parse(rec.stdout.trim()),
    detectando: saude.teto?.ativas, problemas: saude.conexoes_com_problema,
  };
  if (flu) {
    const f = JSON.parse(flu.stdout.trim().split("\n").at(-1));
    Object.assign(r, { qps_media: f.qps_media, travadas: f.travadas_total, pinta_travadas: f.pinta_travadas_total });
  }
  derruba();
  return r;
}

for (let r = 1; r <= RODADAS; r++) {
  for (const lado of r % 2 ? ["30", "15"] : ["15", "30"]) {
    const m = await mede(lado, r);
    console.log(`AB ${JSON.stringify(m)}`);
    appendFileSync(SAIDA, JSON.stringify(m) + "\n");
  }
}
derruba();
