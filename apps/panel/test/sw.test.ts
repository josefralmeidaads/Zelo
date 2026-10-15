// Service worker (public/sw.js) num ambiente de mentira: o push de alerta de zona sai sem som do
// sistema quando o painel está visível neste aparelho (quem toca é o painel), e com som quando não.
// Rodar: pnpm --filter panel test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const codigo = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

function carrega(janelas: { visibilityState: string }[]) {
  const ouvintes: Record<string, (e: unknown) => void> = {};
  const mostradas: { titulo: string; opcoes: Record<string, unknown> }[] = [];
  const recados: unknown[] = [];
  const self = {
    addEventListener: (tipo: string, f: (e: unknown) => void) => (ouvintes[tipo] = f),
    registration: {
      showNotification: (titulo: string, opcoes: Record<string, unknown>) => {
        mostradas.push({ titulo, opcoes });
        return Promise.resolve();
      },
    },
    clients: {
      matchAll: () => Promise.resolve(janelas.map((j) => ({ ...j, postMessage: (m: unknown) => recados.push(m) }))),
    },
    skipWaiting: () => Promise.resolve(),
  };
  vm.runInNewContext(codigo, { self, caches: {}, location: { origin: "http://x" }, URL, fetch: () => {} });
  const push = async (dados: object) => {
    let espera: Promise<unknown> = Promise.resolve();
    ouvintes.push({ data: { json: () => dados }, waitUntil: (p: Promise<unknown>) => (espera = p) });
    await espera;
  };
  return { push, mostradas, recados };
}

const ALERTA = { titulo: "🚨 INVASÃO — Canal 4", corpo: "Pessoa", tag: "4-i-1792000000000", alerta: "invasao", imagem: "/eventos/x.jpg" };

test("painel visível neste aparelho: alerta de zona sem som do sistema (o painel toca a sirene)", async () => {
  const sw = carrega([{ visibilityState: "visible" }]);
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

test("aviso comum (pessoa, veículo) não muda com o painel aberto", async () => {
  const sw = carrega([{ visibilityState: "visible" }]);
  await sw.push({ titulo: "Pessoa em Canal 1", corpo: "1 pessoa", tag: "1-p-1792000000000" });
  assert.equal(sw.mostradas[0].opcoes.silent, false);
  assert.equal(sw.recados.length, 0);
});
