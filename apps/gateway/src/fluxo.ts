/**
 * Controle de atraso do vídeo por painel ("último quadro vence" de verdade em rede lenta).
 *
 * Problema medido em 11/10 com uma rede 4G de mentira: o `bufferedAmount` do WebSocket só
 * enxerga a fila dentro do Node. O que já saiu e está parado no caminho (proxy do
 * `tailscale serve`, buffers do sistema, a rede móvel) ele não vê — e é lá que o atraso
 * cresce: 4 câmeras em 8 Mbps chegavam 4 s atrasadas; em 3 Mbps, 12 s. Os recados de alerta
 * e de alarme vão na mesma conexão e atrasavam junto. (O teste de velocidade do usuário na
 * Vivo 4G mostra o mesmo por outro lado: 62 ms de ping parado, 604 ms com a rede carregada.)
 *
 * Como funciona: o painel confirma de 100 em 100 ms quantos quadros já recebeu (`recebi`).
 * O gateway mantém, por painel, uma JANELA em bytes: o tanto de vídeo que pode estar "em
 * voo" (mandado e ainda não confirmado). Um quadro novo só sai se couber na janela; o que
 * não cabe é descartado, não enfileirado. A janela se ajusta sozinha pela demora das
 * confirmações, comparada com a ida e volta normal daquele painel:
 *   - confirmação em dia (demora extra < ALVO/2) e a janela em uso: a janela cresce — no
 *     começo da conexão, o tanto que foi confirmado (dobra a cada ida e volta, como a
 *     partida lenta do TCP); depois, 15% no máximo a cada 100 ms. Janela folgada não cresce:
 *     assim ela nunca passa de ~2× o que a rede de fato carrega, e um painel que some de
 *     repente deixa pouco vídeo no caminho;
 *   - confirmação atrasada (demora extra > ALVO): a janela encolhe para menos do que está
 *     em voo agora — para de entrar vídeo até a fila do caminho esvaziar. Um corte por
 *     rodada: o seguinte só vale para o que saiu depois dele.
 * É o controle de congestionamento por atraso (como LEDBAT/Vegas), aplicado ao vídeo: o
 * atraso fica em torno de ALVO e a taxa de quadros é a que a rede aguenta. Em rede boa as
 * confirmações voltam em milissegundos, a janela fica enorme e nada é descartado: o custo
 * são ~10 recados pequenos por segundo por painel assistindo.
 *
 * Descartados antes (medidos): segurar pelo tempo do quadro mais antigo sem confirmação
 * (com a fonte 8× mais rápida que a rede, entrava vídeo demais antes de o atraso aparecer:
 * 17 s de fila em 1 Mbps) e janela = velocidade de entrega × tempo (a velocidade medida é a
 * do que foi mandado; uma câmera descartada baixava a medida e a janela, que descartava
 * outra: com 8 câmeras em rede sem limite, câmeras ficavam sem vídeo).
 *
 * H.264 (ao vivo econômico) não pode perder quadro do meio: a câmera que teve um pacote
 * descartado só volta no próximo quadro-chave (o DVR manda um a cada 2 s). Por isso o alvo
 * dele é maior — e o vídeo, 10 vezes menor.
 *
 * Testado e tirado (11/10): "divisão justa" em rede que não leva todas as câmeras — a que
 * perde a vez ficava só com quadros-chave até haver folga. Na simulação com engasgos rendeu
 * menos quadros que esta regra simples em todos os casos (4 câmeras em 1 Mbps: 9,4 → 4,0
 * q/s) sem diminuir o maior intervalo sem imagem; as câmeras já se revezam sozinhas, porque
 * os quadros-chave de cada uma caem em instantes diferentes.
 *
 * Painel antigo (não diz `confirma` no pedido nem manda `recebi`): vale só a regra do
 * `bufferedAmount`, como antes.
 */

