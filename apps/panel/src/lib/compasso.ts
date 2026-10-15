/**
 * Compasso do ao vivo (15/10): cada quadro é pintado no instante que o relógio da câmera manda,
 * não na hora em que chegou.
 *
 * Por quê (medido em 15/10 nas 8 câmeras): o DVR e as Xiongmai marcam os quadros a intervalos
 * certos (66–70 ms e 83 ms), mas pelo caminho (Tailscale, Wi-Fi, 4G) eles chegam aos pares —
 * intervalos de 0 ms e de ~130 ms, até 210 ms. O painel pintava na chegada: 15 quadros/s que o
 * olho via como 7,5 com tranco. É o que todo player faz ("jitter buffer"): segura um pouco o
 * quadro que chegou adiantado e o mostra no compasso.
 *
 * Como: para cada quadro, `chegada − pts` (o deslocamento entre o relógio da câmera e o daqui).
 * O quadro que chegou mais cedo na janela (~3 s) é a referência; o atraso de reprodução é o
 * necessário para 95% dos quadros da janela chegarem a tempo, nunca mais que MAX_MS além da
 * referência (rede ruim não vira vídeo atrasado: o quadro muito tardio é pintado na chegada).
 * Sobe na hora quando a rede piora e desce devagar (DESCE_MS por quadro) quando melhora, para o
 * compasso não sambar. Relógio da câmera que pula (stream reaberto) recomeça a conta. Quadro sem
 * relógio (ponte, detector antigo) é pintado na chegada.
 *
 * O relógio das câmeras não anda no passo do daqui (medido em 15/10: o DVR marca 70 ms por quadro
 * e entrega 15,1 quadros/s; as Xiongmai marcam 83 ms e entregam 12,5): sem corrigir, o deslocamento
 * escorrega 3–5% e a espera crescia até o teto (+250 ms na Garagem e na Casa da Roça). O passo de
 * cada câmera é a inclinação da reta chegada × relógio dela (mínimos quadrados com todos os quadros
 * desde o começo, a partir de 3 s: o vaivém da chegada se anula) e o relógio dela é convertido
 * para o daqui antes da conta, quadro a quadro (sem salto quando o passo é refinado). A reta
 * recomeça a cada RETA_MAX quadros (~2–3 min) guardando o passo: somas de horas perderiam precisão.
 *
 * Custo: ordenar 48 números por quadro e um timer por quadro adiantado.
 * `?compasso=0` no endereço desliga (pinta na chegada, como antes): para medir um contra o outro.
 */

const JANELA = 48; // ~3 s a 15 quadros/s
const PCT = 0.95;
const PICO_MEIA_VIDA_S = 0;
const MAX_MS = 250;
const DESCE_MS = 1;
const PULO_MS = 2000;
const MARGEM_MS = 2;
const PASSO_DEPOIS_MS = 3000; // relógio da câmera andado antes de medir o passo dela
const PASSO_MIN = 0.9;
const PASSO_MAX = 1.1;
const RETA_MAX = 2000;

export const COMPASSO_LIGADO =
  typeof location === "undefined" || new URLSearchParams(location.search).get("compasso") !== "0";

// Vaivém aprendido de cada câmera (atraso de reprodução − referência): reabrir a câmera começa
// já com ele, sem os primeiros segundos aos trancos.
const aprendido = new Map<number, number>();
// ...e o passo do relógio dela (reabrir não espera 3 s para acertar o passo).
const passoAprendido = new Map<number, number>();

/** Ajustes do compasso (os padrões são os de uso; outros valores só para medir no replay). */
export interface AjusteCompasso {
  janela?: number; // quadros lembrados para medir o vaivém
  pct?: number; // fração dos quadros da janela que tem de chegar a tempo
  maxMs?: number; // espera máxima de um quadro
  // Memória dos solavancos desta câmera (meia-vida, s; 0 = sem): o maior atraso recente de um quadro
  // vira piso da espera e se apaga devagar. Câmera que trava de tempos em tempos fica com folga;
  // câmera estável volta à espera pequena. Ver o cabeçalho (15/10, tarde).
  picoMeiaVidaS?: number;
}

export class Compasso {
  readonly #janela: number;
  readonly #pct: number;
  readonly #max: number;
  readonly #meiaVida: number;
  #pico = 0; // maior atraso recente de um quadro além da referência, ms (se apaga com a meia-vida)
  #picoEm = 0;
  #offs: number[] = [];
  #i = 0;
  #atraso = Number.NEGATIVE_INFINITY; // deslocamento de reprodução: pinta em pts + #atraso
  #ultimoPts = Number.NaN;
  #pts0 = Number.NaN; // 1º quadro da reta: relógio da câmera e chegada aqui
  #chegada0 = 0;
  #passo: number; // relógio daqui por ms do relógio da câmera
  #local = 0; // relógio da câmera convertido para o daqui, no último quadro
  // somas da reta chegada × relógio da câmera (x = pts − pts0, y = chegada − chegada0)
  #n = 0;
  #sx = 0;
  #sy = 0;
  #sxx = 0;
  #sxy = 0;

