/**
 * Pedir ao Windows que reavalie as rotas locais das câmeras (20/10).
 *
 * Por que existe: quando a câmera está na mesma rede desta máquina, a rota aceita do Tailscale
 * ganha da placa de rede e o vídeo dá a volta pelo túnel (28,1 ms contra 14,7 ms medidos, e
 * dependendo de outro PC estar ligado). Quem conserta é uma rota de host, e escrever rota exige
 * administrador — que o gateway NÃO tem, de propósito. Então ele só PEDE: `schtasks /run` numa
 * tarefa de privilégio alto é coisa que um programa sem privilégio pode fazer.
 *
 * É a rede de segurança do automático: se a rota ficar velha (a rede continua de pé, mas o
 * caminho até a câmera morreu), o decisor confere e tira a rota sozinho, e o vídeo volta pelo
 * Tailscale em segundos em vez de ficar fora até a próxima mudança de rede.
 *
 * Custo parado: zero. Sem a tarefa criada (`scripts/instala-rede-local.ps1`), nada disto roda —
 * a existência é perguntada UMA vez, na partida. Com a tarefa, o pedido sai no máximo uma vez a
 * cada CADA_MS e é solto (não espera, não lê saída, não derruba nada se falhar).
 */
import { execFile } from "node:child_process";

const CADA_MS = 60_000; // no máximo um pedido por minuto, por mais que as câmeras reclamem
const NOME = process.env.ZELO_ROTA_TAREFA?.trim() ?? "Zelo rede";

let existe: boolean | null = null; // null = ainda não perguntei
let ultimo = 0;

/** Pergunta uma vez se a tarefa existe. Sem ela, `pede()` vira um `if` e mais nada. */
export function procuraTarefa(log?: (t: string) => void): void {
  if (!NOME || existe !== null) return;
  execFile("schtasks", ["/query", "/tn", NOME], { windowsHide: true }, (err) => {
    existe = !err;
    if (existe) log?.(`[rota] tarefa "${NOME}" encontrada: o Zelo pode pedir reavaliação das rotas`);
  });
}

/**
 * Pede a reavaliação. `motivo` só vai para o registro. Devolve false quando não pediu (sem
 * tarefa, ou pedido recente demais) — o chamador não precisa saber de nada disso.
 */
export function pede(motivo: string, log?: (t: string) => void, agora = Date.now()): boolean {
  if (!existe || agora - ultimo < CADA_MS) return false;
  ultimo = agora;
  log?.(`[rota] pedindo ao Windows para reavaliar as rotas (${motivo})`);
  execFile("schtasks", ["/run", "/tn", NOME], { windowsHide: true }, (err) => {
    if (err) log?.(`[rota] o pedido não foi aceito (${err.message.split("\n")[0]})`);
  });
  return true;
}

/** Só para teste. */
export function _estado(): { existe: boolean | null; ultimo: number } {
  return { existe, ultimo };
}
export function _define(temTarefa: boolean, quando = 0): void {
  existe = temTarefa;
  ultimo = quando;
}
