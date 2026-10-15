// Licença de ponta a ponta, sem tocar na produção: a ferramenta do dono (tools/licenca-admin) cria
// chave, cliente e instalação numa pasta temporária, emite uma licença VENCIDA e publica numa pasta
// servida por um servidor HTTP local (o "GitHub Pages" de mentira). Sobe o gateway buildado com o
// detector falso (8 câmeras) e confere, com um painel desta máquina e um "de fora" (celular pelo
// tailscale serve: X-Forwarded-For):
//   1. suspensa: o painel local vê as 8 câmeras; o de fora não recebe vídeo e é avisado
//   2. renovação publicada SEM tocar em nada: quanto tempo até o de fora voltar a ver (alvo ~1 min)
//   3. revogação + "verificar agora" pelo painel: reconhecida na hora
//   4. hospedagem fora do ar: o estado se mantém, o painel local não perde nada
// Uso: node scripts/bateria/licenca-ponta.mjs      (precisa de: pnpm --filter @zelo/gateway build)
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const AQUI = import.meta.dirname;
const RAIZ = join(AQUI, "..", "..");
const WebSocket = createRequire(join(RAIZ, "apps/gateway/package.json"))("ws");
const PORTA_GW = 4811;
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const resultado = {};
const falhas = [];
const confere = (ok, oQue) => {
  console.log(`${ok ? "ok  " : "FALHA"} ${oQue}`);
  if (!ok) falhas.push(oQue);
};

// ── ferramenta do dono, numa pasta temporária ──
const ADMIN = mkdtempSync(join(tmpdir(), "zelo-admin-"));
const PUBLICA = mkdtempSync(join(tmpdir(), "zelo-pages-"));
const envAdmin = { ...process.env, ZELO_LICENCA_ADMIN_DIR: ADMIN, ZELO_LICENCA_SENHA: "senha-so-deste-teste" };
const admin = (...a) =>
  execFileSync(process.execPath, ["--experimental-transform-types", "--no-warnings", join(RAIZ, "tools/licenca-admin/zelo-licenca.ts"), ...a], {
    env: envAdmin,
    encoding: "utf8",
  });

