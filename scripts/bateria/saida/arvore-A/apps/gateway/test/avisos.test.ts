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
  assert.equal(resumo({ CAMINHAO: 1, CARRO: 2 }, "veiculos"), "1 caminhão, 2 carros");
  assert.equal(resumo({ CACHORRO: 2 }, "animais"), "2 cachorros");
  assert.equal(resumo(undefined, "animais"), "1 cachorro");
});

test("id da visita: câmera, grupo e instante", () => {
  assert.ok(ID_VISITA.test("1-p-1791660305958"));
  assert.ok(ID_VISITA.test("12-v-1791660305958"));
  assert.ok(ID_VISITA.test("5-a-1791660305958")); // cachorro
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

test("zona: alerta sempre (mesmo desarmado), push com tipo e alerta aos painéis", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "zelo-ev-"));
  const enviados: Record<string, unknown>[] = [];
  const push = { aparelhos: 1, envia: async (p: Record<string, unknown>) => void enviados.push(p) };
  const av = new Avisos(push as never, dir, (ch) => `Canal ${ch}`, async () => false, () => false, () => {});
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64");
  const alerta = await av.zona({
    type: "zona", channel: 4, zona: "invasao", visita: "4-i-1791660000000", ts: 1791660000000, jpeg,
  });
  assert.equal(alerta?.type, "alerta");
  assert.equal(alerta?.foto, "/eventos/4-i-1791660000000.jpg");
  assert.ok(existsSync(join(dir, "4-i-1791660000000.jpg")));
  assert.match(String(enviados[0].titulo), /INVASÃO — Canal 4/);
  assert.equal(enviados[0].alerta, "invasao");
  const c = await av.zona({ type: "zona", channel: 1, zona: "campainha", visita: "1-c-1791660000001", ts: 1791660000001 });
  assert.match(String(enviados[1].titulo), /Campainha — Canal 1/);
  assert.equal(c?.foto, null);
  assert.equal(c?.teste, undefined);
});

test("zonas desligadas nos avisos da câmera: painel alerta, celular não; o teste avisa", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const enviados: Record<string, unknown>[] = [];
  const push = { aparelhos: 1, envia: async (p: Record<string, unknown>) => void enviados.push(p) };
  const av = new Avisos(
    push as never, mkdtempSync(join(tmpdir(), "zelo-ev-")), (ch) => `Canal ${ch}`,
    async () => false, () => false, () => {}, (ch) => ch !== 3, // câmera 3: zonas não avisam
  );
  const zona = (ch: number, n: number, teste?: boolean) =>
    av.zona({ type: "zona", channel: ch, zona: "invasao", visita: `${ch}-i-179166000000${n}`, ts: 1791660000000 + n, teste });
  assert.equal((await zona(3, 1))?.type, "alerta"); // o painel aberto continua tocando
  assert.equal(enviados.length, 0);
  await zona(4, 2);
  assert.equal(enviados.length, 1);
  await zona(3, 3, true);
  assert.match(String(enviados[1].titulo), /TESTE DE INVASÃO — Canal 3/);
});

test("perfil: saída silenciosa, com som ou nenhuma", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const enviados: Record<string, unknown>[] = [];
  const push = { aparelhos: 1, envia: async (p: Record<string, unknown>) => void enviados.push(p) };
  let saida: "silenciosa" | "som" | "nenhuma" = "silenciosa";
  const av = new Avisos(
    push as never, mkdtempSync(join(tmpdir(), "zelo-ev-")), (ch) => `Canal ${ch}`,
    async () => true, () => false, () => {}, () => true, () => saida,
  );
  const visita = (n: number, fase: "entrou" | "saiu") => ({
    type: "visita" as const, channel: 1, grupo: "pessoas" as const, fase,
    visita: `1-p-179166000000${n}`, ts: 1791660000000 + n, contagem: { PESSOA: 1 }, duracaoS: 42,
  });
  for (const [n, modo] of [[1, "silenciosa"], [2, "som"], [3, "nenhuma"]] as const) {
    saida = modo;
    await av.recebe(visita(n, "entrou"));
    await av.recebe(visita(n, "saiu"));
  }
  const saidas = enviados.filter((p) => String(p.corpo).includes("ficou"));
  assert.equal(enviados.length, 5); // 3 entradas + 2 saídas (a "nenhuma" não manda)
  assert.deepEqual(saidas.map((p) => p.silencioso), [true, false]);
  assert.match(String(saidas[0].corpo), /ficou 42 s/);
  assert.deepEqual(saidas.map((p) => p.titulo), ["Pessoa em Canal 1", "Pessoa saiu de Canal 1"]);
});

