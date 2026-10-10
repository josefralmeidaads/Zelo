// Texto dos avisos e formato do id da visita.
// Rodar: node --experimental-transform-types --test test/avisos.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ID_VISITA, resumo } from "../src/avisos.ts";

test("resumo legível por grupo", () => {
  assert.equal(resumo({ PESSOA: 1 }, "pessoas"), "1 pessoa");
  assert.equal(resumo({ PESSOA: 3 }, "pessoas"), "3 pessoas");
  assert.equal(resumo({ CARRO: 1, MOTO: 1 }, "veiculos"), "1 carro, 1 moto");
  assert.equal(resumo({ CARRO: 2 }, "veiculos"), "2 carros");
  assert.equal(resumo(undefined, "veiculos"), "1 veículo");
});

test("id da visita: câmera, grupo e instante", () => {
  assert.ok(ID_VISITA.test("1-p-1791660305958"));
  assert.ok(ID_VISITA.test("12-v-1791660305958"));
  assert.ok(!ID_VISITA.test("1-1791660305958"));
  assert.ok(!ID_VISITA.test("../1-p-1791660305958"));
});
