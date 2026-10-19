/**
 * Ao vivo econômico: o H.264 do DVR decodificado aqui (WebCodecs) em vez do JPEG.
 * Medido em 11/10: ~194 kbps por câmera contra ~1.980 em JPEG — é o que faz 4 ou 8 câmeras
 * caberem numa rede móvel. No PC (rede local) continua o JPEG, como sempre foi.
 *
 * Escolha por aparelho (fica no aparelho): "auto" = econômico no celular, JPEG no PC.
 */
import type { Box } from "@zelo/protocol";

export type ModoVideo = "auto" | "economico" | "normal";
const CHAVE = "zelo.video";
const CHAVE_FALHOU = "zelo.video.semH264";

export function lerModoVideo(): ModoVideo {
  // ?video=economico|normal no endereço vale só para aquela abertura (medir um modo contra o
  // outro no mesmo aparelho sem mexer no que está salvo).
  const pedido = new URLSearchParams(location.search).get("video");
  if (pedido === "economico" || pedido === "normal") return pedido;
  try {
    const v = localStorage.getItem(CHAVE);
    return v === "economico" || v === "normal" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function salvarModoVideo(m: ModoVideo): void {
  try {
    localStorage.setItem(CHAVE, m);
    // escolher de novo é pedir para tentar de novo
    sessionStorage.removeItem(CHAVE_FALHOU);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

/**
 * Este aparelho tentou o H.264 há pouco e não conseguiu mostrar: fica no JPEG por
 * TENTA_DE_NOVO_MS e depois tenta outra vez sozinho.
 *
 * Até 12/10 a marca era definitiva (localStorage) e bastava UMA falha passageira — o iPhone
 * tira o decodificador de vídeo do app que sai da frente — para o "Automático" ficar no
 * normal para sempre, até alguém escolher "Econômico" na mão. Agora vale só por um tempo e
 * só nesta abertura do app (sessionStorage).
 */
const TENTA_DE_NOVO_MS = 5 * 60_000;
export function h264Falhou(): boolean {
  try {
    localStorage.removeItem(CHAVE_FALHOU); // a marca definitiva antiga: some na 1ª abertura
    const quando = Number(sessionStorage.getItem(CHAVE_FALHOU));
    return quando > 0 && Date.now() - quando < TENTA_DE_NOVO_MS;
  } catch {
    return false;
  }
}

export function marcaH264Falhou(): void {
  try {
    sessionStorage.setItem(CHAVE_FALHOU, String(Date.now()));
  } catch {
    /* sem armazenamento */
  }
}

/**
 * O gateway mediu o caminho deste aparelho e sugeriu o econômico: porque o vídeo normal não
 * estava chegando ("perda") ou porque a ida e volta é de rede de fora ("longe"). false = nada
 * dito, ou o caminho voltou a ser de rede local.
 */
export type RedeLenta = false | "perda" | "longe";

/**
 * Em que modo o ao vivo corre agora. "Automático": normal, e econômico em dados móveis ou quando
 * o gateway sugere. "Normal" escolhido à mão também cede quando a rede está PERDENDO o vídeo
 * normal (13/10: o celular do usuário ficou no "Normal" escolhido de manhã e no 4G mostrava 2–10
 * quadros/s) — menos quando a pessoa escolhe "Normal" de novo depois disso (`insiste`).
 */
export function usaEconomico(o: { modo: ModoVideo; pode: boolean; movel: boolean; rede: RedeLenta; insiste: boolean }): boolean {
  if (!o.pode) return false;
  if (o.modo === "economico") return true;
  if (o.modo === "auto") return o.movel || o.rede !== false;
  return o.rede === "perda" && !o.insiste;
}

// A sugestão do gateway vale por uns minutos também para a próxima abertura do app: o celular
// fecha a conexão sempre que o app sai da frente, e cada volta recomeçava no normal até o gateway
// medir a perda de novo (segundos de vídeo ruim a cada vez). Na rede local o gateway desfaz na
// hora (recado "perto" logo ao conectar).
const CHAVE_LENTA = "zelo.video.lenta";
const LENTA_VALE_MS = 10 * 60_000;
export function lembraRedeLenta(): RedeLenta {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_LENTA) ?? "null") as { m?: string; t?: number } | null;
    if (!v || !(Date.now() - Number(v.t) < LENTA_VALE_MS)) return false;
    return v.m === "perda" || v.m === "longe" ? v.m : false;
  } catch {
    return false;
  }
}
/**
 * O que vale depois de um recado "redeLenta" do gateway. "Longe" não apaga uma "perda" já
 * medida (ou lembrada da abertura anterior): o gateway diz "longe" a cada conexão nova, antes
 * de qualquer vídeo, e trocar "perda" por "longe" tirava do econômico o "Normal" escolhido à mão
 * — visto em 14/10 no registro: o iPhone no 4G reabria no JPEG, perdia 78–87% do vídeo por ~3 s
 * e só então cedia, a cada volta ao app. Só "perto" (rede local) desfaz a perda.
 */
export function proximaRede(atual: RedeLenta, msg: { lenta?: boolean; motivo?: "perda" | "longe" }): RedeLenta {
  if (msg.lenta === false) return false;
  const motivo = msg.motivo ?? "perda";
  return motivo === "longe" && atual === "perda" ? "perda" : motivo;
}

export function guardaRedeLenta(r: RedeLenta): void {
  try {
    if (r) localStorage.setItem(CHAVE_LENTA, JSON.stringify({ m: r, t: Date.now() }));
    else localStorage.removeItem(CHAVE_LENTA);
  } catch {
    /* sem armazenamento: vale só nesta abertura */
  }
}

/** Celular ou tablet: tela de toque sem mouse (é onde a rede costuma ser a móvel). */
/** Aparelho diz que está em dados móveis (Android/Chrome informa; o iPhone não informa, e
 * aí vale o aviso de rede lenta do gateway). Em Wi-Fi ou cabo o "Automático" fica no normal
 * (pedido do usuário em 13/10: no Wi-Fi bom o celular entrava no econômico). */
export function emDadosMoveis(): boolean {
  const c = (navigator as Navigator & { connection?: { type?: string } }).connection;
  return c?.type === "cellular";
}

export const ehCelular =
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;

/** O navegador decodifica o H.264 do DVR (High, 352×240)? Perguntado uma vez. */
let suporte: Promise<boolean> | undefined;
export function suportaH264(): Promise<boolean> {
  suporte ??= (async () => {
    try {
      if (typeof VideoDecoder === "undefined" || typeof EncodedVideoChunk === "undefined") return false;
      const r = await VideoDecoder.isConfigSupported({ codec: "avc1.640015", optimizeForLatency: true });
      return r.supported === true;
    } catch {
      return false;
    }
  })();
  return suporte;
}

/**
 * O DVR manda o H.264 com códigos de início (formato "Annex B"), e a norma do WebCodecs
 * aceita assim. Mas o caminho que todo navegador exercita (é o do MP4) é o outro: cada
 * unidade com o tamanho na frente e SPS/PPS numa descrição à parte ("avcC"). Para não
 * depender de como cada navegador trata o Annex B — o iPhone não pôde ser testado aqui —,
 * o painel converte: é só reescrever 4 bytes por unidade.
 */
function unidades(d: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let ini = -1;
  const n = d.length;
  for (let i = 0; i + 2 < n; i++) {
    if (d[i] !== 0 || d[i + 1] !== 0) continue;
    const tres = d[i + 2] === 1;
    if (!tres && !(d[i + 2] === 0 && d[i + 3] === 1)) continue;
    if (ini >= 0) out.push(d.subarray(ini, i));
    ini = i + (tres ? 3 : 4);
    i = ini - 1;
  }
  if (ini >= 0 && ini < n) out.push(d.subarray(ini));
  return out;
}

/** Pacote do DVR -> { quadro com tamanhos na frente, descrição avcC se trouxe SPS e PPS }. */
export function paraAvcc(pacote: Uint8Array): { dados: Uint8Array; descricao?: Uint8Array; codec?: string } {
  const nals = unidades(pacote);
  let sps: Uint8Array | undefined;
  let pps: Uint8Array | undefined;
  let total = 0;
  const corpo: Uint8Array[] = [];
  for (const u of nals) {
    const tipo = (u[0] ?? 0) & 0x1f;
    if (tipo === 7) sps = u;
    else if (tipo === 8) pps = u;
    else if (tipo !== 9 && u.length) {
      corpo.push(u);
      total += 4 + u.length;
    }
  }
  const dados = new Uint8Array(total);
  const v = new DataView(dados.buffer);
  let o = 0;
  for (const u of corpo) {
    v.setUint32(o, u.length);
    dados.set(u, o + 4);
    o += 4 + u.length;
  }
  if (!sps || !pps || sps.length < 4) return { dados };
  const perfil = sps[1] ?? 0x64;
  // Perfis High pedem o final com o formato de cor (4:2:0, 8 bits: o que o DVR manda).
  const alto = perfil === 100 || perfil === 110 || perfil === 122 || perfil === 244;
  const d = new Uint8Array(11 + sps.length + pps.length + (alto ? 4 : 0));
  d.set([1, perfil, sps[2] ?? 0, sps[3] ?? 0, 0xff, 0xe1, sps.length >> 8, sps.length & 0xff]);
  d.set(sps, 8);
  let p = 8 + sps.length;
  d.set([1, pps.length >> 8, pps.length & 0xff], p);
  d.set(pps, p + 3);
  p += 3 + pps.length;
  if (alto) d.set([0xfd, 0xf8, 0xf8, 0], p);
  const hex = (b: number) => b.toString(16).padStart(2, "0");
  return { dados, descricao: d, codec: `avc1.${hex(perfil)}${hex(sps[2] ?? 0)}${hex(sps[3] ?? 0)}` };
}

const iguais = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const FALHAS_MAX = 3;

/**
 * Decodificador de uma câmera. Recebe os pacotes na ordem em que chegam e entrega cada
 * quadro pronto com as caixas que vieram no mesmo pacote. Começa (e recomeça, depois de
 * qualquer buraco) num quadro-chave; se a fila de decodificação crescer (aba que ficou
 * parada), larga tudo e espera o próximo quadro-chave: "último quadro vence".
 */
export class DecodificadorH264 {
  #dec: VideoDecoder | null = null;
  #config: VideoDecoderConfig | null = null;
  #descricao: Uint8Array | null = null;
  #pronto = false; // já passou por um quadro-chave desde a última (re)configuração
  #seq = -1;
  // caixas e relógio da câmera de cada pacote, pela marca do pedaço (seq): saem com o quadro
  readonly #caixas = new Map<number, { boxes: Box[]; pts?: number }>();
  #ultimas: Box[] = []; // o cabeçalho só traz as caixas quando mudam
  #bts = 0; // instante do quadro de onde saíram as #ultimas (para andar as caixas: lib/caixas.ts)
  #saiu = false;
  #vigia: ReturnType<typeof setTimeout> | undefined;
  // Falhas seguidas sem nenhum quadro no meio. Uma falha solta é passageira (o navegador
  // tomou o decodificador de volta, o app saiu da frente): recomeça no próximo quadro-chave.
  #falhas = 0;

  constructor(
    private readonly aoQuadro: (quadro: VideoFrame, boxes: Box[], pts?: number) => void,
    /** Não deu para decodificar neste aparelho: quem chama volta para o JPEG. */
    private readonly aoFalhar: () => void,
  ) {}

  pacote(
    h: { seq: number; key: boolean; codec?: string; boxes?: Box[]; pts?: number; ts?: number; bts?: number },
    dados: Uint8Array,
  ): void {
    if (h.boxes) {
      this.#ultimas = h.boxes;
      this.#bts = h.bts ?? 0;
    }
    const buraco = this.#seq >= 0 && h.seq !== this.#seq + 1;
    this.#seq = h.seq;
    if (buraco && !h.key) this.#pronto = false;
    const { dados: quadro, descricao, codec } = paraAvcc(dados);
    if (h.key) {
      // Sem SPS/PPS neste quadro-chave e sem descrição anterior: espera o próximo.
      if (descricao) {
        if (!this.#abre(codec ?? h.codec ?? "avc1.640015", descricao)) return;
      } else if (!this.#config) return;
      this.#pronto = true;
    }
    const dec = this.#dec;
    if (!this.#pronto || !dec) return;
    if (dec.decodeQueueSize > 12) {
      this.#pronto = false; // atrasou: volta no próximo quadro-chave
      this.#reinicia();
      return;
    }
    const ts = h.seq * 1000;
    if (this.#caixas.size > 60) this.#caixas.clear();
    const idade = this.#bts && h.ts ? h.ts - this.#bts : 0;
    this.#caixas.set(ts, { boxes: andaCaixas(this.#ultimas, idade), pts: h.pts });
    try {
      dec.decode(new EncodedVideoChunk({ type: h.key ? "key" : "delta", timestamp: ts, data: quadro }));
    } catch {
      this.#falha();
    }
  }

  fecha(): void {
    clearTimeout(this.#vigia);
    this.#vigia = undefined;
    if (this.#dec && this.#dec.state !== "closed") this.#dec.close();
    this.#dec = null;
    this.#caixas.clear();
  }

  #abre(codec: string, descricao: Uint8Array): boolean {
    if (this.#dec?.state === "configured" && this.#descricao && iguais(descricao, this.#descricao)) return true;
    this.#descricao = descricao.slice();
    this.#config = { codec, description: this.#descricao, optimizeForLatency: true };
    try {
      if (!this.#dec || this.#dec.state === "closed") {
        this.#dec = new VideoDecoder({
          output: (q) => {
            this.#saiu = true;
            this.#falhas = 0;
            const c = this.#caixas.get(q.timestamp);
            this.#caixas.delete(q.timestamp);
            this.aoQuadro(q, c?.boxes ?? [], c?.pts);
          },
          error: () => this.#falha(),
        });
      }
      this.#dec.configure(this.#config);
    } catch {
      this.#falha();
      return false;
    }
    // Chegou quadro-chave e em 4 s não saiu imagem nenhuma: conta como falha (com a página
    // escondida o navegador não decodifica: aí não conta).
    if (!this.#saiu && !this.#vigia) {
      this.#vigia = setTimeout(() => {
        this.#vigia = undefined;
        if (!this.#saiu && !document.hidden) this.#falha();
      }, 4000);
    }
    return true;
  }

  #reinicia(): void {
    try {
      this.#dec?.reset();
      if (this.#config) this.#dec?.configure(this.#config);
    } catch {
      this.#falha();
    }
  }

  #falha(): void {
    // Larga o decodificador e recomeça do zero no próximo quadro-chave (≤ 2 s). Só depois
    // de FALHAS_MAX seguidas, com a página na frente, desiste e avisa (o painel passa para
    // o JPEG por alguns minutos).
    this.fecha();
    this.#config = null;
    this.#descricao = null;
    this.#pronto = false;
    this.#saiu = false;
    if (document.hidden) return;
    this.#falhas++;
    if (this.#falhas >= FALHAS_MAX) {
      this.#falhas = 0;
      this.aoFalhar();
    }
  }
}

// ── Caixa que anda ──────────────────────────────────────────────────────────────────────

/**
 * Caixa atrasada (16/10, prints do usuário nos canais 1 e 2): a caixa é a da última inferência (a cada
 * 200 ms, mais o tempo dela) e era pintada sobre quadros mais novos — atrás do carro rápido. O detector
 * manda a velocidade de quem anda (Box.vx/vy, fração do quadro por segundo) e o instante do quadro
 * inferido (bts); aqui a caixa anda até o quadro exibido. Limite de ANDA_MAX_MS: mais que isso a
 * velocidade já não vale (o objeto pode ter parado ou virado). Medido nas gravações:
 * scripts/bateria/avalia_caixa_canal.py.
 */
export const ANDA_MAX_MS = 400;

/** idadeMs = instante do quadro exibido − instante do quadro de onde saíram as caixas (relógio do detector). */
export function andaCaixas(boxes: Box[], idadeMs: number): Box[] {
  if (!(idadeMs > 0) || !boxes.length) return boxes;
  const t = Math.min(idadeMs, ANDA_MAX_MS) / 1000;
  let mudou = false;
  const out = boxes.map((b) => {
    if (!b.vx && !b.vy) return b;
    mudou = true;
    return { ...b, x: b.x + (b.vx ?? 0) * t, y: b.y + (b.vy ?? 0) * t };
  });
  return mudou ? out : boxes;
}
