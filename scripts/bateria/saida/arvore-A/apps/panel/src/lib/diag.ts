import type { ClientMsg } from "@zelo/protocol";

/**
 * Diagnóstico do ao vivo (16/10): "a câmera abre parada na 1ª abertura do PC" não se reproduz na
 * bateria (9 aberturas simuladas, 0 congeladas). Para achar a causa na máquina real, cada câmera
 * aberta ao vivo anota quando chegou e quando pintou o último quadro; se ficar mais de PARADA_MS sem
 * pintar, o painel conta ao gateway (que põe no registro, com a fase da câmera). Assim o registro diz
 * se os quadros chegam e o painel não pinta, ou se nem chegam.
 * Custo: duas atribuições por quadro e UM timer de 2 s, que só existe com câmera ao vivo aberta.
 */
const PARADA_MS = 2000;
const ABRINDO_MS = 3000; // a câmera recém-aberta tem esse prazo antes de contar
const REPETE_MS = 30_000; // no máximo um aviso por câmera a cada 30 s

interface Estado {
  aberta: number;
  chegou: number;
  pintou: number;
  disse: number;
}
const cameras = new Map<number, Estado>();
let timer: ReturnType<typeof setInterval> | undefined;
let envia: ((m: ClientMsg) => void) | null = null;

export function defineEnvio(f: (m: ClientMsg) => void): void {
  envia = f;
}

export function abre(ch: number): void {
  cameras.set(ch, { aberta: performance.now(), chegou: 0, pintou: 0, disse: Number.NEGATIVE_INFINITY });
  timer ??= setInterval(confere, PARADA_MS);
}

export function fecha(ch: number): void {
  cameras.delete(ch);
  if (!cameras.size && timer) {
    clearInterval(timer);
    timer = undefined;
  }
}

export const chegou = (ch: number) => {
  const e = cameras.get(ch);
  if (e) e.chegou = performance.now();
};
export const pintou = (ch: number) => {
  const e = cameras.get(ch);
  if (e) e.pintou = performance.now();
};

function confere(): void {
  if (document.hidden || !envia) return; // aba oculta não pinta mesmo
  const agora = performance.now();
  for (const [ch, e] of cameras) {
    const desde = Math.max(e.pintou, e.aberta + ABRINDO_MS - PARADA_MS);
    if (agora - desde < PARADA_MS || agora - e.disse < REPETE_MS) continue;
    e.disse = agora;
    envia({
      type: "diag",
      channel: ch,
      semPintarMs: Math.round(agora - (e.pintou || e.aberta)),
      chegouHaMs: e.chegou ? Math.round(agora - e.chegou) : null,
      pintouAlguma: e.pintou > 0,
    });
  }
}
