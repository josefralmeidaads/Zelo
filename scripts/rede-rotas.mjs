// Tira o Tailscale do caminho das câmeras que estão NA MESMA REDE desta máquina (20/10).
//
// Por que existe: a rota aceita do Tailscale ganha da placa de rede (a interface do túnel tem
// métrica 5; a placa, 35/40) e um /32 anunciado por subnet router ganha de qualquer rede local.
// Medido em 20/10: o DVR, que está ao lado, respondia em 28,1 ms dando a volta pelo túnel
// contra 14,7 ms direto — e dependia de outro PC estar ligado. Ver docs/specs/rede-local.md.
//
// Em Node (e não PowerShell) porque esta é a parte que roda sozinha, acordada pelo Windows a
// cada mudança de rede: abre em ~40 ms em vez de ~500 ms. Parado não custa nada: não há laço,
// não há relógio, não há processo de pé. Quem acorda é o Windows (tarefa "Zelo rede") ou o
// próprio Zelo, quando uma câmera falha.
//
//   node scripts/rede-rotas.mjs            # prévia: diz o que faria, sem mudar nada
//   node scripts/rede-rotas.mjs --auto     # decide e aplica/desfaz (precisa de administrador)
//   node scripts/rede-rotas.mjs --desfazer # tira só as rotas que este script pôs
//
// Regras que este script nunca quebra:
//   1. Só põe rota para endereço que RESPONDEU direto agora (não adivinha pela sub-rede).
//   2. Depois de pôr, confere. Não respondeu pelo caminho novo? Tira na hora — rota que não
//      entrega é pior que rota nenhuma, porque esconde o Tailscale, que funcionaria.
//   3. As rotas não são persistentes: um reinício do Windows já limpa tudo.
//   4. Qualquer surpresa desfaz tudo e sai. O caminho de fora sempre existe; a rota é um extra.
import { execFile } from "node:child_process";
import { createSocket } from "node:dgram";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const roda = promisify(execFile);
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const MARCA = join(RAIZ, ".zelo-rotas-locais.json");
const PRAZO_MS = 1500;

/** Faixa que o Tailscale dá aos aparelhos (CGNAT): sair por um endereço daqui é sair pelo túnel. */
function ehTunel(ip) {
  const p = String(ip ?? "").split(".").map(Number);
  return p[0] === 100 && p[1] >= 64 && p[1] <= 127;
}

