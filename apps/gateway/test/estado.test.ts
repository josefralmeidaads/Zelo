// Guardar e achar o estado sem perder zonas, agendamentos e avisos (19/10).
// Rodar: node --experimental-transform-types --test test/estado.test.ts
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { achaEstado, gravaAtomico, guardaQuebrado, ondeProcurar } from "../src/estado.ts";

const json = (t: string) => {
  try {
    return JSON.parse(t) as { zonas?: unknown };
  } catch {
    return null; // cortado pela metade: NÃO serve
  }
};

function pasta(): string {
  return mkdtempSync(join(tmpdir(), "zelo-estado-"));
}

test("gravar nunca deixa o arquivo pela metade", () => {
  const d = pasta();
  const arq = join(d, ".zelo-estado.json");
  gravaAtomico(arq, '{"zonas":{"3":1}}');
  assert.deepEqual(json(readFileSync(arq, "utf8")), { zonas: { 3: 1 } });
  // o temporário não fica para trás
  assert.equal(existsSync(`${arq}.novo`), false, "o arquivo de passagem some no fim");
  rmSync(d, { recursive: true, force: true });
});

test("a gravação anterior fica guardada e salva o dia", () => {
  const d = pasta();
  const arq = join(d, ".zelo-estado.json");
  gravaAtomico(arq, '{"zonas":{"3":1,"4":1,"5":1,"6":1,"8":1}}'); // as 5 zonas do dono
  gravaAtomico(arq, '{"zonas":{}}'); // e alguma coisa grava vazio por cima

  const achado = achaEstado(ondeProcurar(arq, join(d, "nao-existe")), json);
  assert.deepEqual(achado?.valor, { zonas: {} }, "o arquivo de sempre vale enquanto dá para ler");
  assert.deepEqual(json(readFileSync(`${arq}.anterior`, "utf8")), {
    zonas: { 3: 1, 4: 1, 5: 1, 6: 1, 8: 1 },
  });
  rmSync(d, { recursive: true, force: true });
});

test("arquivo cortado não vira 'começa do zero': cai na cópia anterior", () => {
  const d = pasta();
  const arq = join(d, ".zelo-estado.json");
  gravaAtomico(arq, '{"zonas":{"3":1,"4":1}}');
  gravaAtomico(arq, '{"zonas":{"3":1,"4":1,"5":1}}');
  writeFileSync(arq, '{"zonas":{"3":1,"4"'); // morreu no meio da gravação

  const achado = achaEstado(ondeProcurar(arq, join(d, "nao-existe")), json);
  assert.equal(achado?.foiReserva, true);
  assert.deepEqual(achado?.valor, { zonas: { 3: 1, 4: 1 } }, "veio da cópia anterior");
  rmSync(d, { recursive: true, force: true });
});

test("sem a cópia anterior, cai no backup diário mais novo", () => {
  const d = pasta();
  const arq = join(d, ".zelo-estado.json");
  const backups = join(d, ".zelo-backup");
  for (const [dia, zonas] of [
    ["2026-10-17", '{"zonas":{"3":1}}'],
    ["2026-10-18", '{"zonas":{"3":1,"4":1,"5":1,"6":1,"8":1}}'],
  ] as const) {
    mkdirSync(join(backups, dia), { recursive: true });
    writeFileSync(join(backups, dia, ".zelo-estado.json"), zonas);
  }
  writeFileSync(arq, "{{{ lixo");

  const achado = achaEstado(ondeProcurar(arq, backups), json);
  assert.equal(achado?.foiReserva, true);
  assert.deepEqual(achado?.valor, { zonas: { 3: 1, 4: 1, 5: 1, 6: 1, 8: 1 } }, "o backup mais NOVO");
  rmSync(d, { recursive: true, force: true });
});

test("o arquivo que não deu para ler é guardado, não sobrescrito", () => {
  const d = pasta();
  const arq = join(d, ".zelo-estado.json");
  writeFileSync(arq, "{{{ lixo");
  const guardado = guardaQuebrado(arq, new Date("2026-10-19T12:41:07.000Z"));
  assert.ok(guardado?.includes("quebrado-2026-10-19"), `guardou em ${guardado}`);
  assert.equal(readFileSync(guardado!, "utf8"), "{{{ lixo", "a prova fica intacta");
  rmSync(d, { recursive: true, force: true });
});

test("nada legível em lugar nenhum: diz que não achou, em vez de inventar", () => {
  const d = pasta();
  const arq = join(d, ".zelo-estado.json");
  assert.equal(achaEstado(ondeProcurar(arq, join(d, "nao-existe")), json), null);
  rmSync(d, { recursive: true, force: true });
});

test("arquivo vazio de verdade (o dono apagou as zonas) continua valendo", () => {
  const d = pasta();
  const arq = join(d, ".zelo-estado.json");
  gravaAtomico(arq, '{"zonas":{"3":1}}');
  gravaAtomico(arq, '{"zonas":{}}');
  const achado = achaEstado(ondeProcurar(arq, join(d, "x")), json);
  assert.equal(achado?.foiReserva, false, "vazio não é defeito: não cai na reserva");
  rmSync(d, { recursive: true, force: true });
});

test("os candidatos vêm na ordem certa: arquivo, cópia, backups do mais novo ao mais velho", () => {
  const d = pasta();
  const arq = join(d, ".zelo-estado.json");
  const backups = join(d, ".zelo-backup");
  for (const dia of ["2026-10-14", "2026-10-19", "2026-10-16"]) mkdirSync(join(backups, dia), { recursive: true });
  const ordem = ondeProcurar(arq, backups).map((p) => p.replace(d, "").replace(/\\/g, "/"));
  assert.deepEqual(ordem, [
    "/.zelo-estado.json",
    "/.zelo-estado.json.anterior",
    "/.zelo-backup/2026-10-19/.zelo-estado.json",
    "/.zelo-backup/2026-10-16/.zelo-estado.json",
    "/.zelo-backup/2026-10-14/.zelo-estado.json",
  ]);
  assert.ok(readdirSync(backups).length === 3);
  rmSync(d, { recursive: true, force: true });
});
