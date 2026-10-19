// Teste ponta a ponta das zonas e do som (15/10), com Playwright e o Edge da máquina, contra a pilha
// de teste (porta 4801, scripts/bateria/pilha9.mjs; nunca a produção). Celular (tela de iPhone, toque)
// e PC. O áudio é contado por dentro da página (cada oscilador que começa a tocar).
//   1. "testar campainha" e "testar invasão": o som sai no próprio toque e uma vez só (o alerta de
//      teste que volta do servidor não repete); o banner aparece; o push sai (push falso da pilha).
//   2. Toque duplo no interruptor da zona muda uma vez só.
//   3. Zona desligada aparece na aba Avisos com "ligar", e "ligar" liga.
//   4. Alerta de verdade (gente entrando na zona nas gravações): banner e som sem toque nenhum.
// Uso (na raiz, com a pilha no ar): node scripts/e2e/zonas-som.mjs [--saida=arquivo.json] [--log=<log da pilha>]
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const args = process.argv.slice(2);
const opc = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split("=").slice(1).join("=") ?? d;
const BASE = opc("url", "http://127.0.0.1:4801");
const LOG = opc("log", "scripts/bateria/saida/e2e.log");
const SAIDA = opc("saida", "");
const CANAL = Number(opc("canal", "4")); // câmera dos testes de botão (sem detecção na pilha)
const DETECTAM = [1, 2, 3]; // as da pilha: geram os alertas de verdade (parte 4)
const ZONA_TESTE = {
  invasao: [[0.05, 0.55], [0.45, 0.55], [0.45, 0.95], [0.05, 0.95]],
  campainha: [[0.55, 0.55], [0.95, 0.55], [0.95, 0.95], [0.55, 0.95]],
};

// Comandos diretos ao gateway (como o painel manda), para preparar a cena.
async function gateway(msgs) {
  const ws = new WebSocket(BASE.replace("http", "ws") + "/ws");
  await new Promise((ok, erro) => ((ws.onopen = ok), (ws.onerror = erro)));
  for (const m of msgs) ws.send(JSON.stringify(m));
  await dorme(400);
  ws.close();
}
const zonasDasQueDetectam = (ligada) =>
  gateway(DETECTAM.flatMap((ch) => ["invasao", "campainha"].map((zona) => ({ type: "zonaLigar", channel: ch, zona, ligada }))));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const linhas = () => readFileSync(LOG, "utf8").split(/\r?\n/);