// ── onde estão as câmeras (lido do .env; nada do .env sai daqui) ──────────────────────────
function alvos() {
  const arq = join(RAIZ, ".env");
  if (!existsSync(arq)) return [];
  const linhas = readFileSync(arq, "utf8").split(/\r?\n/).filter((l) => !/^\s*#/.test(l));
  const portaDvr = Number(/^\s*DVR_RTSP_PORT\s*=\s*(\d+)/m.exec(linhas.join("\n"))?.[1]) || 554;
  const achados = new Map(); // ip -> porta
  const ip4 = /^\d{1,3}(\.\d{1,3}){3}$/;
  for (const linha of linhas) {
    const dvr = /^\s*DVR_HOST\s*=\s*(.+)$/.exec(linha);
    if (dvr) for (const h of dvr[1].split(/[,; ]+/)) if (ip4.test(h.trim())) achados.set(h.trim(), portaDvr);
    // endereço dentro de uma URL RTSP, sem levar junto usuário e senha
    if (/^\s*ZELO_RTSP_\d+\s*=/.test(linha)) {
      for (const m of linha.matchAll(/rtsps?:\/\/(?:[^@/\s"]*@)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?/g)) {
        achados.set(m[1], Number(m[2]) || 554);
      }
    }
    const extras = /^\s*ZELO_HOSTS_\d+\s*=\s*"?([^"]+)"?\s*$/.exec(linha);
    if (extras) for (const h of extras[1].split(/[,; ]+/)) if (ip4.test(h.trim())) achados.set(h.trim(), 554);
  }
  return [...achados].map(([ip, porta]) => ({ ip, porta }));
}

// ── caminho ───────────────────────────────────────────────────────────────────────────────
/** Por qual endereço desta máquina a rota padrão sairia. O `connect` do UDP não manda pacote:
 * é só a decisão de rota do sistema, de graça. */
function origemPadrao(ip) {
  return new Promise((ok) => {
    const s = createSocket("udp4");
    let respondeu = false;
    const fim = (v) => {
      if (respondeu) return;
      respondeu = true;
      try {
        s.close();
      } catch {
        /* já fechado */
      }
      ok(v);
    };
    s.once("error", () => fim(""));
    try {
      s.connect(9, ip, () => {
        try {
          fim(s.address().address);
        } catch {
          fim("");
        }
      });
    } catch {
      fim("");
    }
  });
}

/** Endereços IPv4 desta máquina que valem como rede local (fora túnel, loopback e 169.254). */
function fontesLocais() {
  const out = [];
  for (const placas of Object.values(networkInterfaces())) {
    for (const p of placas ?? []) {
      if (p.family !== "IPv4" || p.internal || ehTunel(p.address) || p.address.startsWith("169.254.")) continue;
      out.push(p.address);
    }
  }
  return out;
}

/** A porta aceita conexão? Com `origem`, a conexão é presa naquela placa desta máquina — é
 * assim que se pergunta "dá para chegar nela SEM o Tailscale?". */
function abre(ip, porta, origem = "", prazo = PRAZO_MS) {
  return new Promise((ok) => {
    const s = createConnection({ host: ip, port: porta, ...(origem ? { localAddress: origem } : {}), timeout: prazo });
    const fim = (v) => {
      s.destroy();
      ok(v);
    };
    s.once("connect", () => fim(true));
    s.once("timeout", () => fim(false));
    s.once("error", () => fim(false));
  });
}

/** Como se chega neste endereço agora, e por onde daria para chegar direto.
 * As perguntas vão todas de uma vez: quem não responde só custa espera, e esperar em fila
 * deixava o script 6,6 s de pé para 90 ms de trabalho. Em paralelo são ~1,5 s. */
async function caminho({ ip, porta }) {
  const origem = await origemPadrao(ip);
  const padrao = abre(ip, porta);
  if (!ehTunel(origem)) return { ip, porta, estado: (await padrao) ? "direto" : "morto", origem };
  const fontes = fontesLocais();
  const diretos = await Promise.all(fontes.map((f) => abre(ip, porta, f)));
  const i = diretos.indexOf(true);
  if (i >= 0) {
    await padrao; // não deixa socket pendurado quando a resposta já veio
    return { ip, porta, estado: "desvio", origem, fonte: fontes[i] };
  }
  return { ip, porta, estado: (await padrao) ? "so-tunel" : "morto", origem };
}

// ── rotas ─────────────────────────────────────────────────────────────────────────────────
function postas() {
  try {
    return JSON.parse(readFileSync(MARCA, "utf8")).rotas ?? [];
  } catch (err) {
    // catch mudo apaga dado: diz o porquê (a lição de 19/10)
    if (err.code !== "ENOENT") console.log(`[rota] marca ilegível (${err.message}); começando do zero`);
    return [];
  }
}
function guarda(rotas) {
  if (rotas.length) writeFileSync(MARCA, JSON.stringify({ quando: new Date().toISOString(), rotas }));
  else if (existsSync(MARCA)) rmSync(MARCA, { force: true });
}
const poe = (ip, gateway) => roda("route", ["add", ip, "mask", "255.255.255.255", gateway, "metric", "1"]);
const tira = (ip) => roda("route", ["delete", ip, "mask", "255.255.255.255"]).catch(() => {});

/** O roteador da rede desta placa (para destino fora da sub-rede dela). */
async function roteador(fonte) {
  const { stdout } = await roda("route", ["print", "-4", "0.0.0.0"]);
  for (const l of stdout.split(/\r?\n/)) {
    const m = /^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\S+)\s+(\S+)\s+(\d+)/.exec(l);
    if (m && m[2] === fonte) return m[1];
  }
  return "";
}
const mesmaRede = (a, b) => a.split(".").slice(0, 3).join(".") === b.split(".").slice(0, 3).join(".");

// ── o que fazer ───────────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const AUTO = args.includes("--auto");
const DESFAZER = args.includes("--desfazer");
const CALADO = args.includes("--calado");
const diz = (...t) => {
  if (!CALADO) console.log(...t);
};

async function desfazTudo(motivo = "") {
  const antigas = postas();
  if (!antigas.length) return 0;
  for (const r of antigas) await tira(r.ip);
  guarda([]);
  diz(`[rota] ${antigas.length} rota(s) desfeita(s)${motivo ? ` (${motivo})` : ""}`);
  return antigas.length;
}

const ESTADOS = {
  direto: "já vai direto",
  desvio: "DANDO A VOLTA pelo Tailscale",
  "so-tunel": "só existe pelo Tailscale (nada a fazer: é de outro lugar)",
  morto: "não responde",
};

try {
  if (DESFAZER) {
    await desfazTudo("pedido");
    process.exit(0);
  }

  // As rotas de antes podem não valer mais (a máquina mudou de rede): tira primeiro e decide
  // com a rede de agora. Sem isto, uma rota velha esconderia o caminho de verdade da sonda.
  if (AUTO) await desfazTudo("reavaliando");

  const situacao = await Promise.all(alvos().map(caminho));
  for (const s of situacao) diz(`  ${s.ip.padEnd(16)} ${ESTADOS[s.estado]}${s.fonte ? ` (responde direto por ${s.fonte})` : ""}`);

  const consertar = situacao.filter((s) => s.estado === "desvio");
  if (!consertar.length) {
    diz(situacao.length ? "\nNada a mudar." : "\nNenhuma câmera encontrada no .env.");
    process.exit(0);
  }
  if (!AUTO) {
    diz("\nO que seria feito (rota de host, não persistente — some no próximo reinício):");
    for (const s of consertar) diz(`  ${s.ip} direto pela placa ${s.fonte}, métrica 1 (ganha da do Tailscale)`);
    diz("\nIsto foi só a prévia. Para aplicar: powershell -File scripts\\rede-local.ps1 -Aplicar");
    process.exit(0);
  }

  const novas = [];
  for (const s of consertar) {
    const gw = mesmaRede(s.fonte, s.ip) ? s.fonte : await roteador(s.fonte);
    if (!gw) {
      diz(`[rota] ${s.ip}: sem roteador conhecido na placa ${s.fonte}; deixado como está`);
      continue;
    }
    try {
      await poe(s.ip, gw);
    } catch (err) {
      diz(`[rota] ${s.ip}: não deu para pôr a rota (${String(err.message).split("\n")[0]})`);
      continue;
    }
    if (await abre(s.ip, s.porta)) {
      novas.push({ ip: s.ip, gw });
      diz(`[rota] ${s.ip}: agora vai direto pela placa ${s.fonte}`);
    } else {
      await tira(s.ip);
      diz(`[rota] ${s.ip}: a rota direta não entregou; desfeita, segue pelo Tailscale`);
    }
  }
  guarda(novas);
  process.exit(0);
} catch (err) {
  console.error(`[rota] falhou: ${err.message}`);
  await desfazTudo("erro").catch(() => {});
  process.exit(1);
}
