// A/B INTERCALADO da licença na PILHA DE TESTE com vídeo de verdade (16/10, Fase 0 do
// docs/prompt-otimizacao.md): ZELO_LICENCA=0 × ligada (ativa). A licença é de TESTE: chave criada
// pela ferramenta do dono numa pasta temporária e servida por um "GitHub Pages" de mentira neste
// processo; a chave da produção nunca entra (pilha9.mjs recusa licença sem PILHA_LICENCA_CHAVE).
// Por lado e rodada: partida (até "PILHA9 NO AR"), CPU/RAM do gateway e do detector (cpu-proc.ps1),
// GPU e RAM livre (recursos.ps1), quadros/s e travadas por câmera (fluidez.mjs), estado da licença
// na /saude da pilha. Detecta só a Garagem (como a fumaça leve): a pilha inteira não cabe ao lado
// da produção com ~600 MB livres, e a licença roda só no gateway.
// Uso: node scripts/bateria/ab-licenca-pilha.mjs [--rodadas 4] [--seg 45] [--aquece 20] [--det 6]
//      Saída: AB {...} por rodada em scripts/bateria/saida/ab-licenca-pilha.jsonl
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const AQUI = import.meta.dirname;
const RAIZ = join(AQUI, "..", "..");
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const RODADAS = Number(arg("rodadas", 4));
const SEG = Number(arg("seg", 45));
const AQUECE = Number(arg("aquece", 20));
const DET = arg("det", "6");
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const roda = promisify(execFile);
mkdirSync(join(AQUI, "saida"), { recursive: true });
const SAIDA = join(AQUI, "saida", "ab-licenca-pilha.jsonl");

// ── licença de teste ─────────────────────────────────────────────────
const ADMIN = mkdtempSync(join(tmpdir(), "zelo-admin-"));
const PUBLICA = mkdtempSync(join(tmpdir(), "zelo-pages-"));
const admin = (...a) =>
  execFileSync(process.execPath, ["--experimental-transform-types", "--no-warnings", join(RAIZ, "tools/licenca-admin/zelo-licenca.ts"), ...a], {
    env: { ...process.env, ZELO_LICENCA_ADMIN_DIR: ADMIN, ZELO_LICENCA_SENHA: "senha-so-deste-teste" },
    encoding: "utf8",
  });
let pedidos = 0;
const pages = createServer((req, res) => {
  pedidos++;
  try {
    const corpo = readFileSync(join(PUBLICA, req.url.split("?")[0]));
    const etag = `"${createHash("sha1").update(corpo).digest("hex").slice(0, 16)}"`;
    if (req.headers["if-none-match"] === etag) return res.writeHead(304, { etag }).end();
    res.writeHead(200, { etag }).end(corpo);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => pages.listen(0, "127.0.0.1", r));
admin("chaves", "criar");
admin("config", "--contato", "teste", "--base", `http://127.0.0.1:${pages.address().port}`, "--publicar-dir", PUBLICA);
const C = /c_[\w-]+/.exec(admin("cliente", "novo", "--nome", "AB pilha"))[0];
const s = admin("instalacao", "nova", "--cliente", C);
const I = /ZELO_LICENCA_INSTALACAO=(\S+)/.exec(s)[1];
admin("emitir", "--instalacao", I, "--ate", new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10));
admin("publicar");
const CHAVE = admin("chaves", "publica").trim();
const LADOS = {
  desligada: { ZELO_LICENCA: "0" },
  ligada: {
    PILHA_LICENCA_URL: /ZELO_LICENCA_URL=(\S+)/.exec(s)[1],
    PILHA_LICENCA_INSTALACAO: I,
    PILHA_LICENCA_CHAVE: CHAVE,
    ZELO_LICENCA_INICIO_S: "0", // consulta logo ao subir; a medida é o regime (a próxima seria em 24 h)
  },
};

// ── uma medida ───────────────────────────────────────────────────────
const derruba = () => {
  try {
    execFileSync("powershell", ["-NoProfile", "-File", join(AQUI, "mata9.ps1"), "-Rede"], { stdio: "ignore" });
  } catch {}
};
async function mede(lado, rodada) {
  derruba();
  await dorme(3000);
  const antes = pedidos;
  const env = { ...process.env, CENARIO: "real8", DET, ZELO_DUAS_LENTES: "6", TETO: "auto", ...LADOS[lado] };
  for (const k of ["PILHA_LICENCA_URL", "PILHA_LICENCA_INSTALACAO", "PILHA_LICENCA_CHAVE"]) if (!(k in LADOS[lado])) delete env[k];
  const t0 = performance.now();
  const p = spawn("node", [join(AQUI, "pilha9.mjs")], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  p.stdout.on("data", (d) => (log += d));
  p.stderr.on("data", (d) => (log += d));
  while (!log.includes("PILHA9 NO AR")) {
    if (log.includes("PILHA9 RECUSADA")) throw new Error(`pilha recusada: ${/PILHA9 RECUSADA.*/.exec(log)[0]}`);
    if (performance.now() - t0 > 150_000) throw new Error("pilha não subiu em 150 s");
    await dorme(200);
  }
  const partida_s = Math.round((performance.now() - t0) / 100) / 10;
  await dorme(AQUECE * 1000);
  const gw = readFileSync(join(AQUI, "pilha9.pid"), "utf8").trim();
  const [flu, cpu, rec] = await Promise.all([
    roda(process.execPath, ["--experimental-transform-types", "--no-warnings", join(AQUI, "fluidez.mjs"), `${lado}-${rodada}`, "--porta=4801", `--seg=${SEG}`]),
    roda("powershell", ["-NoProfile", "-File", join(AQUI, "cpu-proc.ps1"), gw, String(SEG)]),
    roda("powershell", ["-NoProfile", "-File", join(AQUI, "recursos.ps1"), gw, String(Math.floor(SEG / 4)), "3"]),
  ]);
  const saude = await fetch("http://127.0.0.1:4801/saude").then((r) => r.json()).catch(() => ({}));
  const f = JSON.parse(flu.stdout.trim().split("\n").at(-1));
  const r = {
    lado, rodada, hora: new Date().toLocaleTimeString("pt-BR"), partida_s,
    licenca: saude.licenca?.estado ?? "desligada", consultas_http: pedidos - antes,
    ...JSON.parse(cpu.stdout.trim()), ...JSON.parse(rec.stdout.trim()),
    qps_media: f.qps_media, travadas: f.travadas_total, pinta_travadas: f.pinta_travadas_total,
    qps: Object.fromEntries(Object.entries(f.cams).map(([c, v]) => [c, v.qps])),
    atraso_p50: Object.fromEntries(Object.entries(f.cams).map(([c, v]) => [c, v.atraso_p50])),
  };
  derruba();
  return r;
}

for (let r = 1; r <= RODADAS; r++) {
  const ordem = r % 2 ? ["desligada", "ligada"] : ["ligada", "desligada"]; // ninguém sempre primeiro
  for (const lado of ordem) {
    const m = await mede(lado, r);
    console.log(`AB ${JSON.stringify(m)}`);
    appendFileSync(SAIDA, JSON.stringify(m) + "\n");
  }
}
pages.close();
derruba();
