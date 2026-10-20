// Ponta a ponta do modo de rede (Local · Automático · Externa), 20/10 — gateway de verdade,
// detector de mentira, dois painéis. NUNCA toca a produção: porta própria e pasta temporária.
//
// O cenário que este teste existe para segurar: o computador do Zelo e o CELULAR podem estar em
// redes diferentes. Quem escolhe o modo é qualquer painel, mas o modo vale para a máquina que lê
// as câmeras — e o painel que está noutra rede tem de ver exatamente o mesmo.
//
// Uso: node scripts/bateria/rede-modo.mjs [--porta 4812]
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const AQUI = import.meta.dirname;
const RAIZ = join(AQUI, "..", "..");
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORTA = Number(arg("porta", 4812));
const DADOS = mkdtempSync(join(tmpdir(), "zelo-rede-"));

const env = {
  ...process.env,
  ZELO_PORT: String(PORTA),
  ZELO_HOST: "127.0.0.1",
  ALARME_MAC: "",
  ALARME_SENHA: "",
  ZELO_DADOS: DADOS,
  DVR_CHANNELS: "4",
  DVR_HOST: "10.0.0.31,10.0.0.30",
  ZELO_DETECTOR_CMD: JSON.stringify(["node", join(AQUI, "detector-falso.mjs")]),
  FALSO_CAMS: "4",
  FALSO_FPS: "5",
  FALSO_REDE_DESVIO: "1,2",
  ZELO_LICENCA_URL: "",
  ZELO_PUSH: "0",
};
const gw = spawn(process.execPath, [join(RAIZ, "apps/gateway/dist/index.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
let registro = "";
gw.stdout.on("data", (d) => (registro += d));
gw.stderr.on("data", (d) => (registro += d));

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
function confere(nome, f) {
  try {
    f();
    console.log("ok  ", nome);
  } catch (err) {
    falhas.push(nome);
    console.log("FALHOU", nome, "-", err.message);
  }
}

/** Painel de mentira: guarda a última mensagem de cada tipo. */
async function painel(rotulo) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORTA}/ws`);
  ws.binaryType = "arraybuffer";
  const ultima = new Map();
  ws.onmessage = (e) => {
    if (typeof e.data !== "string") return; // quadro de vídeo
    try {
      const m = JSON.parse(e.data);
      ultima.set(m.type, m);
    } catch {
      /* não é JSON */
    }
  };
  await new Promise((ok, erro) => ((ws.onopen = ok), (ws.onerror = erro)));
  await espera(400);
  return { rotulo, ws, ultima, manda: (m) => ws.send(JSON.stringify(m)) };
}

async function saude() {
  const r = await fetch(`http://127.0.0.1:${PORTA}/saude`);
  return r.json();
}

try {
  await espera(2500); // gateway + detector falso de pé

  // 1) O painel DESTA máquina conecta e já recebe o modo e o retrato das câmeras.
  const notebook = await painel("notebook");
  const hello = notebook.ultima.get("hello");
  confere("o hello traz o modo de rede", () => {
    assert.equal(hello?.rede?.modo, "automatico", "começa em automático");
  });

  // 2) O CELULAR, em outra rede, troca para Local.
  const celular = await painel("celular (outra rede)");
  celular.manda({ type: "redeModo", modo: "local" });
  await espera(600);

  confere("o detector recebeu o modo e respondeu com o retrato", () => {
    const r = celular.ultima.get("rede");
    assert.equal(r?.modo, "local");
    assert.ok(Array.isArray(r.cameras) && r.cameras.length === 4);
  });

  confere("o painel do notebook vê a MESMA escolha (o modo é da máquina, não do aparelho)", () => {
    assert.equal(notebook.ultima.get("rede")?.modo, "local");
  });

  confere("em Local, a câmera que tinha desvio passa a ser alcançada direto", () => {
    const cams = celular.ultima.get("rede").cameras;
    const c1 = cams.find((c) => c.channel === 1);
    assert.equal(c1.caminho, "direto");
    assert.equal(c1.desvio, undefined, "sem desvio: o Tailscale saiu do caminho");
  });

  confere("nenhuma câmera ficou sem endereço", () => {
    for (const c of celular.ultima.get("rede").cameras) assert.ok(c.host, `câmera ${c.channel} sem endereço`);
  });

  // 3) A escolha fica guardada e aparece na /saude.
  await espera(400);
  confere("a escolha foi gravada no estado", () => {
    const est = JSON.parse(readFileSync(join(DADOS, ".zelo-estado.json"), "utf8"));
    assert.equal(est.rede, "local");
  });

  const s = await saude();
  confere("a /saude mostra o modo e onde cada câmera está", () => {
    assert.equal(s.rede.modo, "local");
    assert.equal(s.rede.cameras["1"], "10.0.0.31 (direto)");
  });

  // 4) Um painel que conecta DEPOIS pega a escolha pelo hello.
  const tardio = await painel("painel novo");
  confere("quem conecta depois já recebe o modo em vigor", () => {
    assert.equal(tardio.ultima.get("hello")?.rede?.modo, "local");
  });

  // 5) Voltar para Externa funciona e o desvio volta a aparecer (é o estado de hoje).
  tardio.manda({ type: "redeModo", modo: "externa" });
  await espera(600);
  confere("voltar para Externa restaura o caminho de fora", () => {
    const cams = tardio.ultima.get("rede").cameras;
    assert.equal(tardio.ultima.get("rede").modo, "externa");
    assert.equal(cams.find((c) => c.channel === 1).caminho, "tailscale");
    assert.equal(cams.find((c) => c.channel === 1).desvio, true);
  });

  // 6) Lixo não muda nada (o painel não manda, mas qualquer um pode mandar no socket).
  tardio.manda({ type: "redeModo", modo: "seila" });
  await espera(400);
  confere("modo inválido é ignorado", () => {
    assert.equal(tardio.ultima.get("rede").modo, "externa");
    assert.equal(JSON.parse(readFileSync(join(DADOS, ".zelo-estado.json"), "utf8")).rede, "externa");
  });

  // 7) O botão "Testar os endereços agora" só manda sondar, sem trocar o modo.
  tardio.manda({ type: "redeModo", sondar: true });
  await espera(500);
  confere("o botão de testar não troca o modo", () => {
    assert.equal(tardio.ultima.get("rede").modo, "externa");
  });

  for (const p of [notebook, celular, tardio]) p.ws.close();
} catch (err) {
  falhas.push(`erro geral: ${err.message}`);
  console.error(err);
} finally {
  gw.kill();
  await espera(300);
}

if (falhas.length) {
  console.log("\n--- registro do gateway ---\n" + registro.split("\n").slice(-25).join("\n"));
  console.log(`\n${falhas.length} falha(s): ${falhas.join(", ")}`);
  process.exit(1);
}
console.log("\ntudo certo: o modo de rede vale para a máquina que lê as câmeras, em qualquer painel.");
process.exit(0);
