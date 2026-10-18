// Custo do PAINEL no navegador com as 8 câmeras ao vivo (Chromium, métricas do DevTools), sem tocar
// na produção: gateway de teste (porta 4815) + detector falso realista (JPEG de verdade, 15 q/s).
// Mede, depois do aquecimento: tempo de CPU da página por segundo (tarefas, script, layout, estilo),
// memória JS e quadros pintados por segundo (pela mudança do canvas). Para A/B de mudanças no painel:
// rodar com o build A e o build B, intercalado.
// Uso: node scripts/e2e/painel-cpu.mjs [--s 20] [--aquece 5] [--rodadas 3] [--celular] [--rotulo X] [--perfil]
//        [--painel <pasta de outro build do painel>] [--externo <url>] [--econ]
//
// --externo <url>: NÃO sobe gateway nenhum; mede contra um que já está no ar (a pilha 4801 do
//   pilha9.mjs, que serve H.264 de verdade — o detector falso daqui só manda JPEG). É o único
//   jeito de medir o caminho do ao vivo ECONÔMICO (WebCodecs) num navegador de verdade.
// --econ: abre o painel no modo econômico (?video=economico). Precisa de um navegador com H.264:
//   CHROMIUM=<msedge.exe>, porque o Chromium do Playwright costuma vir sem os codecs.
// No Windows mede também a CPU de TODOS os processos do navegador de teste (navegador, GPU, página),
// pelo Windows: uma mudança que só empurra trabalho para outro processo não passa por ganho.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const RAIZ = join(import.meta.dirname, "..", "..");
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const S = Number(arg("s", 20));
const AQUECE = Number(arg("aquece", 5));
const RODADAS = Number(arg("rodadas", 3));
const CELULAR = process.argv.includes("--celular");
const ROTULO = arg("rotulo", "");
const PERFIL = process.argv.includes("--perfil");
const PORTA = Number(arg("porta", 4815));
const PAINEL = arg("painel", "");
const EXTERNO = arg("externo", "");
const ECON = process.argv.includes("--econ");
// CPU (s) somada do navegador lançado pelo Playwright (--remote-debugging-pipe) e de todos os filhos.
const PS_CPU = `$t = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' or Name='chrome.exe'"; $r = @($t | Where-Object { $_.CommandLine -match 'remote-debugging-pipe' -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.ProcessId }); $f = $r; for ($i = 0; $i -lt 4; $i++) { $f += @($t | Where-Object { $f -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) }; $s = 0; $m = 0; foreach ($id in ($f | Select-Object -Unique)) { $p = Get-Process -Id $id -ErrorAction SilentlyContinue; if ($p) { $s += $p.TotalProcessorTime.TotalSeconds; $m += $p.PrivateMemorySize64 } }; "{0} {1}" -f $s, $m`;
const cpuNavegador = () => {
  if (process.platform !== "win32") return null;
  const [s, m] = execFileSync("powershell", ["-NoProfile", "-Command", PS_CPU], { encoding: "utf8" }).trim().replace(/,/g, ".").split(" ").map(Number);
  return { s, mb: m / 1048576 };
};
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

