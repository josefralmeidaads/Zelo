// Teste ponta a ponta de TODAS as zonas das 8 câmeras + estresse (15/10), Playwright + Edge, contra a
// pilha de teste (4801; nunca a produção). Suba a pilha com 6 detectando:
//   DVR_RTSP=1 RTSP_ATRASO_MS=60 ZELO_DUAS_LENTES=6 CENARIO=real8 TETO=6 DET="1,2,3,5,6,7" node scripts/bateria/pilha9.mjs
// Parte A (celular e PC, cada câmera 1–8): "testar campainha" e "testar invasão" tocam no toque, uma vez,
//   com banner e push; toque duplo nos dois interruptores muda uma vez só; zona desligada aparece na aba Avisos.
// Parte B (estresse): 3 aparelhos abertos juntos (2 celulares + PC) por SEG segundos com as zonas das
//   câmeras que detectam ligadas: cada alerta do gateway tem de chegar a cada aparelho, tocar e sair no push.
// Uso: node scripts/e2e/zonas-todas.mjs [--seg=180] [--cams=1,...,8] [--log=<log da pilha>] [--saida=x.json]
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const args = process.argv.slice(2);
const opc = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split("=").slice(1).join("=") ?? d;
const BASE = opc("url", "http://127.0.0.1:4801");
const LOG = opc("log", "scripts/bateria/saida/e2e.log");
const SEG = Number(opc("seg", "180"));
const CAMS = opc("cams", "1,2,3,4,5,6,7,8").split(",").map(Number);
const DETECTAM = opc("det", "1,2,3,5,6,7").split(",").map(Number);
const SAIDA = opc("saida", "");
// nomes das câmeras na pilha de teste (pilha9.mjs, CENARIO=real8)
const NOMES = { 5: "Chácara (teste)", 6: "Garagem (teste)", 7: "Recanto (teste)", 8: "Casa da Roça (teste)" };
const nomeDe = (ch) => NOMES[ch] ?? `Canal ${ch}`;
const canalDe = (nome) => Number(Object.entries(NOMES).find(([, n]) => n === nome)?.[0] ?? nome.replace("Canal ", ""));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
// 16/10: o estresse travou 2 vezes sem dizer onde; cada passo vai ao stderr e tem prazo
const passo = (m) => console.error(`[${new Date().toTimeString().slice(0, 8)}] ${m}`);
const prazo = (p, ms, nome) =>
  Promise.race([p, new Promise((_, erro) => setTimeout(() => erro(new Error(`prazo de ${ms} ms: ${nome}`)), ms).unref())]);
const registro = () => readFileSync(LOG, "utf8");
const conta = (trecho) => registro().split(trecho).length - 1;
const res = { partes: [], estresse: {} };
const ok = (disp, nome, passou, det = "") => {
  res.partes.push({ disp, nome, passou, det });
  if (!passou || process.env.VERBOSO) console.log(`${passou ? "OK  " : "FALHOU"} [${disp}] ${nome}${det ? ` — ${det}` : ""}`);
};
const ZONAS = {
  invasao: [[0.0, 0.5], [0.5, 0.5], [0.5, 1.0], [0.0, 1.0]],
  campainha: [[0.5, 0.5], [1.0, 0.5], [1.0, 1.0], [0.5, 1.0]],
};

async function gateway(msgs) {
  const ws = new WebSocket(BASE.replace("http", "ws") + "/ws");
  await new Promise((ok, erro) => ((ws.onopen = ok), (ws.onerror = erro)));
  for (const m of msgs) ws.send(JSON.stringify(m));
  await dorme(500);
  ws.close();
}
const zonas = (canais, ligada) =>
  gateway(canais.flatMap((ch) => ["invasao", "campainha"].map((zona) => ({ type: "zonaLigar", channel: ch, zona, ligada }))));

