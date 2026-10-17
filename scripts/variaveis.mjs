// Tabela de todas as variáveis ZELO_* do código (16/10): nome, onde é lida, o padrão quando dá para ler do
// próprio código e se está no .env.example. Lê só o código e o .env.example — nunca o .env (segredos).
// Uso: node scripts/variaveis.mjs [--saida=docs/specs/variaveis.md]
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const RAIZ = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const PASTAS = ["apps/detector/zelo_detector", "apps/gateway/src", "apps/panel/src", "scripts/start.cmd", "scripts/servico.cmd"];
const SAIDA = process.argv.find((a) => a.startsWith("--saida="))?.slice(8) ?? "docs/specs/variaveis.md";

function arquivos(p) {
  const abs = join(RAIZ, p);
  if (statSync(abs).isFile()) return [abs];
  return readdirSync(abs, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "node_modules" || e.name === "__pycache__" ? [] : arquivos(join(p, e.name))) : /\.(py|ts|tsx|cmd)$/.test(e.name) ? [join(abs, e.name)] : [],
  );
}

// padrões de leitura com padrão: Node `process.env.X ?? v` / `|| v`, Python `get("X", v)` e `_algo("X", v)`
const PADRAO = [
  /process\.env\.(ZELO_[A-Z0-9_]+)\s*(?:\?\?|\|\|)\s*("[^"]*"|'[^']*'|[\w.]+)/g,
  /process\.env\[["'](ZELO_[A-Z0-9_]+)["']\]\s*(?:\?\?|\|\|)\s*("[^"]*"|'[^']*'|[\w.]+)/g,
  /\(\s*["'](ZELO_[A-Z0-9_]+)["']\s*,\s*("[^"]*"|'[^']*'|[-\w.]+)/g,
  /\(\s*process\.env\.(ZELO_[A-Z0-9_]+)\s*,\s*("[^"]*"|'[^']*'|[-\w.]+)/g, // num(process.env.X, 10)
];
// chave liga/desliga: `process.env.X !== "0"` = ligada sem a variável; `=== "1"` = desligada
const CHAVE = [
  [/process\.env\.(ZELO_[A-Z0-9_]+)\s*!==\s*["']0["']/g, "1 (liga/desliga)"],
  [/process\.env\.(ZELO_[A-Z0-9_]+)\s*===\s*["']1["']/g, "0 (liga/desliga)"],
  [/_canais\(\s*["'](ZELO_[A-Z0-9_]+)["']\)/g, "vazio (lista de canais)"],
];
const vars = new Map();
for (const arq of PASTAS.flatMap(arquivos)) {
  const txt = readFileSync(arq, "utf8");
  const rel = relative(RAIZ, arq).replace(/\\/g, "/");
  for (const m of txt.matchAll(/ZELO_[A-Z][A-Z0-9_]*/g)) {
    const nome = m[0].replace(/_$/, "");
    const v = vars.get(nome) ?? { onde: new Set(), padrao: null };
    v.onde.add(rel);
    vars.set(nome, v);
  }
  for (const re of PADRAO)
    for (const m of txt.matchAll(re)) {
      const v = vars.get(m[1]);
      if (v && v.padrao === null) v.padrao = m[2].replace(/^["']|["']$/g, "");
    }
  for (const [re, txtPadrao] of CHAVE)
    for (const m of txt.matchAll(re)) {
      const v = vars.get(m[1]);
      if (v && v.padrao === null) v.padrao = txtPadrao;
    }
}
const exemplo = readFileSync(join(RAIZ, ".env.example"), "utf8");
const noExemplo = (n) => new RegExp(`^#?\\s*${n}\\b`, "m").test(exemplo);
// prefixos de família (ZELO_CAMERA_<n>, ZELO_IGNORAR_<canal>...) aparecem com o "_" do fim cortado
const linhas = [...vars.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([n, v]) => `| \`${n}\` | ${v.padrao === null ? "—" : `\`${v.padrao}\``} | ${noExemplo(n) ? "sim" : "**não**"} | ${[...v.onde].map((o) => `\`${o}\``).join(", ")} |`);
const faltam = [...vars.keys()].filter((n) => !noExemplo(n)).length;
const md = `# Variáveis ZELO_* (gerado)

Gerado por \`node scripts/variaveis.mjs\` a partir do código (nunca do \`.env\`). "Padrão" é o que o código usa
quando a variável não existe, quando dá para ler de uma linha só (— = ver o arquivo). ${vars.size} variáveis;
${faltam} não estão no \`.env.example\`. O porquê de cada uma está no comentário de onde ela é lida e no
\`.env.example\`; o que foi medido, em \`docs/specs/orcamento-desempenho.md\`.

| variável | padrão | no .env.example | onde é lida |
|---|---|---|---|
${linhas.join("\n")}
`;
writeFileSync(join(RAIZ, SAIDA), md);
console.log(`${vars.size} variáveis, ${faltam} fora do .env.example → ${SAIDA}`);
