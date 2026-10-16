// Service worker (public/sw.js) num ambiente de mentira: o push de alerta de zona sai sem som do
// sistema quando o painel está visível neste aparelho (quem toca é o painel), e com som quando não.
// Rodar: pnpm --filter panel test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const codigo = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

// responde: o que o painel diz quando o service worker pergunta se ele toca a sirene
// (undefined = não responde: página suspensa no iPhone).
function carrega(janelas: { visibilityState: string; responde?: boolean }[]) {
  const ouvintes: Record<string, (e: unknown) => void> = {};
  const mostradas: { titulo: string; opcoes: Record<string, unknown> }[] = [];
  const recados: unknown[] = [];
  const acoes: string[] = []; // focus / navigate / openWindow
  const self = {
    addEventListener: (tipo: string, f: (e: unknown) => void) => (ouvintes[tipo] = f),
    registration: {
      showNotification: (titulo: string, opcoes: Record<string, unknown>) => {
        mostradas.push({ titulo, opcoes });
        return Promise.resolve();
      },
    },
    clients: {
      matchAll: () =>
        Promise.resolve(
          janelas.map((j) => ({
            visibilityState: j.visibilityState,
            url: "http://x/",
            focus: () => (acoes.push("focus"), Promise.resolve()),
            navigate: (u: string) => (acoes.push(`navigate ${u}`), Promise.resolve()),
            postMessage: (m: { type?: string }, portas?: MessagePort[]) => {
              if (m?.type === "somPronto?") {
                if (j.responde !== undefined) portas?.[0]?.postMessage(j.responde);
                return;
              }
              recados.push(m);
            },
          })),
        ),
      openWindow: (u: string) => (acoes.push(`openWindow ${u}`), Promise.resolve()),
    },
    skipWaiting: () => Promise.resolve(),
    location: { origin: "http://x" },
  };
  vm.runInNewContext(codigo, { self, caches: {}, location: { origin: "http://x" }, URL, fetch: () => {}, MessageChannel, setTimeout, clearTimeout });
  const push = async (dados: object) => {
    let espera: Promise<unknown> = Promise.resolve();
    ouvintes.push({ data: { json: () => dados }, waitUntil: (p: Promise<unknown>) => (espera = p) });
    await espera;
  };
  const clica = async (url: string) => {
    let espera: Promise<unknown> = Promise.resolve();
    ouvintes.notificationclick({ notification: { close() {}, data: { url } }, waitUntil: (p: Promise<unknown>) => (espera = p) });
    await espera;
  };
  return { push, clica, mostradas, recados, acoes };
}

const ALERTA = { titulo: "🚨 INVASÃO — Canal 4", corpo: "Pessoa", tag: "4-i-1792000000000", alerta: "invasao", imagem: "/eventos/x.jpg" };

test("painel visível neste aparelho: alerta de zona sem som do sistema (o painel toca a sirene)", async () => {
  const sw = carrega([{ visibilityState: "visible", responde: true }]);
  await sw.push(ALERTA);
  assert.equal(sw.mostradas.length, 1, "a notificação continua aparecendo (o iPhone exige)");
  assert.equal(sw.mostradas[0].opcoes.silent, true);
  assert.equal(sw.recados.length, 1, "e o painel aberto recebe o alerta");
});

test("painel fechado ou em segundo plano: alerta com o som e a vibração do aparelho", async () => {
  for (const janelas of [[], [{ visibilityState: "hidden" }]]) {
    const sw = carrega(janelas);
    await sw.push(ALERTA);
    assert.equal(sw.mostradas[0].opcoes.silent, false);
    assert.ok(Array.isArray(sw.mostradas[0].opcoes.vibrate));
    assert.equal(sw.mostradas[0].opcoes.requireInteraction, true, "invasão fica até tocar");
  }
});

test("painel visível mas sem poder tocar (áudio travado ou página suspensa): push COM som (16/10)", async () => {
  for (const janela of [{ visibilityState: "visible", responde: false }, { visibilityState: "visible" }]) {
    const sw = carrega([janela]);
    const t = performance.now();
    await sw.push(ALERTA);
    assert.equal(sw.mostradas[0].opcoes.silent, false, JSON.stringify(janela));
    assert.ok(Array.isArray(sw.mostradas[0].opcoes.vibrate));
    assert.equal(sw.recados.length, 1, "o painel recebe o alerta mesmo assim");
    assert.ok(performance.now() - t < 400, "a pergunta tem prazo curto");
  }
  // dois painéis (PC e celular no mesmo aparelho não; mas duas abas): basta um tocar
  const sw = carrega([{ visibilityState: "visible", responde: false }, { visibilityState: "visible", responde: true }]);
  await sw.push(ALERTA);
  assert.equal(sw.mostradas[0].opcoes.silent, true);
});

test("aviso comum (pessoa, veículo) não muda com o painel aberto", async () => {
  const sw = carrega([{ visibilityState: "visible" }]);
  await sw.push({ titulo: "Pessoa em Canal 1", corpo: "1 pessoa", tag: "1-p-1792000000000" });
  assert.equal(sw.mostradas[0].opcoes.silent, false);
  assert.equal(sw.recados.length, 0);
});

test("tocar no push com o painel aberto: traz para a frente e manda abrir, SEM recarregar (16/10)", async () => {
  // Recarregar (navigate) perdia o áudio destravado do iPhone: o 1º som depois do toque não saía.
  const sw = carrega([{ visibilityState: "hidden" }]);
  await sw.clica("/?vista=camera&cam=3&evento=3-i-1792000000000");
  assert.deepEqual(sw.acoes, ["focus"]);
  // o recado nasce no contexto do service worker (vm): compara pelo conteúdo
  assert.equal(JSON.stringify(sw.recados), JSON.stringify([{ type: "abrir", url: "http://x/?vista=camera&cam=3&evento=3-i-1792000000000" }]));
  // sem painel aberto: abre um
  const vazio = carrega([]);
  await vazio.clica("/?aba=alarme");
  assert.deepEqual(vazio.acoes, ["openWindow http://x/?aba=alarme"]);
});

