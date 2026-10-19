// Teste de fumaça: prova que o build atual roda ANTES de ele ir para a produção.
// Sobe a pilha de teste (porta 4801, gravações, push falso, central de mentira; ver
// scripts/bateria/pilha9.mjs) com as 7 câmeras, confere que todas entregam vídeo no normal e no
// econômico, que o teto de detecção responde e que o detector não quebrou; derruba a pilha.
// Com --porta=4800 --so-conferir só confere a produção (não sobe nem derruba nada).
// Saída: 0 = passou, 1 = falhou (o motivo vai na última linha).
// Leve (automática com menos de 1.200 MB livres, ou --leve; --completa força a completa): detecta só
// na Garagem (duas lentes) em vez de 6 câmeras — a pilha de teste ocupa ~350–450 MB e, rodada com a
// máquina apertada ao lado da produção, empurrava a RAM livre para a crítica. O vídeo das 7 câmeras
// é conferido igual.
// Uso: node scripts/fumaca.mjs            |  node scripts/fumaca.mjs --porta=4800 --so-conferir
import { execSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..");
const B = join(RAIZ, "scripts", "bateria");
const args = process.argv.slice(2);
const opc = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1] ?? d;
const PORTA = Number(opc("porta", "4801"));
const SO_CONFERIR = args.includes("--so-conferir");
const MIN_QS = Number(opc("min", "8")); // quadros/s mínimos por câmera nos 10 s medidos
const LIVRE_MB = Math.round(freemem() / 1e6); // no Windows: a mesma "RAM disponível" do detector
const LEVE = args.includes("--leve") || (!args.includes("--completa") && LIVRE_MB < 1200);
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const falha = (m) => {
  console.log(`FUMACA FALHOU: ${m}`);
  if (!SO_CONFERIR) derruba();
  process.exit(1);
};
const derruba = () => {
  try {
    execSync(`powershell -NoProfile -File "${join(B, "mata9.ps1")}" -Rede`, { stdio: "ignore" });
  } catch {}
};

let log = "";
if (!SO_CONFERIR) {
  derruba();
  mkdirSync(join(B, "saida"), { recursive: true });
  log = join(B, "saida", "fumaca.log");
  writeFileSync(log, "");
  const reais = existsSync(join(RAIZ, "apps/detector/gravacoes/cam6-1310-manha.mkv"));
  const env = {
    ...process.env,
    ...(reais
      ? { CENARIO: "real7", DET: LEVE ? "6" : "1,2,3,5,6,7", ZELO_DUAS_LENTES: "6" }
      : { CAMS: "7", HORA: "dia", ...(LEVE ? { DET: "1" } : {}) }),
    TETO: "auto",
  };
  console.log(`fumaça ${LEVE ? "leve" : "completa"} (RAM livre ${LIVRE_MB} MB)`);
  const p = spawn("node", [join(B, "pilha9.mjs")], { env, stdio: ["ignore", "pipe", "pipe"] });
  const anota = (d) => {
    try {
      writeFileSync(log, readFileSync(log, "utf8") + d);
    } catch {}
  };
  p.stdout.on("data", anota);
  p.stderr.on("data", anota);
  const t0 = Date.now();
  while (!readFileSync(log, "utf8").includes("PILHA9 NO AR")) {
    if (readFileSync(log, "utf8").includes("PILHA9 RECUSADA")) falha("RAM livre abaixo de 400 MB: a pilha de teste não subiu (a produção não foi tocada)");
    if (Date.now() - t0 > 150_000) falha("a pilha de teste não subiu em 150 s");
    await dorme(1000);
  }
  await dorme(20_000); // câmeras abrindo, detector aquecendo
}

