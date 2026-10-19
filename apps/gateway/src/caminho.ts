/**
 * Caminho de cada painel até o gateway: decide quando sugerir o ao vivo econômico (H.264) e
 * quando devolver o normal (JPEG). O painel em "Automático" obedece.
 *
 * Por que aqui (13/10): o navegador do iPhone não diz se está no Wi-Fi ou nos dados móveis
 * (não tem `navigator.connection`), e a velocidade do celular não diz o que o caminho inteiro
 * leva — nos prints do usuário o 4G media 70 Mbps e o painel recebia 2–10 quadros/s: 7 câmeras
 * em JPEG pedem ~17 Mbps e o caminho levava ~5. O jeito é medir o caminho de verdade:
 *
 *  - PERDA: o controle de atraso (fluxo.ts) descartou muito vídeo normal deste painel — metade
 *    numa medida de 2,5 s, ou 30% em duas seguidas (antes eram duas de 5 s: 10 s de vídeo ruim
 *    antes de qualquer coisa acontecer). Vale até o caminho ficar "perto".
 *  - LONGE: a ida e volta do painel é de rede de fora (≥ 45 ms, a menor de três medidas): é
 *    sugerido logo ao conectar, antes de o vídeo começar. Entre 12 e 45 ms não se conclui nada
 *    (o 4G do usuário responde em ~22 ms pelo Tailscale): quem decide é a perda.
 *  - PERTO: a ida e volta é de rede local (< 12 ms): se o painel estava no econômico por
 *    sugestão, volta ao normal (o celular chegou em casa e a conexão sobreviveu à troca de rede).
 *
 * A ida e volta vem de pings do WebSocket (o navegador responde sozinho, sem JavaScript) ao
 * conectar e no pulso de 30 s, e das confirmações de quadro enquanto o vídeo corre.
 *
 * Medida "limpa" = feita sem vídeo deste painel no caminho. Com vídeo correndo, o ping e a
 * confirmação esperam na fila atrás dele: num caminho curto e carregado a ida e volta passa de
 * 45 ms sem o painel estar longe (visto em 13/10 no teste de 5 Mbps e 22 ms: saiu "longe").
 * Para dizer LONGE só valem medidas limpas — senão um Wi-Fi mediano em casa ficaria indo e
 * voltando entre os dois modos (o vídeo normal enche a fila -> "longe"; o econômico esvazia ->
 * "perto"). Para dizer PERTO qualquer medida curta serve: fila nenhuma encurta o caminho.
 */

export type Dica = "longe" | "perda" | "perto";

export const LONGE_MS = 45;
export const PERTO_MS = 12;
/** Fração de quadros descartados que conta como perda: forte (uma medida) e comum (duas). */
export const PERDA_FORTE = 0.5;

export class Caminho {
  /** O que este painel já ouviu: undefined = nada (segue o padrão dele). */
  dita: Dica | undefined;
  readonly #ultimas: number[] = [];
  #ruins = 0;
  #perdaPerto = false; // a perda foi medida com o painel já na rede local
  #curta = false; // já houve medida de rede local desde a última vez que o caminho foi "longe"
  readonly #longe: number;
  readonly #perto: number;
  readonly #perda: number;

  /** `longeMs` 0 = não olha a distância; `perda` 0 = não olha a perda. */
  constructor(longeMs = LONGE_MS, pertoMs = PERTO_MS, perda = 0.3) {
    this.#longe = longeMs;
    this.#perto = pertoMs;
    this.#perda = perda;
  }

  /** Menor das últimas medidas de ida e volta (ms); Infinity sem medida. */
  get idaEVolta(): number {
    return this.#ultimas.length ? Math.min(...this.#ultimas) : Infinity;
  }

  /** Uma ida e volta medida; `limpa` = sem vídeo deste painel no caminho. Devolve a dica a
   *  mandar ao painel, ou null. */
  amostra(ms: number, limpa = true): Dica | null {
    if (!Number.isFinite(ms) || ms < 0) return null;
    if (ms < this.#perto) this.#curta = true;
    // Perto: basta uma medida boa (o caminho curto existe). Dito também na 1ª vez: o painel
    // pode ter aberto no econômico por lembrar da rede lenta de minutos atrás.
    // Menos a perda medida já na rede local (Wi-Fi ruim em casa): essa a proximidade não desfaz,
    // senão o painel ficaria indo e voltando entre os dois modos.
    if (ms < this.#perto && this.dita !== "perto" && !(this.dita === "perda" && this.#perdaPerto)) {
      this.#ruins = 0;
      this.#ultimas.length = 0;
      this.#ultimas.push(ms);
      return (this.dita = "perto");
    }
    if (!limpa) return null;
    this.#ultimas.push(ms);
    if (this.#ultimas.length > 3) this.#ultimas.shift();
    const menor = this.idaEVolta;
    // Longe: as três últimas, todas de fora (um pico de atraso no Wi-Fi não conta).
    if (this.#longe > 0 && this.#ultimas.length === 3 && menor >= this.#longe && this.dita !== "longe" && this.dita !== "perda") {
      this.#curta = false;
      return (this.dita = "longe");
    }
    return null;
  }

  /** Fração do vídeo normal descartada na última medida (~2,5 s). Devolve "perda" ou null. */
  perdeu(fracao: number): Dica | null {
    if (this.#perda <= 0 || this.dita === "perda") return null;
    if (fracao < this.#perda) {
      this.#ruins = 0;
      return null;
    }
    this.#ruins++;
    if (fracao < PERDA_FORTE && this.#ruins < 2) return null;
    this.#perdaPerto = this.#curta;
    return (this.dita = "perda");
  }
}