// Por dentro da página: osciladores que tocam e alertas que chegam pelo WebSocket (com o atraso).
const instrumenta = () => {
  window.__som = { osc: 0 };
  window.__alertas = [];
  const AC = window.AudioContext;
  window.AudioContext = class extends AC {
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
  // reserva do painel (16/10): com o relógio do WebAudio parado o alerta sai por um <audio>. Conta em
  // osciladores equivalentes pela duração do WAV (invasão 3,05 s = 1; campainha 2,7 s = 4); o silêncio
  // de liberar o elemento (0,05 s) não conta.
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...x) {
    return play.apply(this, x).then((r) => {
      if (this.duration > 2.9) window.__som.osc += 1;
      else if (this.duration > 1) window.__som.osc += 4;
      return r;
    });
  };
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(...a) {
      super(...a);
      this.addEventListener("message", (e) => {
        if (typeof e.data !== "string" || !e.data.includes('"alerta"')) return;
        try {
          const m = JSON.parse(e.data);
          if (m.type === "alerta") window.__alertas.push({ zona: m.zona, ch: m.channel, teste: !!m.teste, atraso: Date.now() - m.ts, visita: m.visita, em: Date.now() });
        } catch {}
      });
    }
  };
};

const IPHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
};
const DISP = { celular: IPHONE, celular2: IPHONE, pc: { viewport: { width: 1366, height: 800 } } };

async function abre(nav, nome, url) {
  const ctx = await nav.newContext({ ...DISP[nome], serviceWorkers: "block" });
  await ctx.addInitScript(instrumenta);
  const pg = await ctx.newPage();
  await pg.goto(url);
  return { ctx, pg, movel: Boolean(DISP[nome].hasTouch) };
}
const toque = (a, alvo) => (a.movel ? alvo.tap() : alvo.click());

async function parteA(nav, nome) {
  await zonas(DETECTAM, false); // sem alertas de verdade misturados na contagem do som
  const a = await abre(nav, nome, `${BASE}/?vista=camera&cam=${CAMS[0]}`);
  const { pg } = a;
  const osc = () => pg.evaluate(() => window.__som.osc);
  for (const ch of CAMS) {
    await pg.goto(`${BASE}/?vista=camera&cam=${ch}`);
    const testar = (tipo) => pg.locator('span[title^="Manda o alerta de teste"] button', { hasText: tipo }).first();
    await testar("campainha").waitFor({ timeout: 20000 });
    await dorme(800);
    for (const [tipo, n, rotulo] of [
      ["campainha", 4, `Teste da campainha — ${nomeDe(ch)}`],
      ["invasão", 1, `TESTE DE INVASÃO — ${nomeDe(ch)}`],
    ]) {
      const antes = await osc();
      const pushAntes = conta(rotulo);
      const t0 = Date.now();
      await toque(a, testar(tipo));
      let tSom = null;
      for (let i = 0; i < 120 && tSom === null; i++) {
        if ((await osc()) >= antes + n) tSom = Date.now() - t0;
        else await dorme(10);
      }
      let banner = false;
      try {
        await pg.getByRole("alert").filter({ hasText: "teste" }).waitFor({ timeout: 6000 });
        banner = true;
      } catch {}
      await dorme(2200);
      const total = (await osc()) - antes;
      ok(nome, `câmera ${ch}: testar ${tipo} toca no toque`, tSom !== null && tSom < 600, `${tSom ?? "nunca"} ms`);
      ok(nome, `câmera ${ch}: testar ${tipo} toca uma vez`, total === n, `${total}/${n}`);
      ok(nome, `câmera ${ch}: testar ${tipo} mostra o banner`, banner);
      ok(nome, `câmera ${ch}: testar ${tipo} sai no push`, conta(rotulo) > pushAntes);
      const fechar = pg.getByRole("button", { name: "fechar" });
      if (await fechar.count()) await toque(a, fechar.first());
      await dorme(4200);
    }
    for (const zona of ["Invasão", "Campainha"]) {
      const chave = pg.getByRole("switch", { name: new RegExp(`^${zona} (ligada|desligada)`) });
      if (!(await chave.count())) {
        ok(nome, `câmera ${ch}: interruptor ${zona}`, false, "não achado");
        continue;
      }
      const antes = (await chave.getAttribute("aria-checked")) === "true";
      const trecho = `zona ${zona === "Invasão" ? "invasao" : "campainha"} da câmera ${ch} ->`;
      const n0 = conta(trecho);
      await toque(a, chave);
      await dorme(120);
      await toque(a, chave);
      await dorme(2000);
      const depois = (await chave.getAttribute("aria-checked")) === "true";
      ok(nome, `câmera ${ch}: toque duplo em ${zona} muda uma vez`, depois !== antes && conta(trecho) - n0 === 1, `${conta(trecho) - n0} troca(s)`);
      await dorme(800);
      await toque(a, chave); // volta como estava
      await dorme(1200);
    }
  }
  // aba Avisos: uma zona desligada de cada câmera aparece com "ligar"
  await zonas(CAMS, false);
  await pg.goto(`${BASE}/?aba=avisos`);
  await dorme(2500);
  for (const ch of CAMS) {
    const linha = pg.locator("li").filter({ hasText: nomeDe(ch) }).filter({ hasText: "desligada: não alerta" });
    const n = await linha.count();
    ok(nome, `câmera ${ch}: aba Avisos mostra as zonas desligadas`, n > 0);
  }
  const ligar = pg.getByRole("button", { name: "ligar", exact: true });
  const nLigar = await ligar.count();
  ok(nome, "aba Avisos: um \"ligar\" por zona desligada", nLigar === 2 * CAMS.length, `${nLigar} botões`);
  await zonas(CAMS, true);
  await a.ctx.close();
}

