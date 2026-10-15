// Licença (licenca.ts): formato assinado, máquina de estados, cache, relógio e consulta, com relógio
// e servidor de mentira. Nenhuma chave aqui vale para a produção (são geradas a cada execução).
// Rodar: node --experimental-transform-types --test test/licenca.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { LicencaMsg } from "@zelo/protocol";
import {
  type Busca,
  type DadosLicenca,
  Licenca,
  POLITICA_PADRAO,
  assina,
  avalia,
  buscaHttp,
  chavePublica,
  confere,
  mensagem,
} from "../src/licenca.ts";

const DIA = 86_400_000;
const T0 = Date.UTC(2026, 9, 15, 15, 0); // 12:00 em Brasília
const par = () => generateKeyPairSync("ed25519");
const { privateKey, publicKey } = par();
const PUB = chavePublica(publicKey.export({ format: "der", type: "spki" }).toString("base64"));

const dados = (o: Partial<DadosLicenca> = {}): DadosLicenca => ({
  formato: 1,
  id: "l_1",
  instalacao: "i_abc",
  cliente: "c_x",
  emitidaEm: new Date(T0).toISOString(),
  validaAte: new Date(T0 + 30 * DIA).toISOString(),
  plano: "mensal",
  recursos: ["video_remoto", "avisos_objeto", "zonas"],
  politica: { ...POLITICA_PADRAO },
  suspensao: ["video_remoto"],
  contato: "WhatsApp (11) 90000-0000",
  ...o,
});
const arquivo = (o: Partial<DadosLicenca> = {}, k = privateKey) => JSON.stringify(assina(dados(o), k));

// ── formato ──
test("válida: confere e devolve os dados", () => {
  const c = confere(arquivo(), PUB, "i_abc");
  assert.equal(c.ok, true);
  assert.equal(c.ok && c.lic.plano, "mensal");
});

test("assinatura de outra chave é recusada", () => {
  const outra = par();
  assert.deepEqual(confere(arquivo({}, outra.privateKey), PUB, "i_abc"), { ok: false, motivo: "assinatura inválida" });
});

test("adulterada: mudar a validade dentro do arquivo invalida a assinatura", () => {
  const a = JSON.parse(arquivo());
  const d = JSON.parse(Buffer.from(a.dados, "base64url").toString());
  d.validaAte = "2099-01-01T00:00:00.000Z";
  a.dados = Buffer.from(JSON.stringify(d)).toString("base64url");
  assert.equal(confere(JSON.stringify(a), PUB, "i_abc").ok, false);
  // e trocar um byte da assinatura também
  const b = JSON.parse(arquivo());
  // troca um caractere do meio (o último do base64 só carrega 2 bits: trocá-lo pode não mudar nada)
  const meio = b.assinatura.length >> 1;
  b.assinatura = `${b.assinatura.slice(0, meio)}${b.assinatura[meio] === "A" ? "B" : "A"}${b.assinatura.slice(meio + 1)}`;
  assert.equal(confere(JSON.stringify(b), PUB, "i_abc").ok, false);
});

test("corrompido, vazio, grande demais e formato desconhecido", () => {
  for (const t of ["", "{", "null", '{"formato":2,"dados":"x","assinatura":"y"}', "x".repeat(20_000)])
    assert.equal(confere(t, PUB, "i_abc").ok, false, t.slice(0, 20));
});

test("cliente/instalação errada e outro computador são recusados", () => {
  assert.deepEqual(confere(arquivo(), PUB, "i_outra"), { ok: false, motivo: "licença de outra instalação" });
  const fixa = arquivo({ maquina: "ZELO-CHACARA" });
  assert.equal(confere(fixa, PUB, "i_abc", "zelo-chacara").ok, true); // maiúscula não importa
  assert.equal(confere(fixa, PUB, "i_abc", "OUTRO-PC").ok, false); // duplicação da instalação
});

test("assinada mas com campos inválidos (política fora do limite) é recusada", () => {
  const c = confere(arquivo({ politica: { ...POLITICA_PADRAO, toleranciaDias: 999 } }), PUB, "i_abc");
  assert.equal(c.ok, false);
});