test("foto de perto: troca o arquivo da foto do aviso, sem push a mais", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync, readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "zelo-ev-"));
  const enviados: Record<string, unknown>[] = [];
  const push = { aparelhos: 1, envia: async (p: Record<string, unknown>) => void enviados.push(p) };
  let armado = true;
  const av = new Avisos(push as never, dir, (ch) => `Canal ${ch}`, async () => armado, () => false, () => {});
  const foto = (b: number) => Buffer.from([0xff, 0xd8, b, 0xff, 0xd9]).toString("base64");
  const visita = (n: number, fase: "entrou" | "perto" | "saiu", b: number) => ({
    type: "visita" as const, channel: 1, grupo: "pessoas" as const, fase,
    visita: `1-p-179166000000${n}`, ts: 1791660000000 + n, contagem: { PESSOA: 1 }, jpeg: foto(b), duracaoS: 9,
  });
  const arquivo = (n: number) => join(dir, `1-p-179166000000${n}.jpg`);
  await av.recebe(visita(1, "entrou", 1));
  await av.recebe(visita(1, "perto", 2));
  assert.equal(enviados.length, 1); // só o aviso da entrada
  assert.equal(readFileSync(arquivo(1))[2], 2); // a foto guardada já é a de perto
  await av.recebe(visita(1, "saiu", 3));
  assert.equal(enviados.length, 2); // a saída troca a notificação como sempre
  assert.match(String(enviados[1].corpo), /ficou 9 s/);
  // visita que não avisou (alarme desarmado): a foto de perto não guarda nada
  armado = false;
  await av.recebe(visita(2, "entrou", 1));
  await av.recebe(visita(2, "perto", 2));
  assert.equal(enviados.length, 2);
  assert.ok(!existsSync(arquivo(2)));
});

test("alarme: avisa só na mudança entre armado e desarmado", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const enviados: Record<string, unknown>[] = [];
  const push = { aparelhos: 1, envia: async (p: Record<string, unknown>) => void enviados.push(p) };
  const av = new Avisos(push as never, mkdtempSync(join(tmpdir(), "zelo-ev-")), (ch) => `Canal ${ch}`, async () => true, () => false, () => {});
  const lido = (situacao: "armado" | "desarmado" | null, aguardando: string | null = null, anulados: number[] = [], avisar = true) =>
    av.alarmeLido({ situacao, aguardando, setoresAnulados: anulados }, avisar);
  lido(null); // central ainda não lida
  lido("desarmado"); // primeira leitura: só guarda
  lido("desarmado"); // igual: nada
  assert.equal(enviados.length, 0);
  lido("desarmado", "armar"); // comando em andamento: ignora
  lido("armado", null, [3]);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].titulo, "Alarme ARMADO");
  assert.match(String(enviados[0].corpo), /setor 3 anulado/);
  assert.equal(enviados[0].tag, "alarme");
  lido("desarmado");
  assert.equal(enviados[1].titulo, "Alarme DESARMADO");
  lido("armado", null, [], false); // opção desligada: não avisa, mas guarda o estado
  lido("armado");
  assert.equal(enviados.length, 2);
});