// Com --externo o gateway é de outra pessoa (a pilha 4801): não se sobe nem se derruba nada.
const BASE = EXTERNO || `http://127.0.0.1:${PORTA}`;
const JPG = EXTERNO ? null : mkdtempSync(join(tmpdir(), "zelo-jpg-"));
if (JPG) execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=352x240:rate=15", "-frames:v", "30", "-q:v", "5", join(JPG, "q%03d.jpg")]);
const gw = EXTERNO ? null : spawn(process.execPath, [join(RAIZ, "apps/gateway/dist/index.js")], {
  env: {
    ...process.env,
    ZELO_PORT: String(PORTA),
    ZELO_DADOS: mkdtempSync(join(tmpdir(), "zelo-gw-")),
    DVR_CHANNELS: "8",
    DVR_HOST: "falso",
    ZELO_VIDEO_FONTE: "hibrido",
    ALARME_MAC: "",
    ZELO_LICENCA_URL: "",
    ...(PAINEL ? { ZELO_PAINEL_DIR: PAINEL } : {}),
    ZELO_DETECTOR_CMD: JSON.stringify(["node", join(RAIZ, "scripts/bateria/detector-falso.mjs")]),
    FALSO_REAL: "1",
    FALSO_JPEG_DIR: JPG,
  },
  stdio: "ignore",
});
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(`${BASE}/saude`)).ok) break;
  } catch {
    await dorme(50);
  }
}
const nav = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome",
  args: ["--no-proxy-server"],
});
const metrica = (m, nome) => m.metrics.find((x) => x.name === nome)?.value ?? 0;
try {
  for (let r = 1; r <= RODADAS; r++) {
    const ctx = await nav.newContext(
      CELULAR ? { viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 3 } : { viewport: { width: 1280, height: 800 } },
    );
    const pag = await ctx.newPage();
    const cdp = await ctx.newCDPSession(pag);
    await cdp.send("Performance.enable");
    await pag.goto(`${BASE}/?vista=todas${ECON ? "&video=economico" : ""}`);
    await dorme(AQUECE * 1000);
    // 1) CPU da página sem nada nosso rodando nela
    const c0 = cpuNavegador();
    const tc0 = Date.now();
    const m0 = await cdp.send("Performance.getMetrics");
    if (PERFIL) await cdp.send("Profiler.enable").then(() => cdp.send("Profiler.start"));
    const t0 = Date.now();
    await dorme(S * 1000);
    const m1 = await cdp.send("Performance.getMetrics");
    const dur = (Date.now() - t0) / 1000;
    const c1 = cpuNavegador();
    const navegador = c0 && c1 ? { navegador_cpu_pct: +((100 * (c1.s - c0.s)) / ((Date.now() - tc0) / 1000)).toFixed(1), navegador_priv_mb: Math.round(c1.mb) } : {};
    if (PERFIL) {
      const { profile } = await cdp.send("Profiler.stop");
      const proprio = new Map();
      const porId = new Map(profile.nodes.map((n) => [n.id, n]));
      const passo = new Map();
      profile.samples.forEach((id, i) => passo.set(id, (passo.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)));
      for (const [id, us] of passo) {
        const f = porId.get(id).callFrame;
        const nome = `${f.functionName || "(anônima)"} ${f.url.split("/").pop()}:${f.lineNumber}`;
        proprio.set(nome, (proprio.get(nome) ?? 0) + us);
      }
      const top = [...proprio].sort((a, b) => b[1] - a[1]).slice(0, 15);
      for (const [n, us] of top) console.log(`PERFIL ${(us / 1000 / dur).toFixed(1)} ms/s  ${n}`);
    }
    // 2) quadros que chegam à tela: mudança do conteúdo de cada canvas, amostrada a cada 50 ms (5 s)
    await pag.evaluate(() => {
      const w = window;
      w.__pintados = 0;
      const ant = new Map();
      w.__conta = setInterval(() => {
        document.querySelectorAll("canvas").forEach((c, i) => {
          const t = document.createElement("canvas");
          t.width = t.height = 4;
          const g = t.getContext("2d");
          g.drawImage(c, 0, 0, 4, 4);
          const d = g.getImageData(0, 0, 4, 4).data.join();
          if (ant.has(i) && ant.get(i) !== d) w.__pintados++;
          ant.set(i, d);
        });
      }, 50);
    });
    await dorme(5000);
    const pintados = await pag.evaluate(() => {
      clearInterval(window.__conta);
      return window.__pintados;
    });
    const d = (nome) => (metrica(m1, nome) - metrica(m0, nome)) / dur;
    const out = {
      rotulo: ROTULO,
      rodada: r,
      celular: CELULAR,
      s: +dur.toFixed(1),
      tarefas_ms_por_s: +(d("TaskDuration") * 1000).toFixed(1),
      script_ms_por_s: +(d("ScriptDuration") * 1000).toFixed(1),
      layout_ms_por_s: +(d("LayoutDuration") * 1000).toFixed(2),
      estilo_ms_por_s: +(d("RecalcStyleDuration") * 1000).toFixed(2),
      layouts_por_s: +d("LayoutCount").toFixed(2),
      estilos_por_s: +d("RecalcStyleCount").toFixed(2),
      heap_js_mb: +(metrica(m1, "JSHeapUsedSize") / 1048576).toFixed(1),
      nos_dom: metrica(m1, "Nodes"),
      quadros_vistos_por_s: +(pintados / 5).toFixed(1),
      ...navegador,
    };
    console.log(`PAINEL ${JSON.stringify(out)}`);
    await ctx.close();
  }
} finally {
  await nav.close();
  gw?.kill();
}
