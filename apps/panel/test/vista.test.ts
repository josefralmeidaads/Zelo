// Quais câmeras o painel pede ao vivo (src/lib/vista.ts), inclusive a vista "Escolher" de 18/10.
// Errar para mais = vídeo à toa (rede, CPU aqui e na máquina do Zelo); errar para menos = câmera
// marcada sem imagem.
// Rodar: pnpm --filter panel test
import assert from "node:assert/strict";
import { test } from "node:test";

// localStorage de mentira (o Node não tem), antes de carregar o módulo.
const guardado = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => guardado.get(k) ?? null,
  setItem: (k: string, v: string) => void guardado.set(k, v),
  removeItem: (k: string) => void guardado.delete(k),
};

const { alterna, canaisAoVivo, escolhidasSalvas, guardaEscolhidas, limpaEscolhidas } = await import(
  "../src/lib/vista.ts"
);

const CANAIS = [1, 2, 3, 4, 5, 6, 7, 8];
const vivo = (o: Partial<Parameters<typeof canaisAoVivo>[0]>) =>
  canaisAoVivo({ vendo: true, vista: "todas", camSel: 1, canais: CANAIS, escolhidas: [], ...o });

test("janela oculta ou outra aba: nenhuma câmera ao vivo, em qualquer vista", () => {
  for (const vista of ["inicio", "camera", "escolhidas", "todas"] as const) {
    assert.deepEqual(vivo({ vendo: false, vista, escolhidas: [1, 2] }), []);
  }
});

test("vista Fotos não pede vídeo nenhum", () => {
  assert.deepEqual(vivo({ vista: "inicio", escolhidas: [1, 2] }), []);
});

test("vista Ao vivo pede todas as câmeras", () => {
  assert.deepEqual(vivo({ vista: "todas" }), CANAIS);
});

test("vista de uma câmera pede só ela", () => {
  assert.deepEqual(vivo({ vista: "camera", camSel: 5 }), [5]);
});

test("câmera escolhida que não existe mais fica de fora", () => {
  assert.deepEqual(vivo({ vista: "escolhidas", escolhidas: [2, 9], canais: [1, 2, 3] }), [2]);
  assert.deepEqual(vivo({ vista: "camera", camSel: 9, canais: [1, 2, 3] }), []);
});

test("vista Escolher pede só as marcadas, em ordem", () => {
  assert.deepEqual(vivo({ vista: "escolhidas", escolhidas: [5, 1] }), [5, 1]);
  assert.deepEqual(vivo({ vista: "escolhidas", escolhidas: [] }), []);
});

test("marcar e desmarcar uma câmera", () => {
  assert.deepEqual(alterna([], 3), [3]);
  assert.deepEqual(alterna([1, 3], 2), [1, 2, 3]); // sai ordenado
  assert.deepEqual(alterna([1, 2, 3], 2), [1, 3]);
  assert.deepEqual(alterna([2, 2, 1], 4), [1, 2, 4]); // repetido some
});

test("lixo no armazenamento não vira câmera", () => {
  assert.deepEqual(limpaEscolhidas(null), []);
  assert.deepEqual(limpaEscolhidas("1,2"), []);
  assert.deepEqual(limpaEscolhidas([0, 10, -1, 1.5, "2", NaN, 3]), [3]);
});

test("a escolha volta igual na próxima abertura", () => {
  guardado.clear();
  assert.deepEqual(escolhidasSalvas(), []);
  assert.deepEqual(guardaEscolhidas([6, 1, 1]), [1, 6]);
  assert.deepEqual(escolhidasSalvas(), [1, 6]);
  guardado.set("zelo.escolhidas", "{não é json");
  assert.deepEqual(escolhidasSalvas(), []);
});

test("sem armazenamento (aba privada) nada quebra: vale só nesta aba", () => {
  const antes = globalThis.localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => {
      throw new Error("negado");
    },
    setItem: () => {
      throw new Error("negado");
    },
  };
  try {
    assert.deepEqual(escolhidasSalvas(), []);
    assert.deepEqual(guardaEscolhidas([2, 1]), [1, 2]);
  } finally {
    (globalThis as { localStorage?: unknown }).localStorage = antes;
  }
});
