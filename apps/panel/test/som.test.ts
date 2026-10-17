// Som do alerta (src/lib/som.ts) com um AudioContext de mentira: o que acontece quando o
// áudio ainda está ligando, quando nunca liga e quando é interrompido no meio.
// Rodar: pnpm --filter panel test
import assert from "node:assert/strict";
import { test } from "node:test";

class ContextoFalso extends EventTarget {
  state = "suspended";
  currentTime = 0;
  destination = {};
  osciladores = 0;
  /** ms até o resume() ligar o áudio; -1 = nunca liga (falta um toque) */
  demora = -1;
  resumes = 0;
  suspends = 0;
  fechado = false;
  resume(): Promise<void> {
    this.resumes++;
    // "interrupted" do WebKit: resume() sozinho não desfaz (bugs 217606, 276016, 283419)
    if (this.demora < 0 || this.state === "interrupted") return new Promise(() => {});
    return new Promise((ok) =>
      setTimeout(() => {
        this.muda("running");
        ok();
      }, this.demora),
    );
  }
  suspend(): Promise<void> {
    this.suspends++;
    this.muda("suspended");
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.fechado = true;
    return Promise.resolve();
  }
  muda(estado: string): void {
    if (this.state === estado) return;
    this.state = estado;
    this.dispatchEvent(new Event("statechange"));
  }
  createOscillator() {
    this.osciladores++;
    const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return { type: "", frequency: param, connect: (x: unknown) => x, start() {}, stop() {} };
  }
  createGain() {
    const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return { gain: param, connect: (x: unknown) => x };
  }
  createBufferSource() {
    return { buffer: null, connect() {}, start() {} };
  }
  createBuffer() {
    return {};
  }
}

const g = globalThis as unknown as Record<string, unknown>;
let ctx!: ContextoFalso;
let criados = 0;
// ms até o resume() de um contexto NOVO ligar (criado dentro de um toque, ele liga)
let demoraNovos = -1;
const ativacao = { hasBeenActive: true };
g.window = {
  AudioContext: class extends ContextoFalso {
    constructor() {
      super();
      this.demora = demoraNovos;
      criados++;
      ctx = this;
    }
  },
};
const doc = { hidden: false };
g.document = doc;
Object.defineProperty(globalThis, "navigator", { value: { userActivation: ativacao }, configurable: true });

// Toques diferentes ficam a mais de 1 s um do outro (o mesmo toque — pointerdown e o click logo
// depois — não recria o áudio duas vezes): o relógio do módulo anda por este deslocamento.
let desloca = 0;
const agoraReal = Date.now;
Date.now = () => agoraReal() + desloca;
const outroToque = () => {
  desloca += 2000;
};
const som = await import("../src/lib/som.ts");
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SIRENE = 1; // osciladores por som
const CAMPAINHA = 4;

test("sem toque nenhum: desiste logo e devolve false (o painel mostra 'tocar som')", async () => {
  ativacao.hasBeenActive = false;
  const t0 = Date.now();
  assert.equal(await som.toca("invasao"), false);
  assert.ok(Date.now() - t0 < 700, "não fica esperando um áudio que não vai ligar");
  assert.equal(ctx.osciladores, 0);
});

test("áudio ainda ligando depois do toque: o som espera e sai quando liga (antes desistia em 0,4 s)", async () => {
  ativacao.hasBeenActive = true;
  ctx.demora = 1200;
  const t0 = Date.now();
  assert.equal(await som.toca("campainha"), true);
  const levou = Date.now() - t0;
  assert.ok(levou >= 1100 && levou < 2000, `saiu quando o áudio ligou (${levou} ms)`);
  assert.equal(ctx.osciladores, CAMPAINHA);
  assert.equal(som.somLiberado(), true);
});

test("áudio ligado: toca na hora; interrompido no meio, toca de novo ao voltar", async () => {
  ctx.osciladores = 0;
  assert.equal(await som.toca("invasao"), true);
  assert.equal(ctx.osciladores, SIRENE);
  // o som da notificação do sistema interrompe o do painel (iPhone)
  const antes = ctx.resumes;
  ctx.demora = 300;
  ctx.muda("interrupted");
  assert.ok(ctx.resumes > antes, "pede para religar sem esperar toque");
  await espera(500);
  assert.equal(ctx.state, "running");
  assert.equal(ctx.osciladores, 2 * SIRENE, "a sirene tocou de novo");
  // interrupção muito depois do som acabar não toca nada
  await espera(3200);
  ctx.muda("interrupted");
  await espera(500);
  assert.equal(ctx.osciladores, 2 * SIRENE);
});