// ── máquina de estados ──
test("estados pela data: ativa, próxima, tolerância, suspensa", () => {
  const lic = dados();
  const fim = T0 + 30 * DIA;
  assert.equal(avalia(lic, T0, T0, false).estado, "ativa");
  assert.equal(avalia(lic, fim - 7 * DIA + 1, T0, false).estado, "proxima");
  assert.equal(avalia(lic, fim + 1, T0, false).estado, "tolerancia");
  const s = avalia(lic, fim + 7 * DIA + 1, T0, false);
  assert.equal(s.estado, "suspensa");
  assert.deepEqual(s.suspensos, ["video_remoto"]);
});

test("sem internet no fim da tolerância: mais 3 dias, depois suspende", () => {
  const lic = dados();
  const fimTol = T0 + 37 * DIA;
  assert.equal(avalia(lic, fimTol + DIA, T0, true).estado, "tolerancia");
  assert.equal(avalia(lic, fimTol + 3 * DIA + 1, T0, true).estado, "suspensa");
});

test("suspensão só do que é suspensível: a licença não consegue desligar zonas/alarme/detecção", () => {
  const lic = dados({ suspensao: ["video_remoto", "avisos_objeto", "zonas", "alarme", "deteccao", "video_local"] });
  const s = avalia(lic, T0 + 60 * DIA, T0, false);
  assert.deepEqual(s.suspensos, ["video_remoto", "avisos_objeto"]);
});

test("revogada: suspensa já, com a mesma lista limitada", () => {
  const s = avalia(dados({ revogada: true, motivo: "contrato encerrado" }), T0, T0, false);
  assert.equal(s.estado, "suspensa");
  assert.deepEqual(s.suspensos, ["video_remoto"]);
});

test("instalação nova sem licença: 7 dias de carência, depois só o vídeo de fora", () => {
  assert.equal(avalia(null, T0 + 6 * DIA, T0, false).estado, "sem_licenca");
  const s = avalia(null, T0 + 8 * DIA, T0, false);
  assert.equal(s.estado, "suspensa");
  assert.deepEqual(s.suspensos, ["video_remoto"]);
});

// ── instalação: cache, consulta, relógio ──
function monta(o: { busca: Busca; agora?: () => number; dir?: string; aoAvisar?: (t: string, c: string) => void }) {
  const msgs: LicencaMsg[] = [];
  const log: string[] = [];
  const dir = o.dir ?? mkdtempSync(join(tmpdir(), "zelo-lic-"));
  const l = new Licenca({
    url: "https://exemplo.github.io/licencas/l/Qx9Zabcdefgh.json",
    instalacao: "i_abc",
    chave: PUB,
    dir,
    log: (m) => log.push(m),
    aoMudar: (m) => msgs.push(m),
    aoAvisar: o.aoAvisar,
    agora: o.agora ?? (() => T0),
    busca: o.busca,
  });
  return { l, msgs, log, dir };
}
const serve = (texto: string, extra: Partial<Awaited<ReturnType<Busca>>> = {}): Busca => async () => ({ status: 200, texto, etag: '"1"', ...extra });
const fora: Busca = async () => {
  throw new Error("ECONNREFUSED");
};

test("1ª consulta aceita a licença, grava o cache e libera tudo", async () => {
  const { l, msgs, dir } = monta({ busca: serve(arquivo()) });
  assert.equal(l.estado, "sem_licenca");
  await l.consulta();
  l.parar();
  assert.equal(l.estado, "ativa");
  assert.equal(l.permite("video_remoto"), true);
  assert.equal(msgs.at(-1)?.estado, "ativa");
  assert.match(readFileSync(join(dir, "licenca.json"), "utf8"), /assinatura/);
  assert.match(readFileSync(join(dir, "auditoria.log"), "utf8"), /aceita/);
  // auditoria e registro sem o endereço inteiro (ele é a "senha" da licença)
  assert.doesNotMatch(readFileSync(join(dir, "auditoria.log"), "utf8"), /Qx9Zabcdefgh/);
});