const resultados = [];
const ok = (dispositivo, nome, passou, detalhe = "") => {
  resultados.push({ dispositivo, nome, passou, detalhe });
  console.log(`${passou ? "OK  " : "FALHOU"} [${dispositivo}] ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
};

// Conta o áudio por dentro da página: contextos criados e osciladores que começaram a tocar.
const instrumenta = () => {
  window.__som = { osc: 0, criados: 0 };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC {
    constructor(...a) {
      super(...a);
      window.__som.criados++;
    }
    createOscillator() {
      const o = super.createOscillator();
      const start = o.start.bind(o);
      o.start = (...x) => {
        window.__som.osc++;
        return start(...x);
      };
      return o;
    }
  };
};

const DISPOSITIVOS = {
  celular: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  },
  pc: { viewport: { width: 1366, height: 800 } },
};

async function toque(pagina, alvo, movel) {
  if (movel) await alvo.tap();
  else await alvo.click();
}

async function rodada(navegador, nome) {
  const cfg = DISPOSITIVOS[nome];
  const movel = Boolean(cfg.hasTouch);
  const ctx = await navegador.newContext({ ...cfg, serviceWorkers: "block" });
  await ctx.addInitScript(instrumenta);
  const pg = await ctx.newPage();
  await pg.goto(`${BASE}/?vista=camera&cam=${CANAL}`);
  // só os botões de teste (o nome da zona "Campainha" também é um botão, que abre a edição)
  const testar = (tipo) => pg.locator('span[title^="Manda o alerta de teste"] button', { hasText: tipo });
  await testar("campainha").first().waitFor({ timeout: 20000 });
  await dorme(1500);
  const osc = () => pg.evaluate(() => window.__som.osc);

  // 1. Testes de som
  for (const [tipo, n, rotulo] of [
    ["campainha", 4, "Teste da campainha"],
    ["invasão", 1, "TESTE DE INVASÃO"],
  ]) {
    const antes = await osc();
    const pushAntes = linhas().filter((l) => l.includes(rotulo)).length;
    const t0 = Date.now();
    await toque(pg, testar(tipo).first(), movel);
    let tSom = null;
    for (let i = 0; i < 100 && tSom === null; i++) {
      if ((await osc()) >= antes + n) tSom = Date.now() - t0;
      else await dorme(10);
    }
    const banner = pg.getByRole("alert").filter({ hasText: "teste" });
    let tBanner = null;
    try {
      await banner.waitFor({ timeout: 6000 });
      tBanner = Date.now() - t0;
    } catch {}
    await dorme(2500);
    const total = (await osc()) - antes;
    const push = linhas().filter((l) => l.includes(rotulo)).length > pushAntes;
    ok(nome, `testar ${tipo}: o som sai no toque`, tSom !== null && tSom < 600, `${tSom ?? "nunca"} ms`);
    ok(nome, `testar ${tipo}: toca uma vez só`, total === n, `${total} osciladores (esperado ${n})`);
    ok(nome, `testar ${tipo}: banner aparece`, tBanner !== null, `${tBanner ?? "nunca"} ms`);
    ok(nome, `testar ${tipo}: alerta vai ao celular (push)`, push);
    const fechar = pg.getByRole("button", { name: "fechar" });
    if (await fechar.count()) await toque(pg, fechar.first(), movel);
    await dorme(4500); // o botão "testar" volta depois de 4 s
  }

  // 2. Toque duplo no interruptor da zona de invasão: muda uma vez só
  const chave = pg.getByRole("switch", { name: /^Invasão (ligada|desligada)/ });
  await chave.waitFor({ timeout: 5000 });
  const ligadaAntes = (await chave.getAttribute("aria-checked")) === "true";
  // conta pelas ocorrências (a saída do gateway chega ao registro aos pedaços)
  const trocas = () => linhas().filter((l) => l.includes(`zona invasao da câmera ${CANAL} ->`)).length;
  const trocasAntes = trocas();
  await toque(pg, chave, movel);
  await dorme(120);
  await toque(pg, chave, movel);
  await dorme(2500);
  const ligadaDepois = (await chave.getAttribute("aria-checked")) === "true";
  const mudancas = trocas() - trocasAntes;
  ok(nome, "toque duplo no interruptor muda uma vez só", ligadaDepois !== ligadaAntes && mudancas === 1, `${mudancas} mudança(s) no gateway`);
  const textoDesligada = await pg.getByText("desligada: não alerta").count();
  if (!ligadaDepois) ok(nome, "zona desligada aparece em vermelho na câmera", textoDesligada > 0);

  // 3. Aba Avisos mostra a zona desligada e "ligar" liga
  if (!ligadaDepois) {
    await toque(pg, pg.getByRole("button", { name: /^Avisos$/ }).last(), movel);
    // a linha desta câmera (as zonas das outras também estão desligadas nesta cena)
    const linha = pg.locator("li").filter({ hasText: `Canal ${CANAL}` }).filter({ hasText: "Zona de invasão desligada" });
    const aviso = linha.getByText("Zona de invasão desligada: não alerta").first();
    let viu = false;
    try {
      await aviso.waitFor({ timeout: 5000 });
      viu = true;
    } catch {}
    ok(nome, "aba Avisos avisa a zona desligada", viu);
    if (viu) {
      await toque(pg, linha.getByRole("button", { name: "ligar", exact: true }).first(), movel);
      await dorme(800);
      const sumiu = (await pg.locator("li").filter({ hasText: `Canal ${CANAL}` }).filter({ hasText: "Zona de invasão desligada" }).count()) === 0;
      ok(nome, "\"ligar\" na aba Avisos religa a zona", sumiu);
    }
    await pg.goto(`${BASE}/?vista=camera&cam=${CANAL}`);
    await dorme(1500);
  }
  const ligadaFim = (await pg.getByRole("switch", { name: /^Invasão (ligada|desligada)/ }).getAttribute("aria-checked")) === "true";
  if (!ligadaFim) {
    // deixa como encontrou (ligada) para o alerta de verdade
    await toque(pg, pg.getByRole("switch", { name: /^Invasão/ }), movel);
    await dorme(1000);
  }

  // 4. Alerta de verdade: gente entrando na zona (gravações), sem toque nenhum depois do primeiro
  await zonasDasQueDetectam(true);
  await dorme(1500); // alerta que já vinha chegando não conta
  const antes = await osc();
  const t0 = Date.now();
  let tocou = false;
  while (!tocou && Date.now() - t0 < 150000) {
    await dorme(100);
    tocou = (await osc()) > antes;
  }
  const real = pg.getByRole("alert").filter({ hasNotText: "teste" });
  const viuReal = tocou && (await real.count()) > 0;
  const texto = viuReal ? (await real.first().innerText()).split(/\r?\n/).slice(0, 2).join(" ") : "";
  ok(nome, "alerta de verdade toca o som sem toque", tocou, tocou ? `esperou ${Math.round((Date.now() - t0) / 1000)} s` : "nenhum em 150 s");
  if (tocou) ok(nome, "alerta de verdade mostra o banner", viuReal, texto);
  await zonasDasQueDetectam(false);
  await ctx.close();
}

// Cena: zonas de teste no canal dos botões; as das câmeras que detectam ficam desligadas até a parte 4
await gateway([
  { type: "zonaSalvar", channel: CANAL, zona: "invasao", pontos: ZONA_TESTE.invasao },
  { type: "zonaSalvar", channel: CANAL, zona: "campainha", pontos: ZONA_TESTE.campainha },
  { type: "zonaLigar", channel: CANAL, zona: "invasao", ligada: true },
  { type: "zonaLigar", channel: CANAL, zona: "campainha", ligada: true },
]);
await zonasDasQueDetectam(false);
const navegador = await chromium.launch({ channel: "msedge", headless: true, args: ["--autoplay-policy=user-gesture-required"] });
try {
  for (const d of ["celular", "pc"]) await rodada(navegador, d);
} finally {
  await navegador.close();
}
const falhas = resultados.filter((r) => !r.passou).length;
console.log(`\n${resultados.length - falhas} de ${resultados.length} passaram`);
if (SAIDA) writeFileSync(SAIDA, JSON.stringify(resultados, null, 2));
process.exit(falhas ? 1 : 0);