test("o mesmo pedido duas vezes enquanto espera (alerta + botão 'tocar som') toca uma vez só", async () => {
  ctx.osciladores = 0;
  ctx.demora = -1;
  ctx.muda("suspended");
  const a = som.toca("campainha");
  const b = som.toca("campainha");
  ctx.muda("running"); // o toque no botão religou o áudio
  assert.deepEqual(await Promise.all([a, b]), [true, true]);
  assert.equal(ctx.osciladores, CAMPAINHA);
});

test("voltar para a frente religa o áudio sem toque", () => {
  ctx.demora = -1;
  ctx.muda("suspended");
  const antes = ctx.resumes;
  som.religaSom();
  assert.ok(ctx.resumes > antes);
});

test("botão testar: toca dentro do toque e o alerta de teste que volta do servidor não toca de novo", async () => {
  ctx.demora = 0;
  ctx.muda("running");
  ctx.osciladores = 0;
  assert.equal(await som.tocaTeste("campainha"), true);
  assert.equal(ctx.osciladores, CAMPAINHA, "tocou na hora");
  assert.equal(som.jaTocouTeste("invasao"), false, "outro tipo não conta");
  assert.equal(som.jaTocouTeste("campainha"), true, "o alerta de teste do servidor não repete o som");
  assert.equal(som.jaTocouTeste("campainha"), false, "só uma vez");
});

test("chave de silencioso / notificação deixam o áudio em 'interrupted': o próximo toque troca o contexto", async () => {
  // (até 15/10: suspend + resume no mesmo contexto; no iPhone ele podia voltar "running" e mudo)
  outroToque();
  som.destravaSom(); // o 1º toque da sessão destrava
  demoraNovos = 50;
  ctx.demora = 50;
  ctx.muda("running");
  const velho = ctx;
  ctx.muda("interrupted"); // resume() sozinho ficaria preso
  outroToque();
  som.destravaSom(); // o próximo toque
  await espera(200);
  assert.ok(velho.fechado, "o interrompido foi fechado");
  assert.notEqual(ctx, velho);
  assert.equal(ctx.state, "running");
});

test("áudio que não volta de jeito nenhum: o toque seguinte cria um novo", async () => {
  const velho = ctx;
  velho.demora = -1;
  velho.muda("suspended");
  outroToque();
  som.destravaSom(); // pede para religar: não volta
  await espera(700);
  outroToque();
  som.destravaSom(); // toque seguinte, depois de 600 ms preso
  assert.ok(velho.fechado, "o preso foi fechado");
  assert.notEqual(ctx, velho, "um contexto novo, criado dentro do toque");
});

// ── 16/10: "running" e mudo (WebKit 283419) ─────────────────────────────────────────────
// O iPhone deixa o contexto "running" sem som depois de outro áudio (a notificação). O painel
// só voltava fechando e abrindo.

async function ligadoLimpo(): Promise<ContextoFalso> {
  demoraNovos = 0;
  outroToque();
  som.destravaSom(true); // contexto novo, criado "no toque"
  await espera(30);
  assert.equal(ctx.state, "running");
  return ctx;
}

test("botão testar: SEMPRE toca num contexto novo (o velho pode estar running e mudo)", async () => {
  const velho = await ligadoLimpo();
  const n0 = criados;
  velho.osciladores = 0;
  outroToque();
  const ok = await som.tocaTeste("invasao");
  assert.equal(ok, true);
  assert.equal(criados, n0 + 1, "criou um contexto");
  assert.ok(velho.fechado, "fechou o velho");
  assert.equal(velho.osciladores, 0, "nada foi para o contexto velho");
  assert.equal(ctx.osciladores, SIRENE, "a sirene saiu no novo");
});

test("a página saiu da frente: o service worker ouve 'não toco' (push com som) e o 1º toque recria", async () => {
  await ligadoLimpo();
  assert.equal(som.somPronto(), true, "ligado e limpo: o painel toca");
  doc.hidden = true;
  som.saiuDaFrente();
  doc.hidden = false;
  assert.equal(som.somPronto(), false, "voltou: não garante o som até um toque");
  const velho = ctx;
  outroToque();
  som.destravaSom(); // um toque qualquer na página
  await espera(30);
  assert.ok(velho.fechado);
  assert.equal(som.somPronto(), true, "contexto novo: volta a tocar ele mesmo");
});

test("relógio do áudio parado com o estado running: tratado como mudo", async () => {
  await ligadoLimpo();
  assert.equal(som.somPronto(), true); // amostra do relógio
  await espera(600); // o relógio falso não anda (currentTime fica 0): running e parado
  assert.equal(som.somPronto(), false, "parado = mudo: push com som");
  const velho = ctx;
  outroToque();
  som.destravaSom();
  assert.ok(velho.fechado, "o toque seguinte troca o contexto");
});

test("alerta sem toque com o contexto suspeito: suspend + resume antes de tocar", async () => {
  const c = await ligadoLimpo();
  som.saiuDaFrente();
  c.osciladores = 0;
  const s0 = c.suspends;
  const ok = await som.toca("campainha");
  assert.equal(ok, true);
  assert.ok(c.suspends > s0, "suspendeu e religou antes");
  assert.equal(c.osciladores, CAMPAINHA);
});

