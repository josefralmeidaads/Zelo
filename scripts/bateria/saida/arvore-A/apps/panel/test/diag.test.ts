// Diagnóstico do ao vivo (lib/diag.ts): câmera aberta que não pinta avisa o gateway, uma vez a cada
// 30 s, já na 1ª abertura (o relógio da página começa em zero) e só com câmera aberta há timer.
// Rodar: pnpm --filter panel test
import assert from "node:assert/strict";
import { mock, test } from "node:test";

test("câmera aberta sem pintar avisa uma vez; pintando, não; sem câmera, sem timer", async () => {
  mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
  const original = globalThis.performance;
  Object.defineProperty(globalThis, "performance", { value: { now: () => Date.now() }, configurable: true });
  (globalThis as { document?: unknown }).document = { hidden: false };
  const diag = await import("../src/lib/diag.ts");
  const enviados: { channel: number; chegouHaMs: number | null; pintouAlguma: boolean }[] = [];
  diag.defineEnvio((m) => enviados.push(m as never));
  diag.abre(1);
  diag.abre(2);
  for (let t = 0; t < 4000; t += 100) {
    mock.timers.tick(100);
    diag.chegou(2);
    diag.pintou(2); // a 2 pinta sempre
  }
  assert.deepEqual(enviados.map((e) => e.channel), [1], "só a 1, logo depois do prazo de abrir");
  assert.equal(enviados[0].chegouHaMs, null);
  assert.equal(enviados[0].pintouAlguma, false);
  for (let t = 0; t < 20_000; t += 100) {
    mock.timers.tick(100);
    diag.pintou(2);
  }
  assert.equal(enviados.length, 1, "não repete antes de 30 s");
  diag.fecha(1);
  diag.fecha(2);
  const antes = enviados.length;
  mock.timers.tick(60_000);
  assert.equal(enviados.length, antes, "sem câmera aberta não há conferência");
  mock.timers.reset();
  Object.defineProperty(globalThis, "performance", { value: original, configurable: true });
});
