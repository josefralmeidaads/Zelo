// Verificador de segredos (ticket 01, SEC-1): cada teste monta um repositório temporário com um
// .env DE MENTIRA e confere, pela linha de comando, o que o hook deixa e o que recusa.
// Rodar: node --test scripts/segredos/
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const VERIFICA = join(import.meta.dirname, "verifica.mjs");
// Valores inventados, com o formato dos de verdade (nenhum é real).
const SENHA_DVR = "Xq7-dvr-mentira";
const SENHA_CAM = "cam5Mentira9";
const PIN = "4821";
const ENV = [
  "DVR_HOST=10.9.9.9",
  "DVR_USER=admin",
  `DVR_PASSWORD=${SENHA_DVR}`,
  `ALARME_SENHA=${PIN}`,
  `ZELO_RTSP_5=rtsp://camuser:${SENHA_CAM}@10.9.9.8:554/live|rtsp://camuser:${SENHA_CAM}@10.9.9.8:554/sub`,
  "ZELO_DETECT_FPS=5",
].join("\n");

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "zelo-seg-"));
  git(dir, "init", "-q");
  git(dir, "config", "user.email", "teste@exemplo.invalid");
  git(dir, "config", "user.name", "teste");
  writeFileSync(join(dir, ".env"), ENV);
  writeFileSync(join(dir, ".env.example"), "DVR_PASSWORD=\nALARME_SENHA=\n");
  writeFileSync(join(dir, "LEIA.md"), "nada aqui\n");
  // como no Zelo: o .env já está rastreado (commit d997be3, decisão do dono de 29/10)
  git(dir, "add", "-f", ".env", ".env.example", "LEIA.md");
  git(dir, "commit", "-q", "-m", "base");
  return dir;
}

const roda = (dir, ...args) => {
  const r = spawnSync(process.execPath, [VERIFICA, ...args], { cwd: dir, encoding: "utf8" });
  return { codigo: r.status, saida: `${r.stdout}${r.stderr}` };
};

const semValor = (saida) => {
  for (const v of [SENHA_DVR, SENHA_CAM, PIN]) assert.ok(!saida.includes(v), "a saída mostrou um valor de segredo");
};

test("recusa commit que altera um .env já rastreado", () => {
  const dir = repo();
  writeFileSync(join(dir, ".env"), `${ENV}\nZELO_HOSTS_6=10.9.9.7\n`);
  git(dir, "add", ".env");
  const r = roda(dir, "--staged");
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /RECUSADO.*\.env/);
  semValor(r.saida);
});

test("recusa arquivo novo com valor real do .env, sem mostrar o valor", () => {
  const dir = repo();
  mkdirSync(join(dir, "logs"));
  writeFileSync(join(dir, "logs", "grava.log"), `abrindo rtsp://admin:${SENHA_DVR}@10.9.9.9:554/cam\n`);
  git(dir, "add", "logs/grava.log");
  const r = roda(dir, "--staged");
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /logs\/grava\.log: contém o valor de DVR_PASSWORD/);
  semValor(r.saida);
});

test("deixa passar .env.example, credencial de exemplo e o resto do código", () => {
  const dir = repo();
  writeFileSync(join(dir, ".env.example"), "DVR_PASSWORD=\nZELO_RTSP_5=rtsp://teste:senha123@127.0.0.1:8601/v\n");
  writeFileSync(join(dir, "teste.py"), 'URL = "rtsp://teste:senha123@127.0.0.1:8601/v"\nFPS = 4821\n');
  git(dir, "add", ".env.example", "teste.py");
  const r = roda(dir, "--staged");
  assert.equal(r.codigo, 0, r.saida);
});

test("PIN curto só conta junto de 'senha'", () => {
  const dir = repo();
  writeFileSync(join(dir, "medida.txt"), "quadros 4821 em 60 s\n");
  writeFileSync(join(dir, "nota.md"), `a senha da central é ${PIN}\n`);
  git(dir, "add", "medida.txt");
  assert.equal(roda(dir, "--staged").codigo, 0);
  git(dir, "add", "nota.md");
  const r = roda(dir, "--staged");
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /nota\.md: contém o valor de ALARME_SENHA/);
  semValor(r.saida);
});