test("reinício offline: a licença guardada vale, e a falha não derruba nada", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zelo-lic-"));
  const a = monta({ busca: serve(arquivo()), dir });
  await a.l.consulta();
  a.l.parar();
  const b = monta({ busca: fora, dir });
  assert.equal(b.l.estado, "ativa"); // já na partida, antes de qualquer rede
  await b.l.consulta();
  b.l.parar();
  assert.equal(b.l.estado, "ativa");
  assert.equal(b.l.msg().semConexao, true);
  assert.match(b.log.join("\n"), /consulta falhou/);
});

test("hospedagem fora do ar (HTTP 404/500) e arquivo adulterado no servidor: mantém a licença boa", async () => {
  let r: Awaited<ReturnType<Busca>> = { status: 200, texto: arquivo(), etag: '"1"' };
  const { l } = monta({ busca: async () => r });
  await l.consulta();
  for (const ruim of [{ status: 404 }, { status: 500 }, { status: 200, texto: arquivo({ id: "l_2" }, par().privateKey) }, { status: 200, texto: "<html>" }]) {
    r = ruim;
    await l.consulta();
    assert.equal(l.estado, "ativa", JSON.stringify(ruim).slice(0, 40));
  }
  l.parar();
});

test("cache local adulterado à mão é recusado na partida", () => {
  const dir = mkdtempSync(join(tmpdir(), "zelo-lic-"));
  const a = JSON.parse(arquivo({ validaAte: new Date(T0 - 60 * DIA).toISOString() }));
  writeFileSync(join(dir, "licenca.json"), JSON.stringify({ ...a, assinatura: (a.assinatura[0] === "Z" ? "Y" : "Z") + a.assinatura.slice(1) }));
  const { l, log } = monta({ busca: fora, dir });
  l.parar();
  assert.equal(l.estado, "sem_licenca");
  assert.match(log.join("\n"), /guardada recusada/);
});

test("renovação em operação: reconhecida na consulta seguinte, sem reiniciar, avisa 'renovada'", async () => {
  let agora = T0 + 40 * DIA; // vencida há 10 dias: suspensa
  let texto = arquivo();
  const { l, msgs } = monta({ busca: async () => ({ status: 200, texto }), agora: () => agora });
  await l.consulta();
  assert.equal(l.estado, "suspensa");
  assert.equal(l.permite("video_remoto"), false);
  assert.equal(l.permite("avisos_objeto"), true); // o contrato desta não suspende avisos
  texto = arquivo({ id: "l_2", emitidaEm: new Date(agora).toISOString(), validaAte: new Date(agora + 30 * DIA).toISOString() });
  agora += 60_000;
  await l.consulta();
  l.parar();
  assert.equal(l.estado, "ativa");
  assert.equal(l.permite("video_remoto"), true);
  assert.ok(msgs.at(-1)?.renovadaEm);
});

test("licença mais velha servida depois da nova (cache de CDN) é ignorada", async () => {
  let texto = arquivo({ id: "l_2", emitidaEm: new Date(T0 + DIA).toISOString(), validaAte: new Date(T0 + 60 * DIA).toISOString() });
  const { l } = monta({ busca: async () => ({ status: 200, texto }), agora: () => T0 + 2 * DIA });
  await l.consulta();
  texto = arquivo({ id: "l_1", validaAte: new Date(T0 + 5 * DIA).toISOString() });
  await l.consulta();
  l.parar();
  assert.equal(l.msg().validaAte, T0 + 60 * DIA);
});

test("relógio voltado para trás não ressuscita licença vencida", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zelo-lic-"));
  let agora = T0 + 45 * DIA; // suspensa
  const a = monta({ busca: serve(arquivo()), dir, agora: () => agora });
  await a.l.consulta();
  a.l.parar();
  assert.equal(a.l.estado, "suspensa");
  agora = T0 + DIA; // cliente atrasa o relógio do Windows e reinicia, sem internet
  const b = monta({ busca: fora, dir, agora: () => agora });
  b.l.parar();
  assert.equal(b.l.estado, "suspensa");
  assert.equal(b.l.msg().relogioAtrasado, true);
});