/**
 * Vídeo parado no caminho que se tolera, em ms: JPEG e H.264.
 *
 * `ZELO_ALVO_H264_MS` é a escolha do dono, e **1500 é o conserto do congelamento no celular**
 * (19/10). Medido na pilha com a rede de mentira, A·C·C·A, mesma semente, nos SETE perfis:
 * buracos de mais de 1 s **33 → 0**, tempo de câmera no escuro −38% (530,9 → 330,3 s) e os
 * quadros/s SOBEM nos dois perfis que congelavam (12,4 → 14,0 no "4G médio 3 Mbps"); nos quatro
 * perfis bons nada muda, 13,9 q/s e o mesmo atraso dos dois lados.
 *
 * Por que funciona: com 800 ms o **engasgo da rádio** (400 ms a cada ~6 s, medido) estoura o alvo
 * — os quadros presos na parada voltam atrasados de uma vez, isto aqui lê "fila demais", a janela
 * cai ao mínimo e as OITO câmeras perdem pacote juntas; cada uma entra em `esperaChave` e fica sem
 * imagem esperando um quadro-chave que também não cabe. Um engasgo de rádio não é fila.
 *
 * Por que NÃO é o padrão: no "4G ruim de 1 Mbps" com 8 câmeras, onde o vídeo já é um slide show
 * dos dois jeitos (2,6 contra 2,75 q/s, 77 buracos, paradas de 20 s), o atraso **dobra** — mediana
 * de 967 para 1.964 ms, p95 de 2.528 para 4.158 ms —, e dois testes do gateway guardam justamente
 * esse caso. Trocar 3 s de tela parada por meio segundo de atraso é bom negócio para quem olha
 * câmera; gastar 1,6 s de atraso num enlace que já não entrega é outra conversa. **A escolha é do
 * dono**, e é uma linha do `.env`.
 *
 * Alvo MENOR no H.264 já foi testado e rejeitado antes (spec `video-rede-movel.md`).
 */
export const ALVO_MS = 300;
const _alvoH264 = Number(process.env.ZELO_ALVO_H264_MS);
/** Ponto de partida de todo painel; cada um pode ficar noutro alvo (ver `alvoH264`). */
export const ALVO_H264_MS =
  Number.isFinite(_alvoH264) && _alvoH264 >= 300 && _alvoH264 <= 5_000 ? _alvoH264 : 800;
/** Janela mínima: um quadro JPEG / um quadro-chave do DVR (~32 KB). */
const MINIMA = 24_000;
const MINIMA_H264 = 48_000;
/** Janela do começo da conexão, antes de qualquer medida. */
const INICIAL = 128_000;
const INICIAL_H264 = 300_000;
const MAXIMA = 8_000_000;
const CRESCE = 0.15; // a cada 100 ms com confirmação em dia: dobra em ~0,5 s
const CRESCE_CADA_MS = 100;
const ENCOLHE = 0.7;
/**
 * Painel cheio há este tempo sem receber nada: passa um quadro de sonda. Se ele travou e
 * voltou sem confirmar, é a sonda que destrava; se a rede está parada, é um quadro a cada 2 s.
 */
export const SONDA_MS = 2_000;
const ANEL = 1024; // quadros em voo lembrados
const JANELA_BASE_MS = 5_000;
const SOBE = 1.25;
const BASE_MAX_MS = 1_500;

export class Fluxo {
  /** Este painel recebe o H.264 do DVR (true) ou JPEG (false). */
  h264 = false;
  /**
   * Vídeo parado no caminho que ESTE painel tolera no econômico, em ms. Por painel porque o
   * celular no 4G e o painel do PC no cabo não precisam da mesma escolha: quem decide é o modo
   * de recursos, no `index.ts`.
   */
  alvoH264 = ALVO_H264_MS;

  #env = 0; // quadros mandados
  #rec: number | null = null; // quadros confirmados (null = painel que não confirma)
  #bytesEnv = 0;
  #bytesRec = 0;
  readonly #quando = new Float64Array(ANEL); // hora do envio de cada quadro
  readonly #acum = new Float64Array(ANEL); // bytes mandados até cada quadro, inclusive
  #janela = INICIAL;
  #arranque = true; // começo da conexão: cresce o que foi confirmado (dobra por ida e volta)
  #cresceuEm = 0;
  #vendo = new Set<number>();
  #recupera = 0; // quadro mais novo já mandado quando a janela foi cortada pela última vez
  #pico = 0; // maior "em voo" desde a última confirmação (a janela só cresce se for usada)
  // Ida e volta normal: o menor tempo visto. Desce na hora, sobe devagar (SOBE por período
  // de 5 s, até BASE_MAX_MS): com a rede saturada todas as confirmações demoram, e a
  // referência não pode subir com elas.
  #minAtual = Infinity;
  #minAnterior = 200;
  #periodoEm = 0;
  readonly #esperaChave = new Set<number>();
  #ultimoEnvio = 0;
  // Quadros mandados na janela atual, para medir o ritmo que o caminho está aguentando. É o
  // sinal que separa "a rede engasga" de "a rede não leva o vídeo": no 4G de banda média o
  // painel recebe 12 a 14 q/s por câmera; no de 1 Mbps, 2,4 a 3,3.
  #naJanela = 0;
  #janelaEm = 0;
  #taxa = 0;
  descartados = 0;

