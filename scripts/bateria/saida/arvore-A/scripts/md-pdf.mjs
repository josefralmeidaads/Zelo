// Markdown → PDF pelo Edge desta máquina (playwright-core já instalado), sem internet nem pacote novo
// (17/10: guias para o dono). Cobre o Markdown dos docs do Zelo: títulos, parágrafos, listas aninhadas,
// blocos de código (também dentro de lista), tabelas, citações, linha, **negrito**, `código` e links.
// Uso: node scripts/md-pdf.mjs docs/guia.md [saida.pdf|saida.html]   (padrão: o mesmo nome com .pdf;
//      .html grava só a página, para conferir o visual)
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const [entrada, saida = entrada.replace(/\.md$/i, ".pdf")] = process.argv.slice(2);
if (!entrada) {
  console.error("uso: node scripts/md-pdf.mjs <arquivo.md> [saida.pdf]");
  process.exit(2);
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function inline(s) {
  const codigos = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codigos.push(esc(c)) - 1}\u0000`);
  s = esc(s)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s)<]+)/g, '$1<a href="$2">$2</a>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codigos[i]}</code>`);
}
const recuo = (l) => l.match(/^ */)[0].length;
const MARCA = /^( *)([-*]|\d+\.) +/;

function blocos(linhas) {
  let html = "";
  let i = 0;
  const vazia = (l) => !l || !l.trim();
  while (i < linhas.length) {
    const l = linhas[i];
    if (vazia(l)) {
      i++;
      continue;
    }
    const cerca = l.match(/^( *)```/);
    if (cerca) {
      const r = cerca[1].length;
      const corpo = [];
      for (i++; i < linhas.length && !/^ *```/.test(linhas[i]); i++) corpo.push(linhas[i].slice(Math.min(r, recuo(linhas[i]))));
      i++;
      html += `<pre><code>${esc(corpo.join("\n"))}</code></pre>`;
      continue;
    }
    const h = l.match(/^(#{1,6}) +(.*)/);
    if (h) {
      html += `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`;
      i++;
      continue;
    }
    if (/^ *---+ *$/.test(l)) {
      html += "<hr>";
      i++;
      continue;
    }
    if (/^ *\|/.test(l) && /^ *\|[ :|-]+\|? *$/.test(linhas[i + 1] ?? "")) {
      const celulas = (x) => x.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
      html += `<table><thead><tr>${celulas(l).map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>`;
      for (i += 2; i < linhas.length && /^ *\|/.test(linhas[i]); i++) html += `<tr>${celulas(linhas[i]).map((c) => `<td>${c}</td>`).join("")}</tr>`;
      html += "</tbody></table>";
      continue;
    }
    if (/^ *>/.test(l)) {
      const corpo = [];
      for (; i < linhas.length && /^ *>/.test(linhas[i]); i++) corpo.push(linhas[i].replace(/^ *> ?/, ""));
      html += `<blockquote>${blocos(corpo)}</blockquote>`;
      continue;
    }
    const m = l.match(MARCA);
    if (m) {
      const base = m[1].length;
      const ordenada = /\d/.test(m[2]);
      html += ordenada ? "<ol>" : "<ul>";
      while (i < linhas.length) {
        const mi = linhas[i].match(MARCA);
        if (!mi || mi[1].length !== base) break;
        const col = mi[0].length;
        const item = [linhas[i].slice(col)];
        for (i++; i < linhas.length; i++) {
          const x = linhas[i];
          if (vazia(x)) {
            // linha em branco continua o item só se a seguinte vier recuada para dentro dele
            const prox = linhas.slice(i + 1).find((y) => !vazia(y));
            if (prox !== undefined && recuo(prox) >= col) item.push("");
            else break;
            continue;
          }
          if (recuo(x) < col && (MARCA.test(x) || recuo(x) <= base)) break;
          item.push(x.slice(Math.min(col, recuo(x))));
        }
        while (i < linhas.length && vazia(linhas[i]) && (linhas.slice(i).find((y) => !vazia(y)) ?? "").match(MARCA)?.[1].length === base) i++;
        const dentro = blocos(item);
        html += `<li>${item.length === 1 ? dentro.replace(/^<p>|<\/p>$/g, "") : dentro}</li>`;
      }
      html += ordenada ? "</ol>" : "</ul>";
      continue;
    }
    const par = [];
    for (; i < linhas.length && !vazia(linhas[i]) && !/^ *(```|#{1,6} |>|\||---+ *$)/.test(linhas[i]) && !MARCA.test(linhas[i]); i++) par.push(linhas[i].trim());
    if (par.length) html += `<p>${inline(par.join(" "))}</p>`;
    else i++;
  }
  return html;
}

const md = readFileSync(entrada, "utf8").replace(/\r\n/g, "\n");
const titulo = md.match(/^# +(.*)/m)?.[1] ?? "Zelo";
const pagina = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font: 10.5pt/1.5 "Segoe UI", Arial, sans-serif; color: #1a1a1a; }
  h1 { font-size: 20pt; margin: 0 0 4pt; color: #0b3d6b; }
  h2 { font-size: 14pt; margin: 18pt 0 6pt; padding-bottom: 3pt; border-bottom: 2px solid #0b3d6b; color: #0b3d6b; break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 12pt 0 4pt; color: #123; break-after: avoid; }
  p, li { margin: 3pt 0; }
  ul, ol { margin: 3pt 0 3pt 16pt; padding: 0; }
  code { font: 9pt Consolas, monospace; background: #eef2f6; padding: 0 2pt; border-radius: 2pt; }
  pre { background: #f3f6f9; border: 1px solid #d5dde5; border-radius: 4pt; padding: 6pt 8pt; white-space: pre-wrap; word-break: break-all; break-inside: avoid; }
  pre code { background: none; padding: 0; }
  table { border-collapse: collapse; width: 100%; margin: 6pt 0; font-size: 9.5pt; break-inside: avoid; }
  th, td { border: 1px solid #c9d3dd; padding: 3pt 5pt; text-align: left; vertical-align: top; }
  th { background: #e6edf4; }
  blockquote { margin: 6pt 0; padding: 4pt 10pt; border-left: 4px solid #0b3d6b; background: #f4f8fb; }
  hr { border: 0; border-top: 1px solid #ccd; margin: 12pt 0; }
  a { color: #0b5cad; text-decoration: none; word-break: break-all; }
</style></head><body>${blocos(md.split("\n"))}</body></html>`;

if (saida.endsWith(".html")) {
  writeFileSync(saida, pagina);
  console.log(`HTML: ${saida}`);
  process.exit(0);
}
const nav = await chromium.launch({ channel: "msedge", headless: true });
try {
  const pg = await nav.newPage();
  await pg.setContent(pagina, { waitUntil: "load" });
  await pg.pdf({
    path: saida,
    format: "A4",
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="font:8pt Segoe UI,Arial;color:#667;width:100%;text-align:center">${esc(titulo)} — página <span class="pageNumber"></span> de <span class="totalPages"></span></div>`,
    margin: { top: "16mm", bottom: "16mm", left: "14mm", right: "14mm" },
  });
} finally {
  await nav.close();
}
console.log(`PDF: ${saida}`);