test("relógio que pulou para a frente é corrigido pela hora do servidor", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zelo-lic-"));
  let agora = T0 + 400 * DIA; // relógio errado (ano que vem)
  const a = monta({ busca: serve(arquivo()), dir, agora: () => agora });
  await a.l.consulta();
  a.l.parar();
  agora = T0; // relógio acertado
  const b = monta({ busca: serve(arquivo(), { status: 200, data: T0 }), dir, agora: () => agora });
  await b.l.consulta();
  b.l.parar();
  assert.equal(b.l.estado, "ativa");
  assert.equal(b.l.msg().relogioAtrasado, undefined);
});

test("revogação publicada pelo dono: suspende só o que o contrato prevê", async () => {
  let texto = arquivo();
  const { l } = monta({ busca: async () => ({ status: 200, texto }) });
  await l.consulta();
  texto = arquivo({ id: "l_r", emitidaEm: new Date(T0 + 1000).toISOString(), revogada: true, motivo: "fraude", suspensao: ["video_remoto", "avisos_objeto"] });
  await l.consulta();
  l.parar();
  assert.equal(l.estado, "suspensa");
  assert.deepEqual(l.msg().suspensos, ["video_remoto", "avisos_objeto"]);
  assert.match(l.msg().mensagem, /detecção, zonas e alarme continuam/);
});

test("aviso comercial: no máximo 1 por dia, só de 9 h às 20 h, só na tolerância/suspensão", async () => {
  let agora = T0 + 31 * DIA; // tolerância, 12:00 em Brasília
  const avisos: string[] = [];
  const { l } = monta({ busca: serve(arquivo()), agora: () => agora, aoAvisar: (t) => avisos.push(t) });
  await l.consulta();
  assert.equal(avisos.length, 1);
  for (let i = 0; i < 10; i++) {
    agora += 3600_000; // uma consulta por hora no mesmo dia
    await l.consulta();
  }
  assert.equal(avisos.length, 1);
  agora = T0 + 32 * DIA + 12 * 3600_000; // 00:00 em Brasília do dia seguinte: madrugada, não
  await l.consulta();
  assert.equal(avisos.length, 1);
  agora += 10 * 3600_000; // 10:00
  await l.consulta();
  l.parar();
  assert.equal(avisos.length, 2);
});

test("ativa: nenhum aviso comercial", async () => {
  const avisos: string[] = [];
  const { l } = monta({ busca: serve(arquivo()), aoAvisar: (t) => avisos.push(t) });
  await l.consulta();
  l.parar();
  assert.equal(avisos.length, 0);
});

test("consultas simultâneas viram uma só; 'verificar agora' limitado a 1 por 10 s", async () => {
  let n = 0;
  let agora = T0;
  const { l } = monta({
    busca: async () => {
      n++;
      await new Promise((r) => setTimeout(r, 20));
      return { status: 200, texto: arquivo() };
    },
    agora: () => agora,
  });
  await Promise.all([l.consulta(), l.consulta(), l.verificar()]);
  assert.equal(n, 1);
  agora += 5_000;
  await l.verificar(); // < 10 s depois do último toque: ignorado
  assert.equal(n, 1);
  agora += 6_000;
  await l.verificar();
  l.parar();
  assert.equal(n, 2);
});

