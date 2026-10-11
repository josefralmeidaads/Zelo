// Reconstrói só o que mudou desde o último build (painel e gateway) e sai. É o que o atalho
// roda antes de subir o Zelo.
//
// Por que não o turbo aqui: em 11/10 (15h04) o Smart App Control do Windows passou a bloquear
// o turbo.exe (não é assinado; evento 3077 em CodeIntegrity/Operational, como aconteceu com o
// PyAV em 09/10) e o atalho parou em "Falha no build". Este script só usa o node (assinado) e
// o vite/tsup de cada app. De quebra é mais leve: nada mudou = ~60 ms e nenhum processo a mais
// (o turbo levava ~1 s e 45 MB só para conferir o cache).
//
// Build que falha com um build anterior no lugar: avisa e segue com o anterior — sistema de
// segurança sobe com o que tem. Sem build nenhum: sai com erro.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const FORA = new Set(["node_modules", "dist", ".turbo", ".venv"]);

/** Data de modificação mais nova (ms) de um arquivo ou de tudo o que há numa pasta. */
function maisNovo(rel) {
  const p = join(raiz, rel);
  if (!existsSync(p)) return 0;
  const s = statSync(p);
  if (!s.isDirectory()) return s.mtimeMs;
  let m = 0;
  for (const e of readdirSync(p, { withFileTypes: true })) {
    if (!FORA.has(e.name)) m = Math.max(m, maisNovo(join(rel, e.name)));
  }
  return m;
}

const COMUM = ["packages/protocol/src", "packages/protocol/package.json", "pnpm-lock.yaml"];
const ALVOS = [
  {
    nome: "painel",
    pasta: "apps/panel",
    saida: "apps/panel/dist/index.html",
    fontes: ["apps/panel/src", "apps/panel/public", "apps/panel/index.html", "apps/panel/package.json", "apps/panel/vite.config.ts", "apps/panel/tsconfig.json", ...COMUM],
  },
  {
    nome: "gateway",
    pasta: "apps/gateway",
    saida: "apps/gateway/dist/index.js",
    fontes: ["apps/gateway/src", "apps/gateway/package.json", "apps/gateway/tsup.config.ts", "apps/gateway/tsconfig.json", ...COMUM],
  },
];

let erro = false;
for (const a of ALVOS) {
  const feito = maisNovo(a.saida);
  if (feito && feito >= Math.max(...a.fontes.map(maisNovo))) continue; // em dia
  console.log(`[build] ${a.nome}: mudou desde o último build, reconstruindo…`);
  // pnpm pelo shell (é um .cmd no Windows); a saída do build só aparece se der erro.
  const r = spawnSync("pnpm run build", { cwd: join(raiz, a.pasta), shell: true, encoding: "utf8" });
  if (r.status === 0) continue;
  console.error((r.stdout ?? "") + (r.stderr ?? "") + (r.error ? String(r.error) : ""));
  if (feito) {
    console.error(`[build] ATENÇÃO: o build do ${a.nome} falhou; o Zelo sobe com o build anterior.`);
  } else {
    console.error(`[build] o build do ${a.nome} falhou e não há build anterior.`);
    erro = true;
  }
}
process.exit(erro ? 1 : 0);