  constructor(
    private readonly canal: number,
    ajuste: AjusteCompasso = {},
  ) {
    this.#passo = passoAprendido.get(canal) ?? 1;
    this.#janela = ajuste.janela ?? JANELA;
    this.#pct = ajuste.pct ?? PCT;
    this.#max = ajuste.maxMs ?? MAX_MS;
    this.#meiaVida = (ajuste.picoMeiaVidaS ?? PICO_MEIA_VIDA_S) * 1000;
  }

  /** Instante (relógio do performance.now) em que este quadro deve ser pintado. */
  quando(pts: number | undefined, agora: number): number {
    if (!COMPASSO_LIGADO || pts === undefined || !Number.isFinite(pts)) return agora;
    let ant = this.#ultimoPts;
    if (!Number.isNaN(ant) && (pts < ant - 50 || pts > ant + PULO_MS)) {
      this.#recomeca();
      ant = Number.NaN;
    }
    this.#ultimoPts = pts;
    if (Number.isNaN(this.#pts0) || this.#n >= RETA_MAX) {
      this.#pts0 = pts;
      this.#chegada0 = agora;
      this.#n = this.#sx = this.#sy = this.#sxx = this.#sxy = 0;
    }
    // relógio da câmera no passo do daqui (ver o cabeçalho)
    const andou = pts - this.#pts0;
    const y = agora - this.#chegada0;
    this.#n++;
    this.#sx += andou;
    this.#sy += y;
    this.#sxx += andou * andou;
    this.#sxy += andou * y;
    const varx = this.#sxx - (this.#sx * this.#sx) / this.#n;
    if (andou >= PASSO_DEPOIS_MS && varx > 0) {
      this.#passo = Math.min(PASSO_MAX, Math.max(PASSO_MIN, (this.#sxy - (this.#sx * this.#sy) / this.#n) / varx));
      passoAprendido.set(this.canal, this.#passo);
    }
    const local = Number.isNaN(ant) ? pts : this.#local + (pts - ant) * this.#passo;
    this.#local = local;
    const off = agora - local;
    if (this.#offs.length < this.#janela) this.#offs.push(off);
    else {
      this.#offs[this.#i] = off;
      this.#i = (this.#i + 1) % this.#janela;
    }
    const ord = this.#offs.length > 1 ? [...this.#offs].sort((a, b) => a - b) : this.#offs;
    const ref = ord[0] as number;
    const p95 = ord[Math.min(ord.length - 1, Math.floor(ord.length * this.#pct))] as number;
    // poucos quadros ainda: vale o vaivém aprendido da última vez que esta câmera abriu
    const folgaMin = this.#offs.length < 8 ? (aprendido.get(this.canal) ?? 0) : 0;
    let piso = ref + folgaMin;
    if (this.#meiaVida > 0) {
      this.#pico = Math.max(this.#pico * 0.5 ** ((agora - this.#picoEm) / this.#meiaVida), off - ref);
      this.#picoEm = agora;
      piso = Math.max(piso, ref + this.#pico);
    }
    const quer = Math.min(Math.max(p95, piso) + MARGEM_MS, ref + this.#max);
    this.#atraso = quer >= this.#atraso ? quer : Math.max(quer, this.#atraso - DESCE_MS);
    // Nenhum quadro espera mais que MAX_MS: depois de um bolo (leitura que atrasou e despejou,
    // rede que segurou e soltou) o atraso que vinha alto desceria devagar e seguraria os quadros
    // seguintes por até meio segundo (visto na bateria de 15/10).
    if (this.#atraso - off > this.#max) this.#atraso = off + this.#max;
    if (this.#offs.length >= 8) aprendido.set(this.canal, Math.max(0, this.#atraso - ref));
    return local + this.#atraso;
  }

  #recomeca(): void {
    this.#offs = [];
    this.#i = 0;
    this.#atraso = Number.NEGATIVE_INFINITY;
    this.#pts0 = Number.NaN;
    this.#passo = passoAprendido.get(this.canal) ?? 1;
    this.#pico = 0;
  }
}

/**
 * Pinta cada item no seu instante, em ordem. Se vários já passaram da hora (aba que voltou,
 * rede que despejou um bolo), pinta só o mais novo e larga os outros: "último quadro vence".
 */
export class Agenda<T> {
  #fila: { x: T; em: number }[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly pinta: (x: T) => void,
    private readonly larga: (x: T) => void,
    private readonly max = 8,
  ) {}

  poe(x: T, em: number): void {
    const f = this.#fila;
    let k = f.length;
    while (k > 0 && (f[k - 1] as { em: number }).em > em) k--;
    f.splice(k, 0, { x, em });
    while (f.length > this.max) this.larga((f.shift() as { x: T }).x);
    this.#roda();
  }

  #roda = (): void => {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const f = this.#fila;
    const agora = performance.now();
    let vez = -1;
    while (vez + 1 < f.length && (f[vez + 1] as { em: number }).em <= agora + 1) vez++;
    if (vez >= 0) {
      for (let i = 0; i < vez; i++) this.larga((f[i] as { x: T }).x);
      const item = f[vez] as { x: T };
      f.splice(0, vez + 1);
      this.pinta(item.x);
    }
    if (f.length) this.#timer = setTimeout(this.#roda, Math.max(0, (f[0] as { em: number }).em - performance.now()));
  };

  fecha(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    for (const { x } of this.#fila) this.larga(x);
    this.#fila = [];
  }
}