test("recusa .zelo-push.json e .env.zip mesmo sem conteúdo conhecido", () => {
  const dir = repo();
  writeFileSync(join(dir, ".zelo-push.json"), '{"vapid":{"privateKey":"k-mentira-123456"}}');
  writeFileSync(join(dir, "env-antes.bak"), "x");
  git(dir, "add", "-f", ".zelo-push.json", "env-antes.bak");
  const r = roda(dir, "--staged");
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /\.zelo-push\.json/);
  assert.match(r.saida, /env-antes\.bak/);
});

test("pre-push confere só os commits que ainda não estão na remota", () => {
  const remota = mkdtempSync(join(tmpdir(), "zelo-seg-remota-"));
  git(remota, "init", "-q", "--bare");
  const dir = repo();
  git(dir, "remote", "add", "origin", remota);
  git(dir, "push", "-q", "origin", "HEAD:refs/heads/base");
  git(dir, "fetch", "-q", "origin");
  // o .env do commit "base" já está na remota: não é motivo para recusar o push de agora
  writeFileSync(join(dir, "ok.md"), "texto\n");
  git(dir, "add", "ok.md");
  git(dir, "commit", "-q", "-m", "ok");
  const head = git(dir, "rev-parse", "HEAD").trim();
  const linha = `refs/heads/lab ${head} refs/heads/lab ${"0".repeat(40)}\n`;
  const ok = spawnSync(process.execPath, [VERIFICA, "--push"], { cwd: dir, input: linha, encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  // um commit novo que muda o .env é recusado
  writeFileSync(join(dir, ".env"), `${ENV}\nX=1\n`);
  git(dir, "commit", "-q", "-am", "muda env", "--no-verify");
  const head2 = git(dir, "rev-parse", "HEAD").trim();
  const ruim = spawnSync(process.execPath, [VERIFICA, "--push"], { cwd: dir, input: linha.replace(head, head2), encoding: "utf8" });
  assert.equal(ruim.status, 1);
  assert.match(ruim.stderr, /commit [0-9a-f]{7}: \.env/);
  semValor(ruim.stderr);
});

test("pasta (pacote da VM): recusa .env e segredo dentro de arquivo", () => {
  const dir = repo();
  const pacote = mkdtempSync(join(tmpdir(), "zelo-seg-pacote-"));
  writeFileSync(join(pacote, "codigo.ts"), "export const x = 1;\n");
  assert.equal(roda(dir, "--pasta", pacote).codigo, 0);
  writeFileSync(join(pacote, ".env"), "ZELO_LAB=1\n");
  writeFileSync(join(pacote, "config.txt"), `senha ${SENHA_CAM}\n`);
  const r = roda(dir, "--pasta", pacote);
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /\.env: arquivo \.env/);
  assert.match(r.saida, /config\.txt: contém o valor de ZELO_RTSP_5 \(senha na URL\)/);
  semValor(r.saida);
});

const INSTALA = join(import.meta.dirname, "instala-hook.mjs");
const instala = (dir, ...args) => spawnSync(process.execPath, [INSTALA, ...args], { cwd: dir, encoding: "utf8" });

test("hook instalado barra o commit do .env e, removido, devolve os hooks como eram", () => {
  const dir = repo();
  const hooks = join(dir, ".git", "hooks");
  // um pre-push que já existia (como o do Git LFS): tem de continuar rodando, e voltar igual
  const original = "#!/bin/sh\necho lfs-rodou >&2\n";
  writeFileSync(join(hooks, "pre-push"), original);
  assert.equal(instala(dir).status, 0);
  writeFileSync(join(dir, ".env"), `${ENV}\nY=2\n`);
  git(dir, "add", ".env");
  const c = spawnSync("git", ["commit", "-q", "-m", "tenta"], { cwd: dir, encoding: "utf8" });
  assert.notEqual(c.status, 0, "o commit do .env passou com o hook instalado");
  assert.match(c.stderr, /RECUSADO.*\.env/);
  semValor(c.stderr);
  assert.equal(instala(dir, "--remover").status, 0);
  assert.equal(readFileSync(join(hooks, "pre-push"), "utf8"), original);
  assert.ok(!existsSync(join(hooks, "pre-commit")), "sobrou o pre-commit do Zelo");
});