test("o mesmo toque (pointerdown e o click do 'testar') não troca o contexto duas vezes", async () => {
  const velho = await ligadoLimpo();
  som.saiuDaFrente();
  outroToque();
  som.destravaSom(); // pointerdown: suspeito, recria
  const novo = ctx;
  assert.ok(velho.fechado);
  assert.notEqual(novo, velho);
  await som.tocaTeste("campainha"); // click do mesmo toque, ~100 ms depois
  assert.equal(ctx, novo, "o contexto recém-destravado continua");
  assert.equal(novo.fechado, false);
});


// ── 16/10, 13:46: reserva pelo elemento <audio> ─────────────────────────────────────────────
// Registro do iPhone: alerta com o painel oculto (WebAudio suspenso) → toque no push → o painel volta
// à frente, mas o WebAudio só religa com um toque NA PÁGINA. O elemento liberado no 1º toque toca sem.
class AudioFalso {
  static tocados: string[] = [];
  src = "";
  play(): Promise<void> {
    AudioFalso.tocados.push(this.src);
    return Promise.resolve();
  }
  pause() {}
}

test("alerta com o painel oculto toca pelo elemento ao voltar à frente (toque no push)", async () => {
  g.Audio = AudioFalso;
  demoraNovos = 0;
  outroToque();
  som.destravaSom(true); // um toque qualquer da sessão: libera também o elemento
  await espera(30);
  assert.equal(AudioFalso.tocados.length, 2, "o silêncio de liberar (um elemento por som)");
  // o painel sai da frente: o iPhone suspende o WebAudio
  doc.hidden = true;
  som.saiuDaFrente();
  ctx.demora = -1;
  ctx.muda("suspended");
  assert.equal(await som.toca("invasao"), false, "oculto: não toca (o push toca o som do aparelho)");
  // toque no push: o painel volta à frente, sem toque na página
  doc.hidden = false;
  som.religaSom();
  await espera(10);
  assert.equal(AudioFalso.tocados.length, 3, "a sirene saiu pelo elemento");
  assert.match(AudioFalso.tocados[2], /^blob:/);
  som.religaSom(); // voltar de novo não repete o mesmo alerta
  await espera(10);
  assert.equal(AudioFalso.tocados.length, 3);
});

test("WebAudio suspenso com o elemento liberado: o alerta sai na hora pelo elemento", async () => {
  desloca += 4000; // a sirene do teste anterior já acabou (senão esta espera na fila: um depois do outro)
  ctx.demora = -1;
  ctx.muda("suspended");
  const antes = AudioFalso.tocados.length;
  const t0 = Date.now();
  assert.equal(await som.toca("campainha"), true);
  assert.ok(Date.now() - t0 < 100, "não espera o WebAudio");
  assert.equal(AudioFalso.tocados.length, antes + 1);
});

test("app aberto pelo push com o painel FECHADO: o 1º toque em qualquer lugar toca o alerta", async () => {
  // Página nova (módulo carregado do zero): o iPhone não deixa tocar antes de um toque nela; quem soou
  // foi o push. O alerta fica guardado e o 1º toque — em "ver câmera", "fechar" ou na tela — o toca.
  const fresco = await import("../src/lib/som.ts?pagina-nova");
  ativacao.hasBeenActive = false;
  demoraNovos = -1;
  assert.equal(await fresco.toca("invasao"), false, "antes de qualquer toque: não toca");
  ativacao.hasBeenActive = true;
  demoraNovos = 0;
  outroToque();
  fresco.destravaSom(); // um toque qualquer, não o "tocar som"
  await espera(50);
  assert.equal(ctx.state, "running");
  assert.equal(ctx.osciladores, SIRENE, "a sirene que ficou sem som saiu no 1º toque");
  outroToque();
  fresco.destravaSom(); // o toque seguinte não repete
  await espera(50);
  assert.equal(ctx.osciladores, SIRENE);
});

test("o mesmo alerta pedido duas vezes no mesmo toque (banner + destravamento) toca uma vez só", async () => {
  demoraNovos = 0;
  outroToque();
  som.destravaSom(true);
  await espera(30);
  ctx.osciladores = 0;
  const a = await som.toca("invasao");
  const b = await som.toca("invasao"); // o 2º pedido, com a sirene ainda tocando
  assert.deepEqual([a, b], [true, true]);
  assert.equal(ctx.osciladores, SIRENE, "uma sirene só (14:03 no iPhone: saía 2 vezes)");
});


