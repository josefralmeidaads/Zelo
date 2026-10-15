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
const ativacao = { hasBeenActive: true };
g.window = {
  AudioContext: class extends ContextoFalso {
    constructor() {
      super();
      ctx = this;
    }
  },
};
g.document = { hidden: false };
Object.defineProperty(globalThis, "navigator", { value: { userActivation: ativacao }, configurable: true });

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

test("chave de silencioso / notificação deixam o áudio em 'interrupted': suspend + resume religa", async () => {
  ctx.demora = 50;
  ctx.muda("running");
  const s0 = ctx.suspends;
  ctx.muda("interrupted"); // resume() sozinho ficaria preso
  som.destravaSom(); // o próximo toque
  await espera(200);
  assert.ok(ctx.suspends > s0, "suspendeu antes de religar");
  assert.equal(ctx.state, "running");
});

test("áudio que não volta de jeito nenhum: o toque seguinte cria um novo", async () => {
  const velho = ctx;
  velho.demora = -1;
  velho.muda("suspended");
  som.destravaSom(); // pede para religar: não volta
  await espera(700);
  som.destravaSom(); // toque seguinte, depois de 600 ms preso
  assert.ok(velho.fechado, "o preso foi fechado");
  assert.notEqual(ctx, velho, "um contexto novo, criado dentro do toque");
});
