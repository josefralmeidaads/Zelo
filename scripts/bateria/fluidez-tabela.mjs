// Resumo legível das linhas do fluidez.mjs (uma por medida): node scripts/bateria/fluidez-tabela.mjs <arquivo.jsonl> [rótulo...]
import { readFileSync } from "node:fs";
const [arq, ...so] = process.argv.slice(2);
for (const l of readFileSync(arq, "utf8").trim().split("\n")) {
  const r = JSON.parse(l);
  if (so.length && !so.some((x) => r.rotulo.includes(x))) continue;
  console.log(`${r.rotulo} (${r.modo}, ${r.hora}) q/s ${r.qps_media} · travadas chegada ${r.travadas_total} · pintura ${r.pinta_travadas_total ?? "-"}`);
  for (const [k, v] of Object.entries(r.cams)) {
    console.log(`  cam ${k}: ${v.qps} q/s | chegada p50 ${v.iv_p50} p95 ${v.iv_p95} max ${v.iv_max} trav ${v.travadas} (${v.travado_ms} ms)` +
      (v.pinta_p50 != null ? ` | pintura p5 ${v.pinta_p05} p50 ${v.pinta_p50} p95 ${v.pinta_p95} trav ${v.pinta_travadas} | compasso +${v.compasso_ms_p50}/${v.compasso_ms_p95} ms${v.com_pts ? "" : " (sem pts)"}` : "") +
      ` | atraso p95 ${v.atraso_p95} | ${v.kbps} kbps`);
  }
}