// Sons que o painel deve tocar (16/10, som.ts:toca): alerta com o MESMO som ainda tocando junta-se a
// ele (não toca por cima); com o OUTRO som tocando, espera ele acabar (+150 ms) e toca. Em osciladores
// equivalentes: campainha 4, invasão 1.
const DURA = { invasao: 3050, campainha: 2700 };
function sonsEsperados(alertas) {
  const fim = { invasao: 0, campainha: 0 };
  let n = 0;
  for (const x of [...alertas].sort((a, b) => a.em - b.em)) {
    const outro = x.zona === "invasao" ? "campainha" : "invasao";
    if (x.em < fim[x.zona]) continue;
    const ini = fim[outro] > x.em ? fim[outro] + 150 : x.em;
    fim[x.zona] = ini + DURA[x.zona];
    n += x.zona === "campainha" ? 4 : 1;
  }
  return n;
}

async function parteB(nav) {
  await zonas(DETECTAM, true);
  const paginas = {};
  for (const nome of ["celular", "celular2", "pc"]) {
    passo(`estresse: abre ${nome}`);
    paginas[nome] = await prazo(abre(nav, nome, `${BASE}/?vista=todas`), 60000, `abrir ${nome}`);
    // um toque na página libera o áudio (como quem abre o app)
    await prazo(toque(paginas[nome], paginas[nome].pg.locator("body")), 30000, `tocar ${nome}`);
  }
  await dorme(3000);
  // zera as páginas ANTES de abrir o observador (16/10: com a máquina carregada o alerta que chegava entre
  // os dois era apagado e contava como "faltou"); assim ele no máximo sobra na página
  const osc0 = {};
  for (const [n, p] of Object.entries(paginas)) {
    osc0[n] = await prazo(p.pg.evaluate(() => window.__som.osc), 30000, `zerar ${n}`);
    await prazo(p.pg.evaluate(() => (window.__alertas = [])), 30000, `zerar ${n}`);
  }
  // observador fora do navegador: a verdade do que o gateway mandou (com a visita de cada alerta)
  const enviados = [];
  const obs = new WebSocket(BASE.replace("http", "ws") + "/ws");
  obs.onmessage = (e) => {
    if (typeof e.data !== "string" || !e.data.includes('"alerta"')) return;
    const m = JSON.parse(e.data);
    if (m.type === "alerta" && !m.teste) enviados.push({ visita: m.visita, ch: m.channel, zona: m.zona, em: Date.now() });
  };
  await prazo(new Promise((ok) => (obs.onopen = ok)), 15000, "abrir o observador");
  passo(`estresse: medindo ${SEG} s`);
  const ini = registro().length;
  const lat0 = registro().split("\n").length;
  await dorme(SEG * 1000);
  await dorme(2500); // os últimos chegarem
  const trecho = registro().slice(ini);
  const doGateway = [...trecho.matchAll(/\[zona\] (?:🚨 INVASÃO|🔔 Campainha) — (.+) \((?:Pessoa)/g)].map((m) => canalDe(m[1]));
  const pushes = registro()
    .split("\n")
    .slice(lat0)
    .filter((l) => /^LAT \d+ \d+ (invasao|campainha)/.test(l))
    .map((l) => Number(l.split(" ")[1]));
  const est = { segundos: SEG, alertas_gateway: doGateway.length, por_camera: {}, pushes: pushes.length };
  for (const c of doGateway) est.por_camera[c] = (est.por_camera[c] ?? 0) + 1;
  pushes.sort((x, y) => x - y);
  est.push_ms_mediana = pushes[Math.floor(pushes.length / 2)] ?? null;
  est.push_ms_p95 = pushes[Math.min(pushes.length - 1, Math.floor(pushes.length * 0.95))] ?? null;
  for (const [n, p] of Object.entries(paginas)) {
    passo(`estresse: lê ${n}`);
    const al = (await prazo(p.pg.evaluate(() => window.__alertas), 30000, `ler ${n}`)).filter((x) => !x.teste);
    const recebidas = new Set(al.map((x) => x.visita));
    const faltaram = enviados.filter((x) => !recebidas.has(x.visita));
    if (faltaram.length) console.log(`[${n}] faltaram:`, JSON.stringify(faltaram.map((x) => ({ ...x, em: new Date(x.em).toISOString().slice(11, 23) }))));
    const osc = (await prazo(p.pg.evaluate(() => window.__som.osc), 30000, `ler o som de ${n}`)) - osc0[n];
    const esperado = sonsEsperados(al);
    const atrasos = al.map((x) => x.atraso).sort((x, y) => x - y);
    est[n] = {
      recebidos: al.length,
      sons_esperados: esperado,
      sons_tocados: osc,
      atraso_ms_mediana: atrasos[Math.floor(atrasos.length / 2)] ?? null,
      atraso_ms_p95: atrasos[Math.min(atrasos.length - 1, Math.floor(atrasos.length * 0.95))] ?? null,
    };
    ok(n, "estresse: recebeu todos os alertas do gateway", !faltaram.length && al.length >= doGateway.length, `${al.length}/${doGateway.length}`);
    ok(n, "estresse: tocou o som de cada alerta", osc >= esperado, `${osc} osciladores, esperado ≥ ${esperado}`);
    await prazo(p.ctx.close(), 30000, `fechar ${n}`).catch((e) => passo(String(e)));
  }
  ok("gateway", "estresse: cada alerta saiu no push (2 aparelhos inscritos na pilha = 1)", pushes.length >= doGateway.length, `${pushes.length} pushes, ${doGateway.length} alertas`);
  est.enviados_observador = enviados.length;
  obs.close();
  res.estresse = est;
  console.log("estresse:", JSON.stringify(est));
}

// cena: as duas zonas desenhadas em todas as câmeras, ligadas
await gateway(CAMS.flatMap((ch) => ["invasao", "campainha"].map((zona) => ({ type: "zonaSalvar", channel: ch, zona, pontos: ZONAS[zona] }))));
await zonas(CAMS, true);
const nav = await chromium.launch({ channel: "msedge", headless: true, args: ["--autoplay-policy=user-gesture-required"] });
try {
  if (!args.includes("--so-estresse")) for (const d of ["celular", "pc"]) await parteA(nav, d);
  await parteB(nav);
} finally {
  await nav.close();
}
const falhas = res.partes.filter((r) => !r.passou).length;
console.log(`${res.partes.length - falhas} de ${res.partes.length} passaram`);
if (SAIDA) writeFileSync(SAIDA, JSON.stringify(res, null, 2));
process.exit(falhas ? 1 : 0);