test("HTTP de verdade: ETag vira 304, servidor desligado vira falha (sem exceção)", async () => {
  const texto = arquivo();
  let pedidos = 0;
  let com304 = 0;
  const srv = createServer((req, res) => {
    pedidos++;
    if (req.headers["if-none-match"] === '"v1"') {
      com304++;
      res.writeHead(304).end();
      return;
    }
    res.writeHead(200, { etag: '"v1"', "content-type": "application/json" }).end(texto);
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/l/x.json`;
  const dir = mkdtempSync(join(tmpdir(), "zelo-lic-"));
  const l = new Licenca({ url, instalacao: "i_abc", chave: PUB, dir, log: () => {}, aoMudar: () => {}, agora: () => T0, busca: buscaHttp });
  await l.consulta();
  await l.consulta();
  assert.equal(l.estado, "ativa");
  assert.equal(pedidos, 2);
  assert.equal(com304, 1);
  await new Promise((r) => srv.close(r));
  await l.consulta(); // hospedagem fora do ar
  l.parar();
  assert.equal(l.estado, "ativa");
  assert.equal(l.msg().semConexao, true);
});

test("custo: permite() e confere() medidos (fora do caminho crítico, mas sem surpresa)", () => {
  const { l } = monta({ busca: fora });
  l.parar();
  let t = performance.now();
  for (let i = 0; i < 1_000_000; i++) l.permite("avisos_objeto");
  const permiteNs = ((performance.now() - t) * 1e6) / 1_000_000;
  const a = arquivo();
  t = performance.now();
  for (let i = 0; i < 200; i++) confere(a, PUB, "i_abc");
  const confereUs = ((performance.now() - t) * 1000) / 200;
  console.log(`# permite(): ${permiteNs.toFixed(1)} ns por chamada; confere(): ${confereUs.toFixed(0)} µs por licença`);
  assert.ok(permiteNs < 1000);
});

// ── suspensão por etapas (pedido de 15/10: mais serviços indisponíveis conforme o atraso cresce) ──
test("etapas padrão: dia 8 ao vivo, dia 16 avisos+fotos, dia 31 ajustes; zonas/alarme nunca", () => {
  const lic = dados({ etapas: undefined, suspensao: [] }); // sem etapas e sem lista = nada a suspender
  assert.deepEqual(avalia(lic, T0 + 100 * DIA, T0, false).suspensos, []);
  const com = dados({
    etapas: [
      { dias: 7, suspende: ["video_remoto"] },
      { dias: 15, suspende: ["avisos_objeto", "fotos_remotas"] },
      { dias: 30, suspende: ["ajustes", "zonas", "alarme"] },
    ],
  });
  const fim = T0 + 30 * DIA;
  const em = (d: number) => avalia(com, fim + d * DIA + 1, T0, false);
  assert.equal(em(3).estado, "tolerancia");
  assert.deepEqual(em(3).suspensos, []);
  assert.deepEqual(em(3).proximaEtapa, { em: fim + 7 * DIA, suspende: ["video_remoto"] });
  assert.equal(em(7).estado, "suspensa");
  assert.deepEqual(em(7).suspensos, ["video_remoto"]);
  assert.deepEqual(em(7).proximaEtapa?.suspende, ["avisos_objeto", "fotos_remotas"]);
  assert.deepEqual(em(15).suspensos, ["video_remoto", "avisos_objeto", "fotos_remotas"]);
  assert.deepEqual(em(30).suspensos, ["video_remoto", "avisos_objeto", "fotos_remotas", "ajustes"]); // zonas/alarme ignorados
  assert.equal(em(30).proximaEtapa, undefined);
  assert.match(mensagem(em(7), "WhatsApp"), /Em \d\d\/\d\d\/\d{4}, a licença também suspende os avisos de pessoa\/veículo no celular e as fotos e o histórico no celular\./);
  assert.match(mensagem(em(3), "WhatsApp"), /Tudo continua funcionando por enquanto\. Em .*, a licença suspende o vídeo ao vivo no celular\./);
});

test("etapas: sem internet cada etapa espera +3 dias; revogada suspende todas de uma vez", () => {
  const com = dados({ etapas: [{ dias: 7, suspende: ["video_remoto"] }, { dias: 15, suspende: ["ajustes"] }] });
  const fim = T0 + 30 * DIA;
  assert.deepEqual(avalia(com, fim + 16 * DIA, T0, true).suspensos, ["video_remoto"]);
  assert.deepEqual(avalia(com, fim + 19 * DIA, T0, true).suspensos, ["video_remoto", "ajustes"]);
  const rev = avalia({ ...com, revogada: true }, T0, T0, false);
  assert.deepEqual(rev.suspensos, ["video_remoto", "ajustes"]);
});

test("sem licença: segue as etapas padrão a partir da instalação", () => {
  assert.equal(avalia(null, T0 + 6 * DIA, T0, false).estado, "sem_licenca");
  assert.deepEqual(avalia(null, T0 + 16 * DIA, T0, false).suspensos, ["video_remoto", "avisos_objeto", "fotos_remotas"]);
});

test("etapas inválidas na licença assinada são recusadas", () => {
  assert.equal(confere(arquivo({ etapas: [{ dias: 999, suspende: ["video_remoto"] }] }), PUB, "i_abc").ok, false);
  assert.equal(confere(arquivo({ etapas: "x" as never }), PUB, "i_abc").ok, false);
});
