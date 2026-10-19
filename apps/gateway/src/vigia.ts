import type { Espiada } from "./alarme.js";

/**
 * Vigia do alarme: lê a central de tempos em tempos para o estado chegar sozinho aos
 * painéis (WebSocket) e ao celular (push), sem ninguém clicar em "atualizar" — é o único
 * jeito de saber que armaram ou desarmaram pelo teclado do local ou pelo app da Intelbras:
 * pelo Cloud a central só responde a pergunta, não avisa nada.
 *
 * Custo: um setTimeout e, a cada volta, um TCP curto com o Cloud (~0,2 s de espera, quase
 * nada de CPU; medido em docs/relatorio-2026-10-11.md). **Parada quando ninguém se
 * interessa** (`define(0)`): sem painel visível e sem aparelho que queira o aviso, não há
 * timer nenhum. Nunca duas leituras ao mesmo tempo: a volta seguinte só é marcada quando a
 * anterior termina. Falhou (internet fora, central desligada): espera o dobro a cada
 * falha, até ESPERA_MAX_MS, para não martelar o Cloud; central ocupada com outro aparelho
 * não conta como falha.
 */

const ESPERA_MAX_MS = 5 * 60_000;
const RESUMO_MS = 60 * 60_000;

export class Vigia {
  #intervalo = 0;
  #timer: NodeJS.Timeout | undefined;
  #lendo = false;
  #falhas = 0;
  #tentouEm = 0;
  #resumo = { desde: 0, leituras: 0, falhas: 0, ocupadas: 0, mudancas: 0, ms: 0 };

  constructor(
    private readonly espiar: () => Promise<Espiada>,
    /** Epoch ms da última leitura boa da central (de qualquer origem), ou null. */
    private readonly lidaEm: () => number | null,
    private readonly log: (m: string) => void,
    private readonly agora: () => number = Date.now,
  ) {
    this.#resumo.desde = this.agora();
  }

  get intervalo(): number {
    return this.#intervalo;
  }

  /** Intervalo entre leituras em ms; 0 = parada (sem timer). */
  define(ms: number): void {
    ms = Math.max(0, Math.round(ms));
    if (ms === this.#intervalo) return;
    this.#intervalo = ms;
    this.#falhas = 0;
    this.#marca();
  }

  parar(): void {
    this.define(0);
  }

  #marca(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (!this.#intervalo || this.#lendo) return; // lendo: a volta em curso marca a próxima
    const espera = Math.min(this.#intervalo * 2 ** this.#falhas, Math.max(ESPERA_MAX_MS, this.#intervalo));
    // Conta a partir da última leitura boa: painel que acabou de ler não lê de novo, e
    // quem volta depois de um tempo parado lê já.
    // Volta que não leu (central ocupada, comando em curso) também conta: sem isso a
    // seguinte sairia na hora, em laço.
    const idade = this.#falhas ? 0 : this.agora() - Math.max(this.lidaEm() ?? 0, this.#tentouEm);
    this.#timer = setTimeout(() => void this.#volta(), Math.max(0, espera - Math.max(0, idade)));
    this.#timer.unref(); // a vigia sozinha não segura o processo vivo
  }

  async #volta(): Promise<void> {
    this.#timer = undefined;
    if (!this.#intervalo || this.#lendo) return;
    this.#lendo = true;
    const t = this.agora();
    let r: Espiada = "falha";
    try {
      r = await this.espiar();
    } catch {
      /* espiar não lança; se lançar, conta como falha */
    }
    this.#lendo = false;
    this.#tentouEm = this.agora();
    const s = this.#resumo;
    if (r !== "pulou") {
      s.leituras++;
      s.ms += this.agora() - t;
    }
    if (r === "falha") s.falhas++;
    else if (r === "ocupada") s.ocupadas++;
    else if (r === "mudou") s.mudancas++;
    this.#falhas = r === "falha" ? Math.min(this.#falhas + 1, 10) : 0;
    if (this.agora() - s.desde >= RESUMO_MS && s.leituras) {
      this.log(
        `[alarme] vigia: ${s.leituras} leituras em ${Math.round((this.agora() - s.desde) / 60_000)} min ` +
          `(média ${Math.round(s.ms / s.leituras)} ms), ${s.falhas} sem resposta, ${s.ocupadas} com a central ocupada, ${s.mudancas} mudança(s)`,
      );
      this.#resumo = { desde: this.agora(), leituras: 0, falhas: 0, ocupadas: 0, mudancas: 0, ms: 0 };
    }
    this.#marca();
  }
}
