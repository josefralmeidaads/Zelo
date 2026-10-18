// Local inteiro sem câmera (locais.ts) e o texto do aviso (avisos.ts), com relógio de mentira.
// Rodar: node --experimental-transform-types --test test/locais.test.ts
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { Avisos } from "../src/avisos.ts";
import { Locais, lerLocais, type MudancaLocal } from "../src/locais.ts";
import type { Push } from "../src/push.ts";

const MIN = 60_000;

function monta() {
  mock.timers.reset(); // um teste que falhou não deixa o relógio ligado para o próximo
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2026, 9, 15, 10, 9) }); // 07:09 em Brasília
  const avisos: MudancaLocal[] = [];
  const l = new Locais({ Escritório: [1, 2, 3, 4, 6, 7], Chácara: [5, 8] }, (m) => avisos.push(m), () => {}, 5 * MIN, MIN);
  return { l, avisos };
}

// Todas as conexões abertas de um local mudam de fase juntas (o caminho caiu ou voltou).
const escritorio = (l: Locais, f: string) => {
  for (const ch of [1, 2, 3, 4, 6]) l.fase(ch, "deteccao", f);
};

test("lerLocais: nomes, canais válidos e lixo ignorado", () => {
  assert.deepEqual(lerLocais("Escritório=1,2,3,4,6,7;Chácara=5,8", 8), { Escritório: [1, 2, 3, 4, 6, 7], Chácara: [5, 8] });
  assert.deepEqual(lerLocais(" A = 1, 9 ,1 ; =3; B=; C=x", 8), { A: [1] });
  assert.deepEqual(lerLocais(undefined, 8), {});
});

test("queda curta (8 s, Tailscale trocando de caminho) não avisa", () => {
  const { l, avisos } = monta();
  escritorio(l, "streaming");
  escritorio(l, "erro");
  mock.timers.tick(8000);
  escritorio(l, "conectando");
  escritorio(l, "streaming");
  mock.timers.tick(30 * MIN);
  assert.equal(avisos.length, 0);
  assert.equal(l.resumo().Escritório?.estado, "ok");
  mock.timers.reset();
});

test("uma câmera fora não é o local fora", () => {
  const { l, avisos } = monta();
  escritorio(l, "streaming");
  l.fase(6, "deteccao", "erro"); // só a Garagem caiu
  mock.timers.tick(30 * MIN);
  assert.equal(avisos.length, 0);
  assert.equal(l.situacao("Escritório"), "online");
  mock.timers.reset();
});

test("15/10: fora das 07:09 às 09:30 = um aviso de queda (07:14) e um de volta", () => {
  const { l, avisos } = monta();
  escritorio(l, "streaming");
  l.fase(5, "deteccao", "streaming");
  const caiu = Date.now();
  escritorio(l, "erro");
  l.fase(5, "deteccao", "erro");
  // a sonda alterna conectando/erro o tempo todo: não reinicia a contagem nem repete aviso
  for (let i = 0; i < 25; i++) {
    mock.timers.tick(14_000);
    escritorio(l, i % 2 ? "erro" : "conectando");
  }
  assert.equal(avisos.length, 2, "um aviso por local depois de 5 min");
  mock.timers.tick(141 * MIN - 25 * 14_000);
  assert.equal(avisos.length, 2, "e só um, por mais que dure");
  assert.deepEqual(
    avisos.map((a) => [a.local, a.fase, a.desde === caiu]),
    [
      ["Escritório", "fora", true],
      ["Chácara", "fora", true],
    ],
  );
  escritorio(l, "streaming"); // 09:30: volta
  const voltou = Date.now();
  mock.timers.tick(59_000);
  assert.equal(avisos.length, 2, "volta só depois de 60 s de pé");
  mock.timers.tick(2000);
  assert.equal(avisos.length, 3);
  assert.deepEqual([avisos[2]?.local, avisos[2]?.fase, avisos[2]?.ate === voltou, avisos[2]?.desde === caiu], ["Escritório", "volta", true, true]);
  mock.timers.tick(30 * MIN);
  assert.equal(avisos.length, 3, "nada mais depois da volta");
  mock.timers.reset();
});

test("volta que pisca (10 s de pé e cai de novo) não avisa nada", () => {
  const { l, avisos } = monta();
  escritorio(l, "erro");
  mock.timers.tick(6 * MIN);
  assert.equal(avisos.length, 1);
  escritorio(l, "streaming");
  mock.timers.tick(10_000);
  escritorio(l, "erro");
  mock.timers.tick(30 * MIN);
  assert.equal(avisos.length, 1, "seguiu fora: nem 'voltou', nem outro 'caiu'");
  assert.equal(l.resumo().Escritório?.estado, "fora");
  escritorio(l, "streaming");
  mock.timers.tick(2 * MIN);
  assert.equal(avisos.length, 2);
  assert.equal(avisos[1]?.fase, "volta");
  mock.timers.reset();
});

test("conexões fechadas de propósito (ninguém detecta nem assiste) não contam como queda", () => {
  const { l, avisos } = monta();
  l.fase(5, "deteccao", "erro");
  mock.timers.tick(2 * MIN);
  l.fase(5, "deteccao", "parado"); // teto pausou a câmera da chácara
  assert.equal(l.situacao("Chácara"), "desconhecido");
  mock.timers.tick(30 * MIN);
  assert.equal(avisos.length, 0);
  mock.timers.reset();
});

test("sem ZELO_LOCAIS: não guarda nada", () => {
  const l = new Locais({}, () => assert.fail("não devia avisar"), () => {});
  assert.equal(l.configurado, false);
  l.fase(1, "deteccao", "erro");
  assert.deepEqual(l.resumo(), {});
});

test("aviso no celular: texto de queda e de volta, mesma tag; desligado no perfil não envia", () => {
  const enviados: Record<string, unknown>[] = [];
  const push = { aparelhos: 1, envia: async (p: Record<string, unknown>) => void enviados.push(p) } as unknown as Push;
  const a = new Avisos(push, mkdtempSync(join(tmpdir(), "zelo-local-")), (ch) => `Canal ${ch}`, async () => false, () => false, () => {});
  const desde = Date.UTC(2026, 9, 15, 10, 9); // 07:09 em Brasília
  const ate = Date.UTC(2026, 9, 15, 12, 30); // 09:30
  a.local({ local: "Chácara", fase: "fora", desde, cameras: [5, 8] }, true);
  a.local({ local: "Chácara", fase: "volta", desde, ate, cameras: [5, 8] }, true);
  a.local({ local: "Chácara", fase: "fora", desde, cameras: [5, 8] }, false);
  assert.deepEqual(
    enviados.map((p) => [p.titulo, p.corpo, p.tag]),
    [
      ["Chácara sem câmeras", "Nenhuma das 2 câmeras responde desde 07:09", "local-Chácara"],
      ["Chácara voltou", "Câmeras de volta às 09:30 · ficou fora 2 h 21 min (desde 07:09)", "local-Chácara"],
    ],
  );
});
