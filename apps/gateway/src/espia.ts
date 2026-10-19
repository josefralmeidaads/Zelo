// Espião do ao vivo econômico: por câmera e por segundo, quanto tempo ela ficou SEM IMAGEM
// esperando quadro-chave e quantos quadros o controle de atraso recusou (19/10).
//
// Por que existe: medindo com a rede de mentira, o econômico congela 1,9 a 3,8 s **só** nos
// perfis de banda média. A hipótese era a armadilha do `fluxo.ts` — a câmera que perde um pacote
// entra em `esperaChave`, não mostra nada e não gasta byte, e o quadro-chave que a tiraria do
// escuro é o maior quadro chegando com a janela no menor. O simulador fiel
// (`test/buracos-lte.ts`) dá ZERO buraco nesses perfis, então a hipótese não está provada nem
// derrubada. Só um jeito resolve: olhar o gateway de verdade enquanto o buraco acontece.
//
// Custo quando desligado: **zero** — nada é criado e o `liga()` devolve `null`. Ligado, é um
// contador por câmera, uma amostra a cada AMOSTRA_MS e uma linha JSON por segundo.
// Nunca na produção: só com ZELO_FLUXO_DEBUG=1, que a pilha de teste passa.
import { appendFileSync } from "node:fs";

const AMOSTRA_MS = 50; // 20 amostras por segundo: buraco de 1 s aparece com 5% de erro
const DESPEJA_MS = 1000;

type Linha = { escuro_ms: number; neg_comum: number; neg_chave: number; passou: number };

export class Espia {
  readonly #porCam = new Map<number, Linha>();
  readonly #escuroDesde = new Map<number, number>();
  readonly #arquivo: string;
  readonly #timers: NodeJS.Timeout[] = [];
  #em = Date.now();

  private constructor(arquivo: string, aguarda: () => Map<number, boolean>) {
    this.#arquivo = arquivo;
    // Amostra quem está no escuro. É amostragem, não evento, de propósito: assim o espião não
    // entra no caminho do quadro, que é o que se quer medir sem perturbar.
    this.#timers.push(
      setInterval(() => {
        const agora = Date.now();
        for (const [ch, escuro] of aguarda()) {
          const desde = this.#escuroDesde.get(ch);
          if (escuro && desde === undefined) this.#escuroDesde.set(ch, agora);
          else if (!escuro && desde !== undefined) {
            this.#linha(ch).escuro_ms += agora - desde;
            this.#escuroDesde.delete(ch);
          }
        }
      }, AMOSTRA_MS),
    );
    this.#timers.push(setInterval(() => this.#despeja(), DESPEJA_MS));
    for (const t of this.#timers) t.unref();
  }

  /** Liga só com ZELO_FLUXO_DEBUG=1; sem isso devolve null e não custa nada. */
  static liga(aguarda: () => Map<number, boolean>): Espia | null {
    if (process.env.ZELO_FLUXO_DEBUG !== "1") return null;
    const arquivo = process.env.ZELO_FLUXO_DEBUG_SAIDA || "fluxo-espia.jsonl";
    console.log(`[espia] ligado, escrevendo em ${arquivo}`);
    return new Espia(arquivo, aguarda);
  }

  #linha(ch: number): Linha {
    let l = this.#porCam.get(ch);
    if (!l) this.#porCam.set(ch, (l = { escuro_ms: 0, neg_comum: 0, neg_chave: 0, passou: 0 }));
    return l;
  }

  /** Um quadro de vídeo desta câmera: passou ou foi recusado (e era quadro-chave?). */
  quadro(ch: number, chave: boolean, passou: boolean): void {
    const l = this.#linha(ch);
    if (passou) l.passou++;
    else if (chave) l.neg_chave++;
    else l.neg_comum++;
  }

  #despeja(): void {
    const agora = Date.now();
    // Quem ainda está no escuro fecha a conta neste segundo e recomeça no próximo.
    for (const [ch, desde] of this.#escuroDesde) {
      this.#linha(ch).escuro_ms += agora - Math.max(desde, this.#em);
    }
    const cams: Record<number, Linha> = {};
    let vale = false;
    for (const [ch, l] of this.#porCam) {
      cams[ch] = l;
      if (l.escuro_ms > 0 || l.neg_chave > 0 || l.neg_comum > 0) vale = true;
    }
    if (vale) {
      try {
        appendFileSync(this.#arquivo, JSON.stringify({ t: agora, de: this.#em, cams }) + "\n");
      } catch {
        /* medição: um erro de escrita não pode derrubar o gateway */
      }
    }
    this.#porCam.clear();
    this.#em = agora;
  }

  parar(): void {
    for (const t of this.#timers) clearInterval(t);
  }
}
