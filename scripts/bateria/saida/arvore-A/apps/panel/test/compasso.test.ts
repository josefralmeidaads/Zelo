// Compasso do ao vivo (src/lib/compasso.ts): quadros que chegam aos pares saem no compasso da
// câmera, o atraso acrescentado fica pequeno e a rede ruim não vira vídeo atrasado.
// Rodar: pnpm --filter panel test
import assert from "node:assert/strict";
import { test } from "node:test";
import { Compasso } from "../src/lib/compasso.ts";

const pct = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] as number;
const intervalos = (v: number[]) => v.slice(1).map((t, i) => t - (v[i] as number));

// Chegadas medidas no canal 1 do DVR em 15/10 (intervalos em ms; pts a cada 66,7 ms).
const CHEGADA_DVR = [0, 81, 0, 111, 89, 0, 127, 0, 94, 74, 117, 1, 165, 0, 48, 109, 119, 0, 63, 138, 0, 57, 147, 0, 57, 104, 0, 127, 0, 69, 176, 0, 124, 0, 123, 0, 67, 104, 0, 110];

function simula(brutas: number[], periodo: number, canal: number, normaliza = true) {
  // a câmera não fica para trás: na média chega um quadro por período (15,1/s medido)
  const soma = brutas.reduce((a, b) => a + b, 0);
  const chegadas = normaliza ? brutas.map((d) => (d * periodo * brutas.length) / soma) : brutas;
  const c = new Compasso(canal);
  let t = 1000;
  const pintas: number[] = [];
  const atrasos: number[] = [];
  for (let r = 0; r < 4; r++) {
    chegadas.forEach((d, i) => {
      t += d;
      const pts = (r * chegadas.length + i) * periodo;
      const em = c.quando(pts, t);
      pintas.push(Math.max(em, t));
      atrasos.push(Math.max(em, t) - t);
    });
  }
  return { pintas: pintas.slice(chegadas.length), atrasos: atrasos.slice(chegadas.length) };
}

test("quadros que chegam aos pares saem no compasso da câmera", () => {
  const chegada = intervalos(CHEGADA_DVR.reduce<number[]>((a, d) => [...a, (a.at(-1) ?? 0) + d], []));
  const { pintas, atrasos } = simula(CHEGADA_DVR, 66.7, 1);
  const iv = intervalos(pintas);
  // na chegada: p95 ~150 ms e metade dos quadros colados (0–1 ms)
  assert.ok(pct(chegada, 0.95) > 140);
  // pintados: quase todos a ~67 ms; nenhum colado no anterior
  assert.ok(pct(iv, 0.05) > 55, `p5 ${pct(iv, 0.05)}`);
  assert.ok(pct(iv, 0.95) < 80, `p95 ${pct(iv, 0.95)}`);
  // custo: o atraso acrescentado fica no tamanho do vaivém (mediana < 150 ms)
  assert.ok(pct(atrasos, 0.5) < 150, `atraso mediano ${pct(atrasos, 0.5)}`);
});

test("rede ruim não vira vídeo atrasado: no máximo 250 ms além do quadro mais rápido", () => {
  // um quadro em cada 10 chega 900 ms atrasado
  const chegadas = Array.from({ length: 60 }, (_, i) => (i % 10 === 5 ? 900 : i % 10 === 6 ? 0 : 66.7));
  const { atrasos } = simula(chegadas, 66.7, 2, false);
  assert.ok(Math.max(...atrasos) <= 252, `maior atraso ${Math.max(...atrasos)}`);
});

test("depois de um bolo (atraso alto que some de repente) nenhum quadro espera mais que 250 ms", () => {
  const c = new Compasso(6);
  let pior = 0;
  // 3 s chegando com 600 ms de atraso e oscilando, depois a rede volta ao normal de uma vez
  for (let i = 0; i < 90; i++) {
    const pts = i * 66.7;
    const chegada = 1000 + pts + (i < 45 ? 600 + (i % 3) * 120 : 0);
    pior = Math.max(pior, c.quando(pts, chegada) - chegada);
  }
  assert.ok(pior <= 250.01, `segurou ${pior} ms`);
});

test("relógio da câmera fora do passo daqui (Xiongmai: marca 83 ms, entrega a cada 80) não vira espera", () => {
  const c = new Compasso(7);
  const esperas: number[] = [];
  let t = 1000;
  for (let i = 0; i < 600; i++) {
    t += 80; // 12,5 quadros/s de verdade
    const chegada = t + (i % 2 ? 0 : 40); // e aos pares
    esperas.push(Math.max(0, c.quando(i * 83.3, chegada) - chegada));
  }
  const fim = esperas.slice(300);
  assert.ok(pct(fim, 0.5) < 60, `espera mediana ${pct(fim, 0.5)}`);
  assert.ok(pct(fim, 0.95) < 90, `espera p95 ${pct(fim, 0.95)}`);
});

test("rede limpa: o compasso quase não acrescenta atraso", () => {
  const { atrasos } = simula(Array.from({ length: 60 }, () => 66.7), 66.7, 3);
  assert.ok(Math.max(...atrasos) <= 3, `maior atraso ${Math.max(...atrasos)}`);
});

test("relógio da câmera que pula (stream reaberto) recomeça a conta", () => {
  const c = new Compasso(4);
  for (let i = 0; i < 30; i++) c.quando(i * 66.7, 1000 + i * 66.7 + (i % 2 ? 120 : 0));
  // pts recomeça do zero 5 s depois: não pode esperar pela conta antiga
  const agora = 1000 + 30 * 66.7 + 5000;
  const em = c.quando(0, agora);
  assert.ok(em - agora < 130, `esperaria ${em - agora} ms`);
});

test("quadro sem relógio (ponte) é pintado na chegada", () => {
  const c = new Compasso(5);
  assert.equal(c.quando(undefined, 1234), 1234);
});
