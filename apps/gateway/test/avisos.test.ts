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

test("Sempre: avisa desarmado só na câmera marcada; armado avisa todas", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const enviados: string[] = [];
  const push = { aparelhos: 1, envia: async (p: { titulo: string }) => void enviados.push(p.titulo) };
  let armado = false;
  let consultas = 0;
  const av = new Avisos(
    push as never,
    mkdtempSync(join(tmpdir(), "zelo-ev-")),
    (ch) => `Canal ${ch}`,
    async () => (consultas++, armado),
    (ch) => ch === 1, // só a câmera 1 está com "Sempre"
    () => {},
  );
  const visita = (ch: number, n: number) => ({
    type: "visita" as const, channel: ch, grupo: "pessoas" as const, fase: "entrou" as const,
    visita: `${ch}-p-17916600000${n}0`, ts: 1791660000000, contagem: { PESSOA: 1 }, jpeg: "",
  });
  await av.recebe(visita(1, 1));
  await av.recebe(visita(2, 2));
  assert.deepEqual(enviados, ["Pessoa em Canal 1"]); // desarmado: só a com Sempre
  assert.equal(consultas, 1); // a câmera com Sempre nem consulta a central
  armado = true;
  await av.recebe(visita(2, 3));
  assert.deepEqual(enviados, ["Pessoa em Canal 1", "Pessoa em Canal 2"]);
});
