// Quem escolhe o alvo de fila do econômico, por painel (19/10).
// Rodar: node --experimental-transform-types test/alvo.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { AlvoPainel } from "../src/alvo.ts";

const S = 1000;
/** Deixa o tempo correr com um ritmo fixo, decidindo a cada 5 s. */
function corre(a: AlvoPainel, modo: "manual" | "hibrido" | "automatico", escolha: 1500 | 800, qps: number, de: number, ate: number) {
  let r = a.decide(modo, escolha, qps, de);
  for (let t = de; t <= ate; t += 5 * S) r = a.decide(modo, escolha, qps, t);
  return r;
}

test("manual: vale o que o dono pôs, doa o que doer", () => {
  const a = new AlvoPainel(0);
  const r = corre(a, "manual", 1500, 2.6, 0, 120 * S);
  assert.equal(r.alvo, 1500);
  assert.equal(r.motivo, "escolha do dono");
});

test("painel recém-aberto não é julgado antes de ter ritmo", () => {
  const a = new AlvoPainel(0);
  assert.equal(a.decide("automatico", 1500, 0, 1 * S).alvo, 1500, "sem ritmo ainda");
  assert.equal(a.decide("automatico", 1500, 2.6, 9 * S).alvo, 1500, "ainda aquecendo");
});

test("híbrido: caminho que não leva o vídeo baixa o alvo, e só depois de aguentar 15 s", () => {
  const a = new AlvoPainel(0);
  const cedo = corre(a, "hibrido", 1500, 2.6, 11 * S, 20 * S);
  assert.equal(cedo.alvo, 1500, "10 s de aperto ainda não bastam");
  const depois = corre(a, "hibrido", 1500, 2.6, 21 * S, 40 * S);
  assert.equal(depois.alvo, 800, "aperto sustentado: desce");
  assert.match(depois.motivo, /não está levando o vídeo/);
});

test("híbrido: volta à escolha do dono só com folga sustentada", () => {
  const a = new AlvoPainel(0);
  corre(a, "hibrido", 1500, 2.6, 11 * S, 40 * S);
  const pouco = corre(a, "hibrido", 1500, 13.5, 45 * S, 70 * S);
  assert.equal(pouco.alvo, 800, "25 s de folga ainda não devolvem o alvo");
  const bastante = corre(a, "hibrido", 1500, 13.5, 75 * S, 120 * S);
  assert.equal(bastante.alvo, 1500, "folga sustentada: volta");
});

test("híbrido nunca SOBE o alvo por conta própria; automático sobe", () => {
  const h = new AlvoPainel(0);
  assert.equal(corre(h, "hibrido", 800, 13.5, 11 * S, 180 * S).alvo, 800, "híbrido só protege");
  const a = new AlvoPainel(0);
  const r = corre(a, "automatico", 800, 13.5, 11 * S, 180 * S);
  assert.equal(r.alvo, 1500, "automático busca o melhor dos dois");
  assert.match(r.motivo, /está levando o vídeo/);
});

test("faixa do meio não mexe em nada (não fica pulando)", () => {
  const a = new AlvoPainel(0);
  assert.equal(corre(a, "automatico", 1500, 8, 11 * S, 180 * S).alvo, 1500, "8 q/s: terra de ninguém");
});

test("trocar para manual devolve a escolha do dono na hora", () => {
  const a = new AlvoPainel(0);
  assert.equal(corre(a, "hibrido", 1500, 2.6, 11 * S, 40 * S).alvo, 800);
  assert.equal(a.decide("manual", 1500, 2.6, 41 * S).alvo, 1500, "o dono mandou");
});

test("o motivo diz o ritmo medido, para aparecer na tela", () => {
  const a = new AlvoPainel(0);
  const r = corre(a, "automatico", 1500, 2.64, 11 * S, 40 * S);
  assert.match(r.motivo, /2,6|2\.6/);
});
