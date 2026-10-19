// Gera docs/cliente/Zelo-apresentacao.pdf a partir do HTML, conferindo antes, página por página, que
// nenhum texto sai da página, fica cortado na caixa dele ou cai por cima de outro (15/10: o usuário
// achou letras "picotadas ou em cima de outras" num PDF anterior). Falhou a conferência = não gera.
// Uso (na raiz): node scripts/cliente/pdf-apresentacao.mjs [html] [pdf]
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(resolve("package.json"));
const { chromium } = require("playwright-core");
const HTML = resolve(process.argv[2] ?? "docs/cliente/zelo-apresentacao.html");
const PDF = resolve(process.argv[3] ?? "docs/cliente/Zelo-apresentacao.pdf");

const nav = await chromium.launch({ channel: "msedge", headless: true });
const pg = await nav.newPage();
await pg.emulateMedia({ media: "print" });
await pg.goto(pathToFileURL(HTML).href);
await pg.evaluate(() => document.fonts.ready);

const problemas = await pg.evaluate(() => {
  const out = [];
  const paginas = [...document.querySelectorAll(".pagina")];
  paginas.forEach((p, i) => {
    const n = i + 1;
    const pr = p.getBoundingClientRect();
    const c = p.querySelector(".conteudo");
    if (c && c.scrollHeight > c.clientHeight + 1) out.push(`pág. ${n}: conteúdo não cabe (${c.scrollHeight} > ${c.clientHeight} px)`);
    // folhas com texto: cada uma dentro da página, sem cortar o próprio texto, sem cruzar outra
    const folhas = [...p.querySelectorAll("*")].filter(
      (e) => [...e.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim()) && getComputedStyle(e).display !== "none",
    );
    const caixas = [];
    for (const e of folhas) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.left < pr.left - 0.5 || r.right > pr.right + 0.5 || r.top < pr.top - 0.5 || r.bottom > pr.bottom + 0.5)
        out.push(`pág. ${n}: texto fora da página: "${e.textContent.trim().slice(0, 40)}"`);
      if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && e.clientWidth)
        out.push(`pág. ${n}: texto cortado na largura: "${e.textContent.trim().slice(0, 40)}"`);
      // retângulos das linhas de texto (não a caixa toda: caixas de blocos vizinhos podem se tocar)
      const rng = document.createRange();
      for (const x of e.childNodes) {
        if (x.nodeType !== 3 || !x.textContent.trim()) continue;
        rng.selectNodeContents(x);
        for (const l of rng.getClientRects()) if (l.width > 1 && l.height > 1) caixas.push({ e, l });
        // palavra partida em duas linhas ("Recomendad / o"): cada palavra tem de caber numa linha
        const t = x.textContent;
        for (const m of t.matchAll(/\S+/g)) {
          rng.setStart(x, m.index);
          rng.setEnd(x, m.index + m[0].length);
          const linhas = new Set([...rng.getClientRects()].filter((l) => l.width > 0.5).map((l) => Math.round(l.top)));
          if (linhas.size > 1) out.push(`pág. ${n}: palavra partida: "${m[0]}"`);
        }
      }
    }
    for (let a = 0; a < caixas.length; a++)
      for (let b = a + 1; b < caixas.length; b++) {
        const A = caixas[a], B = caixas[b];
        if (A.e === B.e || A.e.contains(B.e) || B.e.contains(A.e)) continue;
        const dx = Math.min(A.l.right, B.l.right) - Math.max(A.l.left, B.l.left);
        const dy = Math.min(A.l.bottom, B.l.bottom) - Math.max(A.l.top, B.l.top);
        if (dx > 1 && dy > 2)
          out.push(`pág. ${n}: textos sobrepostos: "${A.e.textContent.trim().slice(0, 30)}" × "${B.e.textContent.trim().slice(0, 30)}"`);
      }
  });
  return { paginas: paginas.length, out };
});

if (problemas.out.length) {
  console.log(`CONFERÊNCIA FALHOU (${problemas.out.length}):`);
  for (const p of [...new Set(problemas.out)].slice(0, 40)) console.log(" -", p);
  await nav.close();
  process.exit(1);
}
await pg.pdf({ path: PDF, format: "A4", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
console.log(`ok: ${problemas.paginas} páginas conferidas, sem texto fora, cortado ou sobreposto -> ${PDF}`);
await nav.close();
