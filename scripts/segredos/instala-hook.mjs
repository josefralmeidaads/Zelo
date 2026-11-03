#!/usr/bin/env node
// Instala o verificador de segredos (verifica.mjs) como hook pre-commit e pre-push do repositório.
//   node scripts/segredos/instala-hook.mjs            instala (ou atualiza)
//   node scripts/segredos/instala-hook.mjs --remover  desfaz, devolvendo os hooks como eram
//
// Os hooks ficam no .git COMUM a todas as worktrees (a produção do José em Documents\Zelo e o
// laboratório em Documents\Zelo-lab). Por isso o verificador é COPIADO para a pasta de hooks: a
// produção fica protegida mesmo sem ter o script na árvore dela. O pre-push do Git LFS que já
// existia continua rodando, depois do verificador, com o mesmo stdin. Hook que já existia é guardado
// como <nome>.antes-zelo e volta byte a byte no --remover.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

const MARCA = "# zelo-segredos (scripts/segredos/instala-hook.mjs)";
const COPIA = "zelo-segredos.mjs";

const comum = execFileSync("git", ["rev-parse", "--git-common-dir"], { encoding: "utf8" }).trim();
const hooks = join(isAbsolute(comum) ? comum : resolve(comum), "hooks");

// sh do Git for Windows; o node é o do PATH (o mesmo que roda o Zelo)
const corpo = (modo, antes) =>
  [
    "#!/bin/sh",
    MARCA,
    'raiz="$(git rev-parse --show-toplevel)" || exit 1',
    modo === "push" ? 'entrada="$(cat)"' : "",
    modo === "push"
      ? `printf '%s\\n' "$entrada" | (cd "$raiz" && node "$(dirname "$0")/${COPIA}" --push) || exit 1`
      : `(cd "$raiz" && node "$(dirname "$0")/${COPIA}" --staged) || exit 1`,
    antes
      ? modo === "push"
        ? `printf '%s\\n' "$entrada" | "$(dirname "$0")/${antes}" "$@"`
        : `exec "$(dirname "$0")/${antes}" "$@"`
      : "",
    "",
  ].join("\n");

function instala() {
  copyFileSync(join(import.meta.dirname, "verifica.mjs"), join(hooks, COPIA));
  for (const [nome, modo] of [
    ["pre-commit", "staged"],
    ["pre-push", "push"],
  ]) {
    const arq = join(hooks, nome);
    const guardado = `${nome}.antes-zelo`;
    if (existsSync(arq) && !readFileSync(arq, "utf8").includes(MARCA)) renameSync(arq, join(hooks, guardado));
    const temAntes = existsSync(join(hooks, guardado));
    writeFileSync(arq, corpo(modo, temAntes ? guardado : undefined), { mode: 0o755 });
  }
  console.log(`verificador de segredos instalado em ${hooks} (pre-commit e pre-push)`);
}

function remove() {
  for (const nome of ["pre-commit", "pre-push"]) {
    const arq = join(hooks, nome);
    if (existsSync(arq) && readFileSync(arq, "utf8").includes(MARCA)) rmSync(arq);
    const guardado = join(hooks, `${nome}.antes-zelo`);
    if (existsSync(guardado)) renameSync(guardado, arq);
  }
  rmSync(join(hooks, COPIA), { force: true });
  console.log(`verificador de segredos removido de ${hooks}; hooks anteriores devolvidos`);
}

if (process.argv.includes("--remover")) remove();
else instala();
