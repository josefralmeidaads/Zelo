import type { VisitaMsg } from "@zelo/protocol";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Push } from "./push.js";

/**
 * Avisos no celular, de pessoas e/ou veículos: só com o alarme ARMADO e só no que foi
 * marcado em cada câmera.
 *
 * Uma visita = uma notificação. Ao entrar: "Pessoa em Canal 1 · 18:42" + foto (Android;
 * no iPhone o Safari não mostra imagem em web push, a foto abre ao tocar). Ao sair, a
 * MESMA notificação (mesma tag) é trocada em silêncio por "… · ficou 3 min": informa sem
 * apitar de novo. Custo parado: zero (só reage a mensagem do detector).
 */

const FUSO = "America/Sao_Paulo";
const MAX_FOTOS = 200; // fotos de eventos guardadas (~40 KB cada); as mais velhas saem
export const ID_VISITA = /^\d{1,2}-[pv]-\d{10,14}$/;

const NOMES: Record<string, [string, string]> = {
  PESSOA: ["pessoa", "pessoas"],
  CARRO: ["carro", "carros"],
  MOTO: ["moto", "motos"],
};

/** "1 pessoa", "2 pessoas", "1 carro, 1 moto". */
export function resumo(contagem: Record<string, number> | undefined, grupo: VisitaMsg["grupo"]): string {
  const partes = Object.entries(contagem ?? {})
    .filter(([c, n]) => NOMES[c] && n > 0)
    .map(([c, n]) => `${n} ${NOMES[c][n > 1 ? 1 : 0]}`);
  return partes.join(", ") || (grupo === "pessoas" ? "1 pessoa" : "1 veículo");
}

const hora = (ms: number) =>
  new Date(ms).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });

function duracao(s: number): string {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min${s % 60 ? ` ${s % 60} s` : ""}` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export class Avisos {
  // visita -> título/corpo já avisados (para a saída trocar a mesma notificação)
  #avisadas = new Map<string, { titulo: string; corpo: string }>();

  constructor(
    private readonly push: Push,
    private readonly dir: string,
    private readonly nome: (ch: number) => string,
    // true = pode avisar agora (alarme armado). Consulta a central só quando há visita.
    private readonly armado: () => Promise<boolean>,
    // Câmera marcada "Sempre": avisa mesmo com o alarme desarmado (nem consulta a central).
    private readonly sempre: (ch: number) => boolean,
    private readonly log: (m: string) => void,
  ) {}

  async recebe(m: VisitaMsg): Promise<void> {
    if (!ID_VISITA.test(m.visita)) return;
    if (m.fase === "entrou") {
      if (!this.push.aparelhos || !(this.sempre(m.channel) || (await this.armado()))) return;
      const temFoto = Boolean(m.jpeg);
      if (temFoto) this.#guardaFoto(m.visita, m.jpeg as string);
      const titulo = `${m.grupo === "pessoas" ? "Pessoa" : "Veículo"} em ${this.nome(m.channel)}`;
      const corpo = `${resumo(m.contagem, m.grupo)} · ${hora(m.ts)}`;
      this.#avisadas.set(m.visita, { titulo, corpo });
      if (this.#avisadas.size > 100) this.#avisadas.delete(this.#avisadas.keys().next().value as string);
      this.log(`[avisos] ${titulo} (${corpo})`);
      await this.push.envia({
        titulo,
        corpo,
        tag: m.visita,
        imagem: temFoto ? `/eventos/${m.visita}.jpg` : undefined,
        url: `/?vista=camera&cam=${m.channel}&evento=${m.visita}`,
      });
    } else {
      const antes = this.#avisadas.get(m.visita);
      if (!antes) return; // a entrada não foi avisada (alarme desarmado): saída também não
      await this.push.envia({
        titulo: antes.titulo,
        corpo: `${antes.corpo} · ficou ${duracao(m.duracaoS ?? 0)}`,
        tag: m.visita,
        silencioso: true, // troca a notificação sem apitar de novo
        imagem: `/eventos/${m.visita}.jpg`,
        url: `/?vista=camera&cam=${m.channel}&evento=${m.visita}`,
      });
    }
  }

  async teste(endpoint: string): Promise<void> {
    await this.push.envia(
      { titulo: "Zelo: avisos ativos", corpo: `Este aparelho recebe os avisos · ${hora(Date.now())}`, tag: "teste", url: "/" },
      endpoint,
    );
  }

  #guardaFoto(visita: string, jpeg: string): void {
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(join(this.dir, `${visita}.jpg`), Buffer.from(jpeg, "base64"));
      const nomes = readdirSync(this.dir).filter((x) => x.endsWith(".jpg"));
      if (nomes.length > MAX_FOTOS) {
        // nome = "<câmera>-<p|v>-<epoch ms>.jpg": ordena pelo instante e apaga as mais velhas
        const ms = (x: string) => Number(x.slice(x.lastIndexOf("-") + 1, -4));
        const porTempo = nomes.sort((a, b) => ms(a) - ms(b));
        for (const velho of porTempo.slice(0, nomes.length - MAX_FOTOS)) rmSync(join(this.dir, velho), { force: true });
      }
    } catch (e) {
      this.log(`[avisos] não salvou a foto: ${String(e)}`);
    }
  }
}
