#!/usr/bin/env node
// Verificador de segredos do Zelo (ticket 01 do Matheus Lab, decisão SEC-1 de 03/11/2026).
//
// Por quê: em 29/10 as .env entraram no git (d997be3) e, depois disso, um commit (feb7577) mudou o
// .env de novo; um log de gravação e um guia levam senha real. O histórico fica como está (sem
// reescrever, decisão do dono), mas NENHUM commit ou push novo pode levar mais segredo.
//
// Uso:
//   node scripts/segredos/verifica.mjs --staged        o que está no stage (hook pre-commit)
//   node scripts/segredos/verifica.mjs --push          linhas do pre-push no stdin (hook pre-push)
//   node scripts/segredos/verifica.mjs --pasta <dir>   uma pasta inteira (pacote da VM do laboratório)
//   opções: --env <arquivo> (padrão: .env da raiz do repositório), --push-json <arquivo>
// Saída: 0 = nada achado; 1 = recusado; 2 = erro de uso. Nunca imprime o valor de um segredo: só o
// arquivo e o NOME da variável de onde o valor veio.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";

const ZERO = /^0+$/;

/** Caminhos que nunca entram, qualquer que seja o conteúdo. */
export function caminhoProibido(caminho) {
  const p = caminho.replaceAll("\\", "/");
  const nome = basename(p);
  if (nome === ".env.example") return null;
  if (/^\.env(\..+)?$/.test(nome)) return "arquivo .env (ou cópia dele)";
  if (/env.*\.bak$/i.test(nome)) return "backup de .env";
  if (nome === ".zelo-push.json") return "chave do push (VAPID) e inscrições";
  if (nome.startsWith(".dvr-")) return "backup da configuração do DVR";
  if (/(^|\/)\.zelo-backup\//.test(p) && /env/i.test(nome)) return "backup de .env";
  return null;
}

// Usuários que não são segredo (aparecem em qualquer manual).
const USUARIOS_COMUNS = new Set(["admin", "root", "user", "usuario", "teste"]);

/**
 * Valores secretos de um .env (+ o .zelo-push.json, se houver), cada um com a variável de origem.
 * `exemplo` = texto do .env.example: o que estiver lá é marcador, não segredo.
 */
export function segredosDoEnv(texto, { exemplo = "", pushJson } = {}) {
  const achados = new Map(); // valor -> nome
  const poe = (valor, nome) => {
    const v = valor.trim();
    if (v.length < 4 || exemplo.includes(v) || achados.has(v)) return;
    achados.set(v, nome);
  };
  for (const linha of texto.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha);
    if (!m) continue;
    const [, nome, bruto] = m;
    const valor = bruto.trim().replace(/^["']|["']$/g, "");
    if (/(SENHA|PASSWORD|PASS|TOKEN|SECRET|CHAVE|_KEY)$/.test(nome) || /(SENHA|PASSWORD|TOKEN|SECRET)/.test(nome)) poe(valor, nome);
    for (const u of valor.matchAll(/[a-z]+:\/\/([^:/@\s|]+):([^@\s|]+)@/gi)) {
      poe(decodeURIComponent(u[2]), `${nome} (senha na URL)`);
      if (!USUARIOS_COMUNS.has(u[1].toLowerCase()) && u[1].length >= 6) poe(decodeURIComponent(u[1]), `${nome} (usuário na URL)`);
    }
    for (const q of valor.matchAll(/[?&](password|user)=([^&|\s"]+)/gi)) {
      if (q[1].toLowerCase() === "user" && USUARIOS_COMUNS.has(q[2].toLowerCase())) continue;
      poe(decodeURIComponent(q[2]), `${nome} (${q[1]}= na URL)`);
    }
  }
  if (pushJson) {
    try {
      const j = JSON.parse(pushJson);
      if (j?.vapid?.privateKey) poe(j.vapid.privateKey, ".zelo-push.json (chave VAPID privada)");
      for (const i of j?.inscricoes ?? []) if (i?.keys?.auth) poe(i.keys.auth, ".zelo-push.json (chave de inscrição)");
    } catch (e) {
      // Sem a chave do push, o verificador fica mais fraco, mas não pode travar o commit por isso.
      process.stderr.write(`aviso: .zelo-push.json ilegível (${e instanceof Error ? e.message : e}); seguindo sem ele\n`);
    }
  }
  return [...achados].map(([valor, nome]) => ({ valor, nome }));
}

const escapa = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Nomes das variáveis cujo valor aparece no texto. Número curto (PIN da central: 4 dígitos) só
 * conta junto de "senha"/"password"/"pin": sozinho ele bate em qualquer medida (memory.md, 17/10).
 */
export function segredosNoTexto(texto, segredos) {
  const nomes = new Set();
  for (const { valor, nome } of segredos) {
    if (/^\d{1,8}$/.test(valor)) {
      // até 30 caracteres sem dígito na mesma linha: pega "senha da central é 1234" e "password=1234"
      // sem pegar "senha" de uma linha e o número de uma medida três colunas adiante
      const re = new RegExp(`(senha|password|pass|pin|c[oó]digo)[^0-9\\n]{0,30}${escapa(valor)}(?!\\d)`, "i");
      if (re.test(texto)) nomes.add(nome);
    } else if (texto.includes(valor)) nomes.add(nome);
  }
  return [...nomes];
}

const binario = (buf) => buf.subarray(0, 8000).includes(0);

function confereConteudo(caminho, buf, segredos, recusas) {
  if (binario(buf)) return;
  const nomes = segredosNoTexto(buf.toString("utf8"), segredos);
  if (nomes.length) recusas.push(`${caminho}: contém o valor de ${nomes.join(", ")}`);
}

function confereCaminho(caminho, recusas) {
  const motivo = caminhoProibido(caminho);
  if (motivo) recusas.push(`${caminho}: ${motivo} não entra no git (regra SEC-1)`);
  return Boolean(motivo);
}

const git = (args, opts = {}) => execFileSync("git", args, { encoding: "buffer", maxBuffer: 256 * 1024 * 1024, ...opts });

function raizRepo() {
  try {
    return git(["rev-parse", "--show-toplevel"]).toString("utf8").trim();
  } catch {
    return process.cwd();
  }
}

function carregaSegredos(args) {
  const raiz = raizRepo();
  const envArq = args.env ?? join(raiz, ".env");
  if (!existsSync(envArq)) return [];
  const exemploArq = join(raiz, ".env.example");
  const pushArq = args.pushJson ?? join(raiz, ".zelo-push.json");
  return segredosDoEnv(readFileSync(envArq, "utf8"), {
    exemplo: existsSync(exemploArq) ? readFileSync(exemploArq, "utf8") : "",
    pushJson: existsSync(pushArq) ? readFileSync(pushArq, "utf8") : undefined,
  });
}

function verificaStaged(segredos) {
  const recusas = [];
  const lista = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]).toString("utf8").split("\0").filter(Boolean);
  for (const caminho of lista) {
    if (confereCaminho(caminho, recusas)) continue;
    confereConteudo(caminho, git(["show", `:${caminho}`]), segredos, recusas);
  }
  return recusas;
}

/** pre-push: confere só os commits que ainda não estão em nenhuma remota. */
function verificaPush(segredos, entrada) {
  const recusas = [];
  for (const linha of entrada.split(/\r?\n/).filter(Boolean)) {
    const [, local] = linha.split(/\s+/);
    if (!local || ZERO.test(local)) continue; // apagando a ref remota: nada vai
    const commits = git(["rev-list", local, "--not", "--remotes"]).toString("utf8").split(/\s+/).filter(Boolean);
    for (const c of commits) {
      const linhas = git(["diff-tree", "--no-commit-id", "--root", "-r", "--name-only", "--diff-filter=ACMR", "-z", c])
        .toString("utf8")
        .split("\0")
        .filter(Boolean);
      for (const caminho of linhas) {
        const antes = recusas.length;
        if (!confereCaminho(caminho, recusas)) confereConteudo(caminho, git(["show", `${c}:${caminho}`]), segredos, recusas);
        for (let i = antes; i < recusas.length; i++) recusas[i] = `commit ${c.slice(0, 7)}: ${recusas[i]}`;
      }
    }
  }
  return recusas;
}

function verificaPasta(segredos, pasta) {
  const recusas = [];
  const anda = (dir) => {
    for (const nome of readdirSync(dir)) {
      const arq = join(dir, nome);
      const rel = relative(pasta, arq).replaceAll("\\", "/");
      if (statSync(arq).isDirectory()) {
        if (nome === ".git" || nome === "node_modules") continue;
        anda(arq);
      } else if (!confereCaminho(rel, recusas)) confereConteudo(rel, readFileSync(arq), segredos, recusas);
    }
  };
  anda(pasta);
  return recusas;
}

function lerArgs(argv) {
  const a = { modo: undefined, pasta: undefined, env: undefined, pushJson: undefined };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--staged" || x === "--push") a.modo = x.slice(2);
    else if (x === "--pasta") (a.modo = "pasta"), (a.pasta = argv[++i]);
    else if (x === "--env") a.env = argv[++i];
    else if (x === "--push-json") a.pushJson = argv[++i];
  }
  return a;
}

function principal() {
  const args = lerArgs(process.argv.slice(2));
  if (!args.modo || (args.modo === "pasta" && !args.pasta)) {
    process.stderr.write("uso: verifica.mjs --staged | --push | --pasta <dir> [--env <arquivo>]\n");
    return 2;
  }
  const segredos = carregaSegredos(args);
  const recusas =
    args.modo === "staged"
      ? verificaStaged(segredos)
      : args.modo === "push"
        ? verificaPush(segredos, readFileSync(0, "utf8"))
        : verificaPasta(segredos, args.pasta);
  if (!recusas.length) return 0;
  for (const r of recusas) process.stderr.write(`RECUSADO: ${r}\n`);
  process.stderr.write(
    "\nNada foi enviado. Tire o arquivo do stage (git restore --staged <arquivo>) ou o segredo do texto.\n" +
      "Burlar (git commit --no-verify) é decisão do dono, nunca do Claude.\n",
  );
  return 1;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) process.exitCode = principal();
