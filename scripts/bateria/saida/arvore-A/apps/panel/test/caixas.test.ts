// Caixa que anda até o quadro exibido (src/lib/video.ts, 16/10). Rodar: pnpm --filter panel test
import assert from "node:assert/strict";
import { test } from "node:test";
import { andaCaixas } from "../src/lib/video.ts";

const carro = { cls: "CARRO" as const, conf: 0.9, x: 0.5, y: 0.4, w: 0.2, h: 0.2, vx: -0.5, vy: 0.1 };
const parado = { cls: "PESSOA" as const, conf: 0.8, x: 0.1, y: 0.1, w: 0.05, h: 0.2 };

test("carro rápido: a caixa anda v × idade até o quadro exibido", () => {
  const [c, p] = andaCaixas([carro, parado], 200);
  assert.ok(Math.abs(c.x - 0.4) < 1e-9 && Math.abs(c.y - 0.42) < 1e-9);
  assert.equal(p, parado, "quem não tem velocidade fica igual (mesmo objeto)");
});

test("limite de 0,4 s; idade zero ou negativa não mexe; sem velocidade devolve a mesma lista", () => {
  const [c] = andaCaixas([carro], 2000);
  assert.ok(Math.abs(c.x - 0.3) < 1e-9, "2 s viram 0,4 s");
  const l = [carro];
  assert.equal(andaCaixas(l, 0), l);
  assert.equal(andaCaixas(l, -50), l);
  const s = [parado];
  assert.equal(andaCaixas(s, 200), s);
});