test("zona de teste: mesmo push (som e vibração do tipo), texto e alerta marcados como teste", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const enviados: Record<string, unknown>[] = [];
  const push = { aparelhos: 1, envia: async (p: Record<string, unknown>) => void enviados.push(p) };
  const av = new Avisos(push as never, mkdtempSync(join(tmpdir(), "zelo-ev-")), (ch) => `Canal ${ch}`, async () => false, () => false, () => {});
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64");
  const i = await av.zona({ type: "zona", channel: 3, zona: "invasao", visita: "3-i-1791660000002", ts: 1791660000002, jpeg, teste: true });
  assert.match(String(enviados[0].titulo), /TESTE DE INVASÃO — Canal 3/);
  assert.equal(enviados[0].alerta, "invasao");
  assert.equal(enviados[0].imagem, "/eventos/3-i-1791660000002.jpg");
  assert.equal(i?.teste, true);
  const c = await av.zona({ type: "zona", channel: 3, zona: "campainha", visita: "3-c-1791660000003", ts: 1791660000003, teste: true });
  assert.match(String(enviados[1].titulo), /Teste da campainha — Canal 3/);
  assert.equal(enviados[1].alerta, "campainha");
  assert.equal(c?.teste, true);
});

test("licença suspendendo avisos de objeto: pessoa não avisa, zona e alarme continuam", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const enviados: string[] = [];
  const log: string[] = [];
  const push = { aparelhos: 1, envia: async (p: { titulo: string }) => void enviados.push(p.titulo) };
  let consultas = 0;
  let permite = false;
  const av = new Avisos(
    push as never,
    mkdtempSync(join(tmpdir(), "zelo-ev-")),
    (ch) => `Canal ${ch}`,
    async () => (consultas++, true),
    () => false,
    (m) => log.push(m),
    () => true,
    () => "silenciosa",
    () => permite,
  );
  const visita = (n: number) => ({
    type: "visita" as const, channel: 1, grupo: "pessoas" as const, fase: "entrou" as const,
    visita: `1-p-17916600000${n}0`, ts: 1791660000000 + n * 1000, contagem: { PESSOA: 1 }, jpeg: "",
  });
  await av.recebe(visita(1));
  await av.recebe(visita(2));
  assert.deepEqual(enviados, []);
  assert.equal(consultas, 0); // nem lê a central
  assert.equal(log.filter((l) => l.includes("[licença]")).length, 1); // uma linha, não uma por visita
  await av.zona({ type: "zona", channel: 1, zona: "invasao", visita: "1-i-1791660000000", ts: 1791660000000 });
  av.alarmeLido({ situacao: "desarmado", aguardando: null, setoresAnulados: [] }, true);
  av.alarmeLido({ situacao: "armado", aguardando: null, setoresAnulados: [] }, true);
  assert.deepEqual(enviados, ["🚨 INVASÃO — Canal 1", "Alarme ARMADO"]);
  permite = true; // renovada: volta sem reiniciar
  await av.recebe(visita(3));
  assert.equal(enviados.at(-1), "Pessoa em Canal 1");
});

test("zona: cachorro (16/10) avisa com o texto dele e o painel recebe o objeto", async () => {
  const { Avisos } = await import("../src/avisos.ts");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const enviados: { titulo: string; corpo: string }[] = [];
  const push = { aparelhos: 1, envia: async (p: { titulo: string; corpo: string }) => void enviados.push(p) };
  const av = new Avisos(push as never, mkdtempSync(join(tmpdir(), "zelo-ev-")), (ch) => `Canal ${ch}`, async () => false, () => false, () => {});
  const a = await av.zona({ type: "zona", channel: 5, zona: "invasao", visita: "5-i-1791660000000", ts: 1791660000000, objeto: "cachorro" });
  assert.match(enviados[0].corpo, /^Cachorro na área de invasão/);
  assert.equal(a?.objeto, "cachorro");
  await av.zona({ type: "zona", channel: 5, zona: "campainha", visita: "5-c-1791660001000", ts: 1791660001000 });
  assert.match(enviados[1].corpo, /^Pessoa na entrada/);
});
