/**
 * Sirene (invasão) e campainha, sintetizadas com WebAudio: nenhum arquivo para baixar, e
 * nada roda até tocar. O navegador só libera áudio depois de um toque/clique na página
 * (política de autoplay): o primeiro toque em qualquer lugar destrava; antes disso,
 * `toca` devolve false e o painel mostra "toque para ativar o som".
 *
 * Com o app fechado, quem soa é a notificação do sistema (som padrão do aparelho):
 * a web não permite som personalizado em push.
 */

let ctx: AudioContext | null = null;

function contexto(): AudioContext | null {
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  return ctx;
}

/** Chamar no primeiro gesto do usuário: libera o áudio para os alertas seguintes. */
export function destravaSom(): void {
  const c = contexto();
  if (c && c.state === "suspended") void c.resume();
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

/** Toca o som do alerta. false = áudio ainda bloqueado (falta um toque na página). */
export function toca(tipo: "invasao" | "campainha"): boolean {
  const c = contexto();
  if (!c || c.state !== "running") return false;
  if (tipo === "invasao") sirene(c);
  else campainha(c);
  return true;
}
