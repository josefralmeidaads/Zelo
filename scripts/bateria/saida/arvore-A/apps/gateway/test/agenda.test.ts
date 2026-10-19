// Teste da agenda do alarme sem central nem relógio reais.
// Rodar: node --experimental-transform-types --test test/agenda.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { Agenda, emSaoPaulo, proxima, validaItens } from "../src/agenda.ts";

const SP = (iso: string) => Date.parse(`${iso}-03:00`); // Brasília, sem horário de verão

test("próxima ocorrência no fuso de Brasília", () => {
  const item = { id: "a", dias: [1, 2, 3, 4, 5], hora: "18:00", acao: "armar" as const, ativo: true };
  // sábado 10/10/2026 14:01 -> segunda 12/10 18:00
  assert.equal(proxima(item, SP("2026-10-10T14:01:00")), SP("2026-10-12T18:00:00"));
  // segunda 17:59 -> mesma segunda 18:00; às 18:00 em ponto -> terça
  assert.equal(proxima(item, SP("2026-10-12T17:59:00")), SP("2026-10-12T18:00:00"));
  assert.equal(proxima(item, SP("2026-10-12T18:00:00")), SP("2026-10-13T18:00:00"));
  // sexta 23:59 -> segunda
  assert.equal(proxima(item, SP("2026-10-16T23:59:00")), SP("2026-10-19T18:00:00"));
  assert.equal(proxima({ ...item, ativo: false }, SP("2026-10-12T08:00:00")), null);
  const s = emSaoPaulo(SP("2026-10-10T14:01:00"));
  assert.deepEqual([s.hora, s.minuto, s.semana], [14, 1, 6]);
});

test("valida a lista vinda do painel", () => {
  const ok = validaItens([
    { id: "x", dias: [5, 1, 1, 9], hora: "07:30", acao: "desarmar", ativo: true },
    { dias: [], hora: "07:30", acao: "armar" },
    { dias: [1], hora: "25:00", acao: "armar" },
    { dias: [1], hora: "08:00", acao: "explodir" },
    "lixo",
  ]);
  assert.equal(ok.length, 1);
  assert.deepEqual(ok[0].dias, [1, 5]);
});

test("dispara na hora, reagenda e não executa atrasado", async () => {
  let agora = SP("2026-10-12T17:59:59.900");
  const feitos: string[] = [];
  const msgs: unknown[] = [];
  const ag = new Agenda(
    async (acao) => {
      feitos.push(acao);
      return { ok: true, falha: null };
    },
    (m) => msgs.push(m),
    () => {},
    () => agora,
  );
  ag.definir([{ id: "a", dias: [1], hora: "18:00", acao: "armar", ativo: true }]);
  assert.equal(ag.msg().proxima?.em, SP("2026-10-12T18:00:00"));
  agora = SP("2026-10-12T18:00:00.050");
  await new Promise((r) => setTimeout(r, 300)); // o timer real de 100 ms dispara
  assert.deepEqual(feitos, ["armar"]);
  assert.equal(ag.msg().ultima?.ok, true);
  assert.equal(ag.msg().proxima?.em, SP("2026-10-19T18:00:00"));
  ag.parar();

  // Máquina dormiu: timer chega 30 min atrasado -> não executa, registra "perdida".
  agora = SP("2026-10-12T17:59:59.900");
  const feitos2: string[] = [];
  const ag2 = new Agenda(async (a) => (feitos2.push(a), { ok: true, falha: null }), () => {}, () => {}, () => agora);
  ag2.definir([{ id: "b", dias: [1], hora: "18:00", acao: "armar", ativo: true }]);
  agora = SP("2026-10-12T18:30:00");
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(feitos2, []);
  assert.match(ag2.msg().ultima?.falha ?? "", /perdida/);
  ag2.parar();
});
