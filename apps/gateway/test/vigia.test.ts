// Vigia do alarme e leitura calada, contra uma central de mentira (nada toca a de verdade).
// Rodar: node --experimental-transform-types --test test/vigia.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { Alarme, type Espiada, type EstadoDoAlarme } from "../src/alarme.ts";
import { Vigia } from "../src/vigia.ts";
import { CentralFalsa } from "./central-falsa.ts";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function monta() {
  const central = new CentralFalsa();
  const porta = await central.escuta();
  const avisos: EstadoDoAlarme[] = [];
  const logs: string[] = [];
  const alarme = new Alarme("00:11:22:33:44:55", "1234", (e) => avisos.push(e), (m) => logs.push(m), {
    host: "127.0.0.1",
    porta,
  });
  return { central, alarme, avisos, logs };
}

test("espiar: lê calado e só avisa quando o estado muda", async () => {
  const { central, alarme, avisos } = await monta();
  await alarme.atualizar(); // primeira leitura, a do painel: põe "lendo" e confirma
  assert.deepEqual(
    avisos.map((a) => [a.aguardando, a.situacao]),
    [
      ["ler", null],
      [null, "desarmado"],
    ],
  );
  avisos.length = 0;
  assert.equal(await alarme.espiar(), "ok");
  assert.equal(await alarme.espiar(), "ok");
  assert.equal(avisos.length, 0, "sem mudança, nenhum painel é incomodado");
  assert.ok(alarme.estado.lidaEm && Date.now() - alarme.estado.lidaEm < 1000, "a hora da leitura anda");

  central.armada = true; // armaram no teclado do local
  assert.equal(await alarme.espiar(), "mudou");
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0]?.situacao, "armado");
  assert.equal(avisos[0]?.aguardando, null, "nunca mostra 'lendo' na vigia");
  assert.equal(await alarme.espiar(), "ok");
  assert.equal(avisos.length, 1);
  assert.equal(central.comandos.length, 0, "a vigia só lê: nenhum comando foi à central");
  await central.fecha();
});

test("espiar: central ocupada não é falha; sem resposta só avisa na 3ª seguida e some ao voltar", async () => {
  const { central, alarme, avisos } = await monta();
  await alarme.atualizar();
  avisos.length = 0;
  central.ocupada = true; // o dono abriu o app da Intelbras
  assert.equal(await alarme.espiar(), "ocupada");
  assert.equal(await alarme.espiar(), "ocupada");
  assert.equal(avisos.length, 0);
  assert.equal(alarme.estado.falha, null);
  central.ocupada = false;
  await central.fecha(); // Cloud fora do ar
  assert.equal(await alarme.espiar(), "falha");
  assert.equal(await alarme.espiar(), "falha");
  assert.equal(avisos.length, 0, "falha isolada não pisca aviso");
  assert.equal(await alarme.espiar(), "falha");
  assert.equal(avisos.length, 1);
  assert.match(avisos[0]?.falha ?? "", /não respondeu/);
  assert.equal(avisos[0]?.situacao, "desarmado", "o último estado conhecido fica");
  assert.equal(await alarme.espiar(), "falha");
  assert.equal(avisos.length, 1, "a mesma falha não é repetida");
});

test("armar e desarmar pelo painel contra a central de mentira", async () => {
  const { central, alarme } = await monta();
  await alarme.executar("armar");
  assert.equal(alarme.estado.situacao, "armado");
  assert.deepEqual(central.comandos, ["desarmar", "armar"], "desarmada: desarma e arma");
  await alarme.executar("desarmar");
  assert.equal(alarme.estado.situacao, "desarmado");
  assert.equal(alarme.estado.falha, null);
  await central.fecha();
});

test("vigia: parada não tem timer; ligada lê no intervalo, uma de cada vez", async () => {
  let lidaEm: number | null = null;
  let lendo = 0;
  let juntas = 0;
  const horas: number[] = [];
  const v = new Vigia(
    async () => {
      juntas = Math.max(juntas, ++lendo);
      horas.push(Date.now());
      await esperar(15);
      lendo--;
      lidaEm = Date.now();
      return "ok";
    },
    () => lidaEm,
    () => {},
  );
  await esperar(60);
  assert.equal(horas.length, 0, "sem define, não lê");
  v.define(40);
  v.define(40); // repetir não reinicia
  await esperar(230);
  v.parar();
  const n = horas.length;
  assert.ok(n >= 3 && n <= 6, `leituras no ritmo (foram ${n})`);
  assert.equal(juntas, 1, "nunca duas leituras ao mesmo tempo");
  await esperar(120);
  assert.equal(horas.length, n, "parada: nenhuma leitura a mais");
});

test("vigia: quem acabou de ler espera o intervalo; falha dobra a espera; ocupada não entra em laço", async () => {
  let lidaEm: number | null = Date.now();
  let n = 0;
  let resposta: Espiada = "ok";
  const v = new Vigia(
    async () => {
      n++;
      if (resposta === "ok") lidaEm = Date.now();
      return resposta;
    },
    () => lidaEm,
    () => {},
  );
  v.define(80);
  await esperar(40);
  assert.equal(n, 0, "leitura recente (do painel) vale: não lê de novo já");
  await esperar(70);
  assert.equal(n, 1);
  v.parar();

  resposta = "falha"; // Cloud fora: 0, +160, +320 ms…
  n = 0;
  lidaEm = null;
  v.define(80);
  await esperar(400);
  v.parar();
  assert.ok(n >= 2 && n <= 3, `falhando, espera cada vez mais (foram ${n} em 400 ms; sem recuo seriam 5)`);

  resposta = "ocupada";
  n = 0;
  v.define(50);
  await esperar(230);
  v.parar();
  assert.ok(n >= 2 && n <= 5, `ocupada segue no intervalo, sem laço (foram ${n})`);
});
