/**
 * Sirene (invasão) e campainha, sintetizadas com WebAudio: nenhum arquivo para baixar, e
 * nada roda até tocar.
 *
 * Celular (medido em 11/10: o som só saía no PC):
 * - iPhone: o áudio da web entra na categoria "ambiente" e a chave de silencioso o cala.
 *   `navigator.audioSession.type = "playback"` (Safari 16.4+) põe na categoria de mídia, que
 *   toca mesmo no silencioso.
 * - iPhone e Android: o navegador só libera áudio dentro de um toque, e o iOS volta a
 *   suspender o contexto quando o app sai da frente. Por isso TODO toque religa o contexto
 *   (não só o primeiro) e o primeiro toca um quadro de silêncio, que é o que destrava o iOS.
 * Sem toque nenhum ainda, `toca` devolve false e o painel mostra "tocar som".
 *
 * Com o app fechado, quem soa é a notificação do sistema (som padrão do aparelho):
 * a web não permite som personalizado em push.
 */

let ctx: AudioContext | null = null;
let destravado = false;

function contexto(): AudioContext | null {
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    // Antes de criar o contexto: categoria de mídia (iPhone no silencioso). Só existe no Safari.
    const sessao = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    try {
      if (sessao) sessao.type = "playback";
    } catch {
      /* navegador sem a API: segue como está */
    }
    ctx = new C();
  }
  return ctx;
}

/**
 * Chamar dentro de um toque/clique: religa o áudio para os alertas seguintes. Barato (uma
 * comparação quando já está ligado), então fica em todos os toques da página.
 */
export function destravaSom(): void {
  const c = contexto();
  if (!c) return;
  if (c.state !== "running") void c.resume().catch(() => {});
  if (!destravado) {
    // iOS: o contexto só passa a tocar depois de um som iniciado dentro do toque.
    destravado = true;
    const fonte = c.createBufferSource();
    fonte.buffer = c.createBuffer(1, 1, 22050);
    fonte.connect(c.destination);
    fonte.start(0);
  }
}

export const somLiberado = () => ctx?.state === "running";

function tom(c: AudioContext, freq: number, ini: number, dur: number, vol: number, tipo: OscillatorType) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(freq, ini);
  g.gain.setValueAtTime(0, ini);
  g.gain.linearRampToValueAtTime(vol, ini + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, ini + dur);
  o.connect(g).connect(c.destination);
  o.start(ini);
  o.stop(ini + dur + 0.05);
}

function sirene(c: AudioContext) {
  // Sobe e desce 650 ↔ 1300 Hz, 4 ciclos (~3 s): reconhecível de longe.
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sawtooth";
  const t0 = c.currentTime;
  for (let i = 0; i < 4; i++) {
    o.frequency.setValueAtTime(650, t0 + i * 0.75);
    o.frequency.linearRampToValueAtTime(1300, t0 + i * 0.75 + 0.375);
    o.frequency.linearRampToValueAtTime(650, t0 + i * 0.75 + 0.75);
  }
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.25, t0 + 0.05);
  g.gain.setValueAtTime(0.25, t0 + 2.9);
  g.gain.linearRampToValueAtTime(0.0001, t0 + 3);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + 3.05);
}

function campainha(c: AudioContext) {
  // "Dim-dom": 659 Hz e 523 Hz com decaimento, duas vezes.
  const t0 = c.currentTime;
  for (const d of [0, 1.4]) {
    tom(c, 659, t0 + d, 1.0, 0.35, "sine");
    tom(c, 523, t0 + d + 0.45, 1.2, 0.35, "sine");
  }
}

// Vibração junto com o som (Android; o iPhone não tem a API). Mesmo desenho do aviso.
const VIBRA = { invasao: [600, 200, 600, 200, 600, 200, 600], campainha: [200, 120, 400] };

/** Toca o som do alerta. false = áudio bloqueado (falta um toque na página). */
export async function toca(tipo: "invasao" | "campainha"): Promise<boolean> {
  try {
    // só depois de um toque na página: antes disso o navegador recusa (e reclama no console)
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(VIBRA[tipo]);
  } catch {
    /* sem vibração neste aparelho */
  }
  const c = contexto();
  if (!c) return false;
  // o estado muda por fora (resume), então é lido de novo a cada vez
  const ligado = () => (c.state as AudioContextState) === "running";
  if (!ligado()) {
    // Suspenso (nenhum toque ainda, ou o iOS suspendeu ao sair da frente): tenta religar,
    // sem ficar esperando para sempre se o navegador exigir um toque.
    await Promise.race([c.resume().catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
    if (!ligado()) return false;
  }
  if (tipo === "invasao") sirene(c);
  else campainha(c);
  return true;
}
