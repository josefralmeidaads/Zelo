// Decisão do ao vivo econômico por painel (caminho.ts).
// Rodar: node --experimental-transform-types --test test/caminho.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { Caminho } from "../src/caminho.ts";

const todas = (c: Caminho, ms: number[]) => ms.map((v) => c.amostra(v));

test("rede local: \"perto\" uma vez (o painel pode ter aberto lembrando da rede lenta) e mais nada", () => {
  const c = new Caminho();
  assert.deepEqual(todas(c, [3, 5, 2, 80, 4, 6, 120, 3]), ["perto", ...Array(7).fill(null)]); // picos soltos não contam
  assert.equal(c.dita, "perto");
});

test("caminho de fora: dica na 3ª medida, uma vez só", () => {
  const c = new Caminho();
  assert.deepEqual(todas(c, [62, 58, 71, 60, 90]), [null, null, "longe", null, null]);
});

test("entre 12 e 45 ms não se conclui nada pela distância (o 4G do usuário responde em ~22 ms)", () => {
  const c = new Caminho();
  assert.deepEqual(todas(c, [22, 23, 21, 24, 30, 22]), Array(6).fill(null));
});

test("o Tailscale começa pelo relay e passa ao caminho direto: não fica marcado como longe", () => {
  const c = new Caminho();
  assert.deepEqual(todas(c, [130, 60, 4, 3, 5]), [null, null, "perto", null, null]);
  const d = new Caminho();
  assert.deepEqual(todas(d, [130, 125, 120]), [null, null, "longe"]); // relay por mais tempo
  assert.equal(d.amostra(4), "perto"); // passou ao direto na rede local: volta ao normal
  assert.equal(d.amostra(3), null);
});

test("perda forte avisa na 1ª medida; perda comum, na 2ª seguida", () => {
  let c = new Caminho();
  assert.equal(c.perdeu(0.72), "perda");
  assert.equal(c.perdeu(0.8), null); // já avisado
  c = new Caminho();
  assert.equal(c.perdeu(0.35), null);
  assert.equal(c.perdeu(0.1), null); // melhorou: zera
  assert.equal(c.perdeu(0.35), null);
  assert.equal(c.perdeu(0.4), "perda");
});

test("perda vence a distância, e chegar em casa devolve o normal", () => {
  const c = new Caminho();
  assert.equal(c.perdeu(0.7), "perda");
  assert.deepEqual(todas(c, [60, 70, 65]), [null, null, null]); // já está no econômico
  assert.deepEqual(todas(c, [22, 21]), [null, null]); // 4G: não é perto
  assert.equal(c.amostra(6), "perto");
  assert.equal(c.perdeu(0.7), "perda"); // em casa e mesmo assim perdendo (Wi-Fi ruim): de novo
  assert.deepEqual(todas(c, [5, 4, 6]), [null, null, null]); // e aí fica: perto não desfaz a perda medida perto
});

test("medida com vídeo no caminho não diz longe (a fila do próprio vídeo), mas diz perto", () => {
  const c = new Caminho();
  // caminho de 22 ms carregado pelo vídeo normal: pings e confirmações esperam na fila
  assert.deepEqual([90, 140, 200, 180].map((v) => c.amostra(v, false)), [null, null, null, null]);
  assert.equal(c.dita, undefined);
  assert.deepEqual(todas(c, [60, 70]), [null, null]); // duas limpas de fora: ainda não
  assert.equal(c.amostra(300, false), null); // suja no meio não entra na conta
  assert.equal(c.amostra(65), "longe"); // a 3ª limpa
  assert.equal(c.amostra(5, false), "perto"); // chegou em casa: a confirmação de quadro basta
});

test("Wi-Fi de casa carregado não fica indo e voltando entre os modos", () => {
  const c = new Caminho();
  assert.equal(c.amostra(4), "perto");
  // vídeo normal enchendo a fila: medidas sujas altas; pings limpos (painel parado) baixos
  const ditas = [80, 120, 6, 95, 150, 5, 110].map((v, i) => c.amostra(v, i % 3 === 2));
  assert.deepEqual(ditas, Array(7).fill(null));
  assert.equal(c.perdeu(0.6), "perda"); // perdendo de verdade: econômico
  assert.deepEqual([4, 5, 3].map((v) => c.amostra(v, false)), [null, null, null]); // e fica
});

test("desligado pelo ambiente (0)", () => {
  const c = new Caminho(0, 12, 0);
  assert.deepEqual(todas(c, [80, 90, 85]), [null, null, null]);
  assert.equal(c.perdeu(0.9), null);
});
