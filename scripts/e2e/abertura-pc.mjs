// 1ª abertura do ao vivo no PC (painel buildado, Chromium), sem tocar na produção: gateway de teste
// (porta 4813) com o detector falso em modo realista (FALSO_REAL=1: JPEG de verdade, ao vivo que abre
// em ~0,7 s com quadros da ponte, relógio da câmera, quadros aos pares). Abre o painel como uma
// janela nova, direto em "Ao vivo", e mede câmera a câmera, a cada 100 ms: quando a imagem aparece,
// quando o "Abrindo…" some e se a imagem para de mudar (congelada) depois de aparecer.
// Uso: node scripts/e2e/abertura-pc.mjs [--vezes 5] [--s 8] [--fotos PASTA] [--url-extra "&compasso=0"]
// Precisa: pnpm --filter @zelo/gateway build, pnpm --filter panel build, ffmpeg (gera os JPEGs).
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const RAIZ = join(import.meta.dirname, "..", "..");
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const VEZES = Number(arg("vezes", 5));
const S = Number(arg("s", 8));
const EXTRA = arg("url-extra", "");
const FOTOS = arg("fotos", "");
const PORTA = Number(arg("porta", 4813));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

// quadros de teste: 30 imagens diferentes de 352x240 (a imagem muda a cada quadro)
const JPG = mkdtempSync(join(tmpdir(), "zelo-jpg-"));
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=352x240:rate=15", "-frames:v", "30", "-q:v", "5", join(JPG, "q%03d.jpg")]);

const gw = spawn(process.execPath, [join(RAIZ, "apps/gateway/dist/index.js")], {
  env: {
    ...process.env,
    ZELO_PORT: String(PORTA),
    ZELO_DADOS: mkdtempSync(join(tmpdir(), "zelo-gw-")),
    DVR_CHANNELS: "8",
    DVR_HOST: "falso",
    ZELO_VIDEO_FONTE: "hibrido",
    ALARME_MAC: "",
    ZELO_LICENCA_URL: "",
    ZELO_DETECTOR_CMD: JSON.stringify(["node", join(RAIZ, "scripts/bateria/detector-falso.mjs")]),
    FALSO_REAL: "1",
    FALSO_JPEG_DIR: JPG,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
// linhas do diagnóstico do painel (panel/src/lib/diag.ts) que o gateway pôs no registro
const diags = [];
gw.stdout.on("data", (d) => diags.push(...String(d).split("\n").filter((l) => l.includes("[diag]"))));
gw.stderr.resume();
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(`http://127.0.0.1:${PORTA}/saude`)).ok) break;
  } catch {
    await dorme(50);
  }
}

const nav = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome",
  args: ["--no-proxy-server"],
});
const resumo = [];
try {
  for (let v = 1; v <= VEZES; v++) {
    // janela nova = 1ª abertura (sem armazenamento, sem cache), como o atalho do PC
    const ctx = await nav.newContext({ viewport: { width: 1280, height: 800 } });
    const pag = await ctx.newPage();
    const t0 = Date.now();
    await pag.goto(`http://127.0.0.1:${PORTA}/?vista=todas${EXTRA}`);
    const amostras = [];
    while (Date.now() - t0 < S * 1000) {
      const a = await pag.evaluate(() =>
        [...document.querySelectorAll("canvas")].map((c) => {
          const t = document.createElement("canvas");
          t.width = 8;
          t.height = 8;
          const g = t.getContext("2d");
          let h = 0;
          if (c.width > 0) {
            g.drawImage(c, 0, 0, 8, 8);
            const d = g.getImageData(0, 0, 8, 8).data;
            for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 13) | 0;
          }
          const aviso = c.parentElement?.querySelector("[role=status]")?.textContent ?? "";
          return { h, aviso };
        }),
      );
      amostras.push({ t: Date.now() - t0, a });
      await dorme(100);
    }
    if (FOTOS) {
      mkdirSync(FOTOS, { recursive: true });
      await pag.screenshot({ path: join(FOTOS, `abertura-${v}.png`) });
    }
    const n = Math.max(0, ...amostras.map((x) => x.a.length));
    const cams = [];
    for (let k = 0; k < n; k++) {
      let primeira = null;
      let ultimaMuda = null;
      let maiorParada = 0;
      let mudancas = 0;
      let semAviso = null;
      let hAnt = null;
      for (const { t, a } of amostras) {
        const { h, aviso } = a[k] ?? { h: 0, aviso: "" };
        if (h !== 0 && primeira === null) primeira = t;
        if (hAnt !== null && h !== hAnt) {
          mudancas++;
          if (ultimaMuda !== null) maiorParada = Math.max(maiorParada, t - ultimaMuda);
          ultimaMuda = t;
        }
        hAnt = h;
        if (!aviso && semAviso === null && primeira !== null) semAviso = t;
        if (aviso) semAviso = null;
      }
      const fim = amostras.at(-1).t;
      if (ultimaMuda !== null) maiorParada = Math.max(maiorParada, fim - ultimaMuda);
      cams.push({ cam: k + 1, imagem_ms: primeira, sem_abrindo_ms: semAviso, mudancas, maior_parada_ms: maiorParada });
    }
    const congeladas = cams.filter((c) => c.imagem_ms === null || c.maior_parada_ms > 1000).map((c) => c.cam);
    const abrindo = cams.filter((c) => c.sem_abrindo_ms === null).map((c) => c.cam);
    resumo.push({ vez: v, congeladas, abrindo_preso: abrindo, cams });
    console.log(`ABERTURA ${JSON.stringify({ vez: v, congeladas, abrindo_preso: abrindo, imagem_ms: cams.map((c) => c.imagem_ms), sem_abrindo_ms: cams.map((c) => c.sem_abrindo_ms), maior_parada_ms: cams.map((c) => c.maior_parada_ms) })}`);
    await ctx.close();
  }
} finally {
  await nav.close();
  gw.kill();
}
for (const l of diags) console.log(`DIAG ${l.trim()}`);
const ruins = resumo.filter((r) => r.congeladas.length || r.abrindo_preso.length).length;
console.log(ruins ? `${ruins} de ${VEZES} aberturas com câmera congelada ou presa em "Abrindo…"` : `TUDO OK: ${VEZES} aberturas sem câmera congelada`);
process.exit(ruins ? 1 : 0);
