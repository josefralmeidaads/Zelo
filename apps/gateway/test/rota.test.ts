// Pedido de reavaliação das rotas locais (20/10): o gateway só PEDE, nunca mexe em rota.
// Rodar: node --experimental-transform-types --test test/rota.test.ts
//
// O que importa aqui: sem a tarefa instalada, nada acontece nunca (custo zero para quem não
// usa); com a tarefa, o pedido é raro (no máximo um por minuto) por mais que as câmeras caiam.
import assert from "node:assert/strict";
import { test } from "node:test";
import { _define, _estado, pede } from "../src/rota.ts";

test("sem a tarefa instalada o Zelo nunca pede nada", () => {
  _define(false);
  assert.equal(pede("câmera 1 sem resposta"), false);
  assert.equal(pede("de novo"), false);
  assert.equal(_estado().ultimo, 0, "nem marca a hora: é um if e mais nada");
});

test("antes de perguntar se a tarefa existe, também não pede", () => {
  // `existe = null` é o estado da partida, antes de procuraTarefa() responder.
  _define(null as unknown as boolean);
  assert.equal(pede("cedo demais"), false);
});

test("com a tarefa, pede uma vez e segura o resto do minuto", () => {
  _define(true);
  const t0 = 1_000_000;
  assert.equal(pede("câmera 1 sem resposta", undefined, t0), true);
  assert.equal(pede("câmera 2 sem resposta", undefined, t0 + 1), false, "duas câmeras caindo = um pedido");
  assert.equal(pede("insistindo", undefined, t0 + 59_000), false);
  assert.equal(pede("passou o minuto", undefined, t0 + 60_001), true);
});

test("o motivo vai para o registro, sem dado de câmera além do canal", () => {
  _define(true, 0);
  const ditas: string[] = [];
  pede("câmera 3 dando a volta", (t) => ditas.push(t), 2_000_000);
  assert.equal(ditas.length, 1);
  assert.match(ditas[0], /^\[rota\] pedindo ao Windows para reavaliar as rotas \(câmera 3 dando a volta\)$/);
});