async function mede(h264) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORTA}/ws`);
  ws.binaryType = "arraybuffer";
  const got = {};
  // Confirma os quadros como o painel (`recebi` a cada 100 ms): sem isso o gateway usa a regra
  // antiga do bufferedAmount e o medidor via buracos de 3–8 s que o painel não tem (13/10).
  let recebidos = 0;
  const ack = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ type: "recebi", n: recebidos })), 100);
  let hello = null;
  let teto = null;
  ws.onmessage = (e) => {
    if (typeof e.data === "string") {
      const m = JSON.parse(e.data);
      if (m.type === "hello") hello = m;
      if (m.type === "teto") teto = m;
      return;
    }
    recebidos++;
    const k = new DataView(e.data).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(e.data, 4, k)));
    got[h.channel] = (got[h.channel] ?? 0) + 1;
  };
  await new Promise((ok, erro) => ((ws.onopen = ok), (ws.onerror = erro))).catch(() => falha(`gateway não responde na porta ${PORTA}`));
  await dorme(500);
  const cams = Object.keys(hello?.nomes ?? {}).map(Number);
  ws.send(JSON.stringify({ type: "assistir", channels: cams, confirma: true, ...(h264 ? { h264: true } : {}) }));
  await dorme(5000);
  for (const c in got) got[c] = 0;
  await dorme(10_000);
  clearInterval(ack);
  ws.close();
  return { cams, qs: Object.fromEntries(cams.map((c) => [c, (got[c] ?? 0) / 10])), teto: teto ?? hello?.teto, hello };
}

const normal = await mede(false);
const econ = await mede(true);
const linha = (r) => r.cams.map((c) => `${c}:${r.qs[c].toFixed(1)}`).join(" ");
console.log(`normal    ${linha(normal)}`);
console.log(`econômico ${linha(econ)}`);
console.log(`teto: ${JSON.stringify(normal.teto)}  detectando: ${JSON.stringify(normal.hello?.detectar)}`);

const fracas = (r) => r.cams.filter((c) => r.qs[c] < MIN_QS);
const problemas = [];
if (!normal.cams.length) problemas.push("nenhuma câmera no hello");
if (!normal.teto) problemas.push("o teto de detecção não respondeu");
if (log && /Traceback|Error:/.test(readFileSync(log, "utf8"))) problemas.push("o registro da pilha tem erro (Traceback)");
// Zonas, agendamentos e avisos: o gateway carregou o MESMO que está no arquivo? (19/10) A leitura
// do estado falhava em silêncio na partida e o primeiro ajuste no painel gravava o vazio por
// cima — 5 zonas e 5 avisos do dono sumiram assim. Aqui o build não passa se sumir de novo.
// Só na PRODUÇÃO (--so-conferir): a pilha de teste tem o ZELO_DADOS dela, com outro estado.
try {
  const arq = join(RAIZ, ".zelo-estado.json");
  if (SO_CONFERIR && existsSync(arq)) {
    const disco = JSON.parse(readFileSync(arq, "utf8"));
    const viva = (await (await fetch(`http://127.0.0.1:${PORTA}/saude`)).json()).estado;
    const conta = (o) => Object.keys(o ?? {}).length;
    const esperado = { zonas: conta(disco.zonas), agenda: (disco.agenda ?? []).length, avisos: conta(disco.avisos) };
    console.log(`estado: zonas ${viva?.zonas}, agendamentos ${viva?.agenda}, avisos ${viva?.avisos}`);
    for (const k of ["zonas", "agenda", "avisos"]) {
      if (viva?.[k] !== esperado[k]) {
        problemas.push(`o gateway carregou ${viva?.[k]} ${k} e o arquivo tem ${esperado[k]} — estado NÃO foi lido`);
      }
    }
  }
} catch (e) {
  problemas.push(`não deu para conferir o estado carregado: ${e.message}`);
}
// Na produção, câmera fora do ar (ex.: TV box da chácara desligada) é aviso, não falha do build.
const fn = fracas(normal);
const fe = fracas(econ);
if (SO_CONFERIR) {
  if (fn.length || fe.length) console.log(`AVISO: câmeras abaixo de ${MIN_QS} quadros/s — normal [${fn}] econômico [${fe}]`);
} else {
  if (fn.length) problemas.push(`normal abaixo de ${MIN_QS} quadros/s nas câmeras ${fn}`);
  if (fe.length) problemas.push(`econômico abaixo de ${MIN_QS} quadros/s nas câmeras ${fe}`);
}
if (problemas.length) falha(problemas.join("; "));
if (!SO_CONFERIR) derruba();
console.log(`RAM livre: ${LIVRE_MB} MB antes, ${Math.round(freemem() / 1e6)} MB agora`);
console.log("FUMACA OK");
process.exit(0);
