// Espera o Tailscale conectar antes de o Zelo subir (17/10).
//
// O Zelo NÃO depende disto para funcionar: o detector tenta a câmera para sempre (espera no
// máximo 15 s entre tentativas) e a licença só consulta a rede 30 s depois de subir, com cache em
// disco. Mas ao entrar no Windows o Tailscale leva alguns segundos para fechar o caminho, e subir
// antes dele só enche o registro de "sem caminho até a câmera" e atrasa a primeira imagem até ~1 min
// (cada câmera chega aos 15 s de espera). Esperando aqui, a primeira imagem vem na primeira
// tentativa.
//
// Nunca impede a partida: estoure o prazo, não ache o Tailscale ou dê erro, sai com 0 e o Zelo sobe
// assim mesmo. Custa uma chamada a cada 1 s, só na partida.
//
// Uso: node scripts/espera-rede.mjs [segundos=45]
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

const roda = promisify(execFile);
const PRAZO_S = Number(process.argv[2] ?? 45);
// ZELO_TAILSCALE_EXE só existe para o teste exercitar os três caminhos (conectado, prazo estourado
// e sem Tailscale) sem mexer no Tailscale de verdade. Quando está definido, vale SÓ ele.
const SUBSTITUTO = process.env.ZELO_TAILSCALE_EXE;
const TS = SUBSTITUTO
  ? (existsSync(SUBSTITUTO) ? SUBSTITUTO : undefined)
  : ["C:\\Program Files\\Tailscale\\tailscale.exe", "C:\\Program Files (x86)\\Tailscale\\tailscale.exe"].find((p) =>
      existsSync(p),
    );
// .cmd/.bat não rodam por execFile sem shell (o Windows só executa .exe direto). Só o teste usa isso.
const PELO_SHELL = Boolean(TS && !/\.exe$/i.test(TS));

const agora = () => new Date().toLocaleTimeString("pt-BR");

if (!TS) {
  console.log(`[rede] ${agora()} Tailscale não encontrado nesta máquina: seguindo sem esperar`);
  process.exit(0);
}

/** "Running" = conectado. Qualquer erro conta como ainda não conectado. */
async function conectado() {
  try {
    const { stdout } = await roda(TS, ["status", "--json"], { timeout: 5000, windowsHide: true, shell: PELO_SHELL });
    return JSON.parse(stdout).BackendState === "Running";
  } catch {
    return false;
  }
}

const t0 = Date.now();
for (let i = 0; ; i++) {
  if (await conectado()) {
    const s = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`[rede] ${agora()} Tailscale conectado em ${s} s: subindo o Zelo`);
    process.exit(0);
  }
  if ((Date.now() - t0) / 1000 >= PRAZO_S) {
    console.log(`[rede] ${agora()} Tailscale não conectou em ${PRAZO_S} s: subindo assim mesmo (o detector tenta sozinho)`);
    process.exit(0);
  }
  if (i === 0) console.log(`[rede] ${agora()} esperando o Tailscale conectar (até ${PRAZO_S} s)…`);
  await new Promise((r) => setTimeout(r, 1000));
}