  /** O painel passou a ver estas câmeras, neste formato. H.264 começa em quadro-chave. */
  assiste(canais: Iterable<number>, h264: boolean, confirma = false): number[] {
    if (confirma && this.#rec === null) this.#rec = 0; // painel que confirma: vale desde já
    const mudou = h264 !== this.h264;
    if (mudou || this.#env === 0) this.#janela = h264 ? INICIAL_H264 : INICIAL;
    this.h264 = h264;
    const novo = new Set(canais);
    // Câmera que este painel já estava recebendo segue de onde está; só a que entrou agora
    // (ou todas, se o formato mudou) espera o próximo quadro-chave.
    for (const ch of this.#esperaChave) if (!novo.has(ch)) this.#esperaChave.delete(ch);
    const entraram: number[] = [];
    for (const ch of novo) if (mudou || !this.#vendo.has(ch)) entraram.push(ch);
    if (h264) for (const ch of entraram) this.#esperaChave.add(ch);
    else this.#esperaChave.clear();
    this.#vendo = novo;
    return entraram;
  }

  /** Esta câmera (H.264) ainda espera o 1º quadro-chave neste painel? (ponte do ao vivo) */
  aguardaChave(canal: number): boolean {
    return this.#esperaChave.has(canal);
  }

  /**
   * Quadro-chave guardado, mandado a quem acabou de entrar para já ter imagem. Conta como
   * vídeo em voo, mas a câmera continua esperando o próximo quadro-chave ao vivo (os pacotes
   * entre um e outro não foram mandados).
   */
  avulso(bytes: number, filaCheia: boolean, agora: number): boolean {
    if (filaCheia || this.cheio(bytes, agora)) return false;
    this.#conta(bytes, agora);
    return true;
  }

  /** `recebi` do painel: quantos quadros ele já recebeu nesta conexão. */
  recebeu(n: number, agora: number): void {
    if (!Number.isFinite(n) || n <= 0) return;
    n = Math.min(Math.floor(n), this.#env);
    if (n <= 0 || (this.#rec !== null && n <= this.#rec)) return;
    if (this.#env - n >= ANEL) {
      this.#bytesRec = this.#bytesEnv; // confirmação de algo já fora do anel: zera o em voo
      this.#rec = n;
      return;
    }
    const i = n & (ANEL - 1);
    const idaEVolta = agora - (this.#quando[i] ?? agora);
    if (agora - this.#periodoEm >= JANELA_BASE_MS) {
      if (this.#minAtual !== Infinity) {
        this.#minAnterior = Math.min(this.#minAtual, this.#minAnterior * SOBE + 20, BASE_MAX_MS);
      }
      this.#minAtual = Infinity;
      this.#periodoEm = agora;
    }
    if (idaEVolta < this.#minAtual) this.#minAtual = idaEVolta;
    const antes = this.#bytesRec;
    this.#bytesRec = this.#acum[i] ?? this.#bytesEnv;
    const confirmados = this.#bytesRec - antes;
    this.#rec = n;

    const alvo = this.h264 ? this.alvoH264 : ALVO_MS;
    const extra = idaEVolta - this.base; // quanto este quadro esperou em fila no caminho
    const emVoo = this.#bytesEnv - this.#bytesRec;
    if (extra > alvo) {
      if (n > this.#recupera) {
        const minima = this.h264 ? MINIMA_H264 : MINIMA;
        this.#janela = Math.max(minima, Math.min(this.#janela, emVoo) * ENCOLHE);
        this.#recupera = this.#env;
        this.#arranque = false;
      }
    } else if (extra >= alvo / 2) {
      this.#arranque = false; // a fila começou a aparecer: fim da partida
    } else if (this.#pico >= this.#janela / 2 && this.#janela < MAXIMA) {
      if (this.#arranque) {
        this.#janela += confirmados;
      } else if (agora - this.#cresceuEm >= CRESCE_CADA_MS) {
        this.#janela += Math.max(this.#janela * CRESCE, 16_000);
        this.#cresceuEm = agora;
      }
    }
    this.#pico = emVoo;
  }

  /** Para diagnóstico (ZELO_FLUXO_LOG=1): o estado em uma linha. */
  resumo(): string {
    const emVoo = this.#bytesEnv - this.#bytesRec;
    return (
      `${this.h264 ? "h264" : "jpeg"} mandados=${this.#env} confirmados=${this.#rec ?? "-"} ` +
      `emVoo=${Math.round(emVoo / 1000)}KB janela=${Math.round(this.#janela / 1000)}KB ` +
      `base=${Math.round(this.base)}ms descartados=${this.descartados}${this.#arranque ? " (partida)" : ""}`
    );
  }

  /** Quadros mandados a este painel (com `descartados`, dá a fração que a rede não levou). */
  get enviados(): number {
    return this.#env;
  }

  /** Ida e volta normal deste painel, em ms. */
  get base(): number {
    return Math.min(this.#minAtual, this.#minAnterior);
  }

  /** Vídeo mandado a este painel e ainda não confirmado, em bytes. */
  get emVoo(): number {
    return this.#rec === null ? 0 : this.#bytesEnv - this.#bytesRec;
  }

  /** Menor ida e volta do período atual (≤ 5 s), em ms; null sem medida ainda. */
  get idaEVoltaAgora(): number | null {
    return this.#minAtual === Infinity ? null : this.#minAtual;
  }

  /** Quanto pode estar em voo agora, em bytes. */
  get janela(): number {
    return this.#janela;
  }

  /** Mais este quadro e o caminho fica com vídeo demais parado? */
  cheio(bytes: number, agora: number): boolean {
    if (this.#rec === null) return false; // painel antigo: não confirma
    const emVoo = this.#bytesEnv - this.#bytesRec;
    if (emVoo <= 0) return false;
    if (agora - this.#ultimoEnvio >= SONDA_MS) return false; // sonda
    if (this.#env - this.#rec >= ANEL - 1) return true;
    return emVoo + bytes > this.#janela;
  }

  /**
   * Este quadro (de `bytes` bytes) vai a este painel? `filaCheia` = a fila do próprio Node
   * passou do limite. Quem chama só envia se a resposta for true (o envio fica contado aqui).
   */
  passa(canal: number, video: boolean, chave: boolean, bytes: number, filaCheia: boolean, agora: number): boolean {
    const lento = filaCheia || this.cheio(bytes, agora);
    if (video) {
      if (this.#esperaChave.has(canal)) {
        if (!chave || lento) return this.#fora();
        this.#esperaChave.delete(canal);
      } else if (lento) {
        this.#esperaChave.add(canal); // perdeu um do meio: volta no próximo quadro-chave
        return this.#fora();
      }
    } else if (lento) {
      return this.#fora();
    }
    this.#conta(bytes, agora);
    return true;
  }

  /** Quadros por segundo que este painel está recebendo (média da última janela de ~5 s). */
  taxa(agora: number): number {
    if (this.#janelaEm === 0) {
      // 1ª chamada: a janela começa AGORA. Sem isto o `dt` seria o tempo desde que o processo
      // subiu e o ritmo sairia perto de zero — o painel recém-aberto pareceria apertado.
      this.#janelaEm = agora;
      this.#naJanela = 0;
      return 0;
    }
    const dt = agora - this.#janelaEm;
    if (dt >= JANELA_BASE_MS) {
      this.#taxa = (this.#naJanela * 1000) / dt;
      this.#naJanela = 0;
      this.#janelaEm = agora;
    }
    return this.#taxa;
  }

  #conta(bytes: number, agora: number): void {
    this.#env++;
    this.#naJanela++;
    this.#bytesEnv += bytes;
    const emVoo = this.#bytesEnv - this.#bytesRec;
    if (emVoo > this.#pico) this.#pico = emVoo;
    const i = this.#env & (ANEL - 1);
    this.#quando[i] = agora;
    this.#acum[i] = this.#bytesEnv;
    this.#ultimoEnvio = agora;
  }

  #fora(): false {
    this.descartados++;
    return false;
  }
}
