// Quem escolhe, por painel, quanto vídeo parado o ao vivo econômico tolera (19/10).
//
// A troca, medida na pilha com a rede de mentira (§16 do relatório de 18/10):
//   1500 ms  o engasgo da rádio — 400 ms a cada ~6 s no 4G de banda média — passa sem derrubar a
//            janela. Buracos de mais de 1 s 33 → 0 nos sete perfis, e os quadros/s SOBEM.
//    800 ms  menos vídeo na fila, menos atraso. Num caminho que já não leva o vídeo (4G de
//            1 Mbps: 2,6 q/s por câmera, buracos de 20 s) o 1500 dobra o atraso — mediana de 967
//            para 1.964 ms — sem dar um quadro a mais.
//
// O sinal que separa os dois casos é o RITMO que o painel está conseguindo: no 4G de banda média
// ele recebe 12 a 14 q/s por câmera; no de 1 Mbps, 2,4 a 3,3. Não há sobreposição, e é por painel,
// que é onde a diferença existe — o celular no 4G e o painel do PC no cabo não vivem a mesma rede.
//
// Histerese no mesmo molde do `detector/recursos.py`: desce rápido no aperto, sobe devagar na
// folga, para o alvo não ficar pulando a cada engasgo.
import { type AlvoEcon, type ModoRecursos } from "@zelo/protocol";

/** Abaixo disto, por câmera, o caminho não está levando o vídeo. */
const APERTO_QPS = 7;
/** Acima disto ele está levando (a faixa entre os dois é terra de ninguém: não mexe). */
const FOLGA_QPS = 9;
const DESCE_MS = 15_000; // aperto sustentado antes de baixar o alvo
const SOBE_MS = 45_000; // folga sustentada antes de voltar
/** Painel recém-aberto ainda não tem ritmo para julgar. */
const AQUECE_MS = 10_000;

export type Decisao = { alvo: AlvoEcon; motivo: string };

/**
 * Estado por painel. `decide` é chamado de tempos em tempos com o ritmo medido; devolve o alvo
 * que vale agora e por quê (o "porquê" vai para a tela, em português do usuário).
 */
export class AlvoPainel {
  #apertoDesde = 0;
  #folgaDesde = 0;
  #desceu = false; // já baixou por causa do caminho (e não por escolha do dono)
  readonly #em: number;

  constructor(agora: number) {
    this.#em = agora;
  }

  decide(modo: ModoRecursos, escolha: AlvoEcon, qpsPorCamera: number, agora: number): Decisao {
    if (modo === "manual") {
      this.#desceu = false;
      return { alvo: escolha, motivo: "escolha do dono" };
    }
    if (agora - this.#em < AQUECE_MS) {
      return { alvo: this.#desceu ? 800 : escolha, motivo: "escolha do dono" };
    }

    const aperto = qpsPorCamera > 0 && qpsPorCamera < APERTO_QPS;
    const folga = qpsPorCamera >= FOLGA_QPS;
    if (aperto) {
      this.#folgaDesde = 0;
      this.#apertoDesde ||= agora;
    } else if (folga) {
      this.#apertoDesde = 0;
      this.#folgaDesde ||= agora;
    } else {
      this.#apertoDesde = 0;
      this.#folgaDesde = 0;
    }

    const ritmo = `${qpsPorCamera.toFixed(1)} q/s por câmera`;
    if (this.#apertoDesde && agora - this.#apertoDesde >= DESCE_MS) {
      this.#desceu = true;
      return { alvo: 800, motivo: `o caminho não está levando o vídeo (${ritmo})` };
    }
    if (this.#desceu && this.#folgaDesde && agora - this.#folgaDesde >= SOBE_MS) {
      this.#desceu = false;
    }
    if (this.#desceu) return { alvo: 800, motivo: `o caminho não está levando o vídeo (${ritmo})` };

    // Híbrido parte da escolha do dono e só PROTEGE: nunca sobe o alvo por conta própria.
    // Automático busca o melhor dos dois: com o caminho levando o vídeo, 1500 tira as travadas.
    if (modo === "automatico" && escolha !== 1500 && this.#folgaDesde && agora - this.#folgaDesde >= SOBE_MS) {
      return { alvo: 1500, motivo: `o caminho está levando o vídeo (${ritmo})` };
    }
    return { alvo: escolha, motivo: "escolha do dono" };
  }
}