test("WebAudio 'running' com o relógio parado depois de tocar: toca de novo pelo elemento (14:18 no iPhone)", async () => {
  demoraNovos = 0;
  outroToque();
  som.destravaSom(true);
  await espera(30);
  const antes = AudioFalso.tocados.length;
  assert.equal(await som.toca("campainha"), true); // saiu pelo WebAudio... que não anda (relógio falso parado)
  await espera(450);
  // (a conferência do teste anterior também pode tocar aqui: o relógio falso nunca anda)
  assert.ok(AudioFalso.tocados.length > antes, "o elemento tocou a campainha");
  assert.match(AudioFalso.tocados.at(-1) ?? "", /^blob:/);
});

test("campainha e invasão juntas: um depois do outro, nunca os dois ao mesmo tempo (16/10)", async () => {
  desloca += 4000;
  demoraNovos = 0;
  outroToque();
  som.destravaSom(true);
  await espera(30);
  const ordem: string[] = [];
  const t0 = Date.now();
  const a = som.toca("campainha").then(() => ordem.push(`campainha ${Date.now() - t0}`));
  const b = som.toca("invasao").then(() => ordem.push(`invasao ${Date.now() - t0}`));
  await Promise.all([a, b]);
  assert.equal(ordem.length, 2);
  assert.match(ordem[0], /^campainha/);
  const espera_ms = Number(ordem[1].split(" ")[1]);
  assert.ok(espera_ms >= 2700, `a sirene esperou a campainha acabar (${espera_ms} ms)`);
});


test("a ordem de criação do alerta manda na fila, e o som sozinho sai sem espera (17/10)", async () => {
  // Pelo WebSocket o gateway manda os alertas na ordem em que foram criados e o painel toca nessa
  // ordem, um depois do outro. O que NÃO pode voltar é uma janela de espera antes de tocar: medido
  // em 17/10, segurar o som 150 ms para ordenar o caso raro (push x WebSocket) atrasava o alerta de
  // zona e quebrava o 1º toque e a volta à frente do iPhone. Este teste é a trava disso.
  desloca += 8000;
  demoraNovos = 0;
  outroToque();
  som.destravaSom(true);
  await espera(30);
  ctx.osciladores = 0;
  const t0 = Date.now();
  const ordem: string[] = [];
  const criadoCampainha = t0 - 2000;
  const criadoInvasao = criadoCampainha + 1000; // criada 1 s depois
  const a = som.toca("campainha", criadoCampainha).then(() => ordem.push(`campainha ${Date.now() - t0}`));
  const b = som.toca("invasao", criadoInvasao).then(() => ordem.push(`invasao ${Date.now() - t0}`));
  await Promise.all([a, b]);
  assert.match(ordem[0], /^campainha/, `ordem: ${ordem.join(" | ")}`);
  assert.ok(Number(ordem[0].split(" ")[1]) < 400, `o 1º som sai sem janela de espera (${ordem[0]})`);
  assert.ok(Number(ordem[1].split(" ")[1]) >= 2700, `a sirene esperou a campainha acabar (${ordem[1]})`);
});

test("os dois sons NUNCA saem juntos, nem quando o audio religa com o outro tocando (17/10)", async () => {
  // Pedido do dono: um sempre espera o outro terminar. A brecha: com a pagina OCULTA o alerta fica
  // pendente (o elemento <audio> nao vale oculto); ao voltar a frente o outro som sai pelo elemento
  // e, quando o WebAudio religa, o pendente disparava POR CIMA — pelo seu proprio elemento <audio>,
  // que toca por fora do WebAudio. Sem a guarda em aoMudar, este teste falha.
  g.Audio = AudioFalso;
  desloca += 12_000;
  demoraNovos = 0;
  outroToque();
  som.destravaSom(true);
  await espera(30);

  // 1) pagina oculta e audio suspenso: a invasao fica PENDENTE (o elemento nao vale oculto)
  doc.hidden = true;
  som.saiuDaFrente();
  ctx.demora = -1;
  ctx.muda("suspended");
  const invasao = som.toca("invasao");
  await espera(60);

  // 2) volta a frente e a campainha sai pelo elemento <audio>, tocando ~2,7 s
  doc.hidden = false;
  const antes = AudioFalso.tocados.length;
  void som.toca("campainha");
  await espera(150);
  assert.ok(AudioFalso.tocados.length > antes, "a campainha saiu pelo elemento");

  // 3) o WebAudio religa no meio da campainha: a sirene nao pode entrar por cima, nem pelo
  //    WebAudio nem por um SEGUNDO elemento <audio>
  const durante = AudioFalso.tocados.length;
  ctx.osciladores = 0;
  ctx.demora = 0;
  ctx.muda("running");
  await espera(400);
  assert.equal(ctx.osciladores, 0, "a sirene entrou por cima da campainha (WebAudio)");
  assert.equal(AudioFalso.tocados.length, durante, "a sirene entrou por cima da campainha (elemento)");
  await invasao;
});