// ── "GitHub Pages" de mentira (ETag como o de verdade) ──
let pedidos = 0;
let foraDoAr = false;
const pages = createServer((req, res) => {
  pedidos++;
  if (foraDoAr) return res.writeHead(503).end();
  try {
    const corpo = readFileSync(join(PUBLICA, decodeURIComponent(req.url.split("?")[0])));
    const etag = `"${createHash("sha1").update(corpo).digest("hex").slice(0, 16)}"`;
    if (req.headers["if-none-match"] === etag) return res.writeHead(304, { etag }).end();
    res.writeHead(200, { etag, "content-type": "application/json" }).end(corpo);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => pages.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${pages.address().port}`;

admin("chaves", "criar");
const PUB = admin("chaves", "publica").trim();
admin("config", "--contato", "WhatsApp (11) 90000-0000", "--base", BASE, "--publicar-dir", PUBLICA);
const C = /c_[\w-]+/.exec(admin("cliente", "novo", "--nome", "Cliente de Teste"))[0];
const saidaInst = admin("instalacao", "nova", "--cliente", C); // etapas padrão: 7 → 15 → 30 dias
const I = /ZELO_LICENCA_INSTALACAO=(\S+)/.exec(saidaInst)[1];
const URL_LIC = /ZELO_LICENCA_URL=(\S+)/.exec(saidaInst)[1];
const diaBr = (ms) => new Date(ms - 3 * 3600_000).toISOString().slice(0, 10);
admin("emitir", "--instalacao", I, "--ate", diaBr(Date.now() - 20 * 86_400_000)); // vencida há 20 dias
admin("publicar");

// ── gateway de teste ──
const DADOS = mkdtempSync(join(tmpdir(), "zelo-gw-"));
// duas fotos de aviso guardadas: uma de pessoa e uma de invasão (zona)
const FOTO_P = `1-p-${Date.now() - 60_000}`;
const FOTO_I = `3-i-${Date.now() - 60_000}`;
mkdirSync(join(DADOS, ".zelo-eventos"), { recursive: true });
for (const f of [FOTO_P, FOTO_I]) writeFileSync(join(DADOS, ".zelo-eventos", `${f}.jpg`), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
const foto = async (id, deFora) =>
  (await fetch(`http://127.0.0.1:${PORTA_GW}/eventos/${id}.jpg`, deFora ? { headers: { "x-forwarded-for": "100.64.0.9" } } : {})).status;
const gw = spawn(process.execPath, [join(RAIZ, "apps/gateway/dist/index.js")], {
  env: {
    ...process.env,
    ZELO_PORT: String(PORTA_GW),
    ZELO_DADOS: DADOS,
    DVR_CHANNELS: "8",
    DVR_HOST: "falso",
    ZELO_VIDEO_FONTE: "hibrido",
    ALARME_MAC: "",
    ALARME_SENHA: "",
    ZELO_DETECTOR_CMD: JSON.stringify(["node", join(AQUI, "detector-falso.mjs")]),
    ZELO_LICENCA_URL: URL_LIC,
    ZELO_LICENCA_INSTALACAO: I,
    ZELO_LICENCA_CHAVE: PUB,
    ZELO_LICENCA_INICIO_S: "0",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let registro = "";
gw.stdout.on("data", (d) => (registro += d));
gw.stderr.on("data", (d) => (registro += d));
const fim = (c) => {
  gw.kill();
  pages.close();
  if (c) console.log(registro);
  process.exit(c);
};
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(`http://127.0.0.1:${PORTA_GW}/saude`)).ok) break;
  } catch {
    await dorme(50);
  }
}

function painel(deFora) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORTA_GW}/ws`, deFora ? { headers: { "x-forwarded-for": "100.64.0.9", host: "zelo.tail.ts.net" } } : {});
  const p = { ws, quadros: 0, porCam: new Set(), licenca: null, ultimoQuadroEm: 0 };
  ws.on("message", (d, bin) => {
    if (bin) {
      p.quadros++;
      p.ultimoQuadroEm = Date.now();
      const k = d.readUInt32LE(0);
      p.porCam.add(JSON.parse(d.toString("utf8", 4, 4 + k)).channel);
      return;
    }
    const m = JSON.parse(d.toString());
    if (m.type === "licenca") p.licenca = m;
  });
  ws.on("open", () => ws.send(JSON.stringify({ type: "assistir", channels: [1, 2, 3, 4, 5, 6, 7, 8] })));
  return p;
}
const local = painel(false);
const fora = painel(true);
await dorme(3000); // 1ª consulta (ZELO_LICENCA_INICIO_S=0) + 3 s de vídeo

// 1. suspensa
confere(local.licenca?.estado === "suspensa", `licença vencida há 20 dias = suspensa (painel recebeu "${local.licenca?.estado}")`);
confere(local.porCam.size === 8 && local.quadros > 200, `painel local vê as 8 câmeras (${local.porCam.size} câmeras, ${local.quadros} quadros)`);
confere(fora.quadros === 0, `painel de fora sem vídeo (${fora.quadros} quadros)`);
confere(fora.licenca?.videoRemotoBloqueado === true, "painel de fora avisado (videoRemotoBloqueado)");
confere(/WhatsApp/.test(fora.licenca?.mensagem ?? ""), `mensagem com o contato: "${fora.licenca?.mensagem}"`);
const saude = await (await fetch(`http://127.0.0.1:${PORTA_GW}/saude`)).json();
confere(saude.licenca?.estado === "suspensa", "/saude mostra a licença");
// etapas (20 dias de atraso): ao vivo + avisos + fotos no celular; ajustes ainda livres
confere(
  ["video_remoto", "avisos_objeto", "fotos_remotas"].every((r) => fora.licenca?.suspensos.includes(r)) && !fora.licenca?.suspensos.includes("ajustes"),
  `20 dias de atraso: suspensos ${fora.licenca?.suspensos.join(", ")}; próxima etapa ${fora.licenca?.proximaEtapa?.suspende?.join(", ")}`,
);
confere((await foto(FOTO_P, true)) === 403 && (await foto(FOTO_P, false)) === 200, "foto de aviso de pessoa: bloqueada no celular, aberta no PC");
confere((await foto(FOTO_I, true)) === 200, "foto de alerta de invasão: aberta no celular mesmo suspensa");
// 35 dias de atraso: ajustes também (o painel muda a chave, o gateway recusa e devolve o estado)
admin("emitir", "--instalacao", I, "--ate", diaBr(Date.now() - 35 * 86_400_000));
admin("publicar");
local.ws.send(JSON.stringify({ type: "licencaVerificar" }));
for (let i = 0; i < 50 && !local.licenca?.suspensos.includes("ajustes"); i++) await dorme(100);
confere(local.licenca?.suspensos.includes("ajustes"), "35 dias de atraso: ajustes suspensos");
let estadoVolta = null;
local.ws.on("message", (d, bin) => {
  if (!bin && JSON.parse(d.toString()).type === "estado") estadoVolta = JSON.parse(d.toString());
});
local.ws.send(JSON.stringify({ type: "detectar", channel: 8, enabled: true }));
await dorme(500);
confere(estadoVolta && !estadoVolta.detectar.includes(8), `ajuste recusado e estado devolvido (detecção continua ${estadoVolta?.detectar?.join(",")})`);
const l35 = local.quadros;
await dorme(1000);
confere(local.quadros - l35 > 100, "35 dias de atraso: o PC continua vendo as câmeras");

// 2. renovação publicada, sem tocar em nada
admin("pagamento", "--instalacao", I, "--ref", "pix teste");
admin("renovar", "--instalacao", I);
admin("publicar");
const publicadaEm = Date.now();
const pedidosAntes = pedidos;
while (fora.quadros === 0 && Date.now() - publicadaEm < 120_000) await dorme(200);
resultado.renovacao_reconhecida_s = +((Date.now() - publicadaEm) / 1000).toFixed(1);
confere(fora.quadros > 0, `renovação reconhecida sozinha em ${resultado.renovacao_reconhecida_s} s (alvo: ≤ ~72 s = 60 s ± 20%)`);
confere(fora.licenca?.estado === "ativa" && fora.licenca?.renovadaEm, `painel de fora: "${fora.licenca?.estado}", renovada avisada`);
resultado.consultas_ate_reconhecer = pedidos - pedidosAntes;

// 3. revogação + "verificar agora"
admin("revogar", "--instalacao", I, "--motivo", "teste");
admin("publicar");
const q0 = fora.quadros;
const t3 = Date.now();
fora.ws.send(JSON.stringify({ type: "licencaVerificar" }));
while (fora.licenca?.estado !== "suspensa" && Date.now() - t3 < 10_000) await dorme(20);
resultado.verificar_agora_ms = Date.now() - t3;
await dorme(500);
const q1 = fora.quadros;
await dorme(1500);
confere(fora.licenca?.estado === "suspensa", `revogação reconhecida pelo "verificar agora" em ${resultado.verificar_agora_ms} ms`);
confere(fora.quadros === q1 && q1 >= q0, `painel de fora parou de receber vídeo (${fora.quadros - q1} quadros depois)`);
const l3 = local.quadros;
await dorme(1000);
confere(local.quadros - l3 > 100, "painel local continua com vídeo durante a revogação");

// 3b. invasão com o vídeo de fora suspenso: a câmera do alerta volta ao celular (10 min)
const falso = execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" })
  .split("\n")
  .filter((l) => l.includes("detector-falso.mjs"))
  .map((l) => Number(l.trim().split(/\s+/)[0]))
  .find((pid) => {
    try {
      return readFileSync(`/proc/${pid}/status`, "utf8").includes(`PPid:\t${gw.pid}`);
    } catch {
      return false;
    }
  });
fora.porCam.clear();
process.kill(falso, "SIGUSR1");
await dorme(1500);
confere(fora.porCam.size === 1 && fora.porCam.has(3), `alerta de invasão na câmera 3: o celular vê só ela (${[...fora.porCam].join(",") || "nenhuma"})`);

// 4. hospedagem fora do ar
foraDoAr = true;
await dorme(10_500); // "verificar agora" é limitado a 1 a cada 10 s
fora.ws.send(JSON.stringify({ type: "licencaVerificar" }));
await dorme(1500);
confere(fora.licenca?.semConexao === true && fora.licenca?.estado === "suspensa", `fora do ar: mantém "${fora.licenca?.estado}", semConexao=${fora.licenca?.semConexao}`);
const l4 = local.quadros;
await dorme(1000);
confere(local.quadros - l4 > 100, "painel local continua com vídeo sem a hospedagem");

// segredos: endereço inteiro da licença nunca no registro nem na auditoria
const opaco = URL_LIC.split("/").pop().replace(".json", "");
const auditoria = readFileSync(join(DADOS, ".zelo-licenca", "auditoria.log"), "utf8");
confere(!registro.includes(opaco) && !auditoria.includes(opaco), "endereço da licença mascarado no registro e na auditoria");
confere(!readdirSync(PUBLICA, { recursive: true }).some((f) => /priv|pem|dpapi|cadastro/.test(String(f))), "pasta publicada sem chave privada nem cadastro");

resultado.pedidos_http_total = pedidos;
console.log(`LICENCA ${JSON.stringify(resultado)}`);
console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : "\nTUDO OK");
fim(falhas.length ? 1 : 0);
