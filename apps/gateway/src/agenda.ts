import type { AgendaExecucao, AgendaItem, AgendaMsg } from "@zelo/protocol";

/**
 * Agenda do alarme: arma/desarma em dias e horário fixos, no fuso de Brasília/São Paulo.
 *
 * Custo zero parado: um único setTimeout até o próximo item (nada de checar a cada
 * minuto). Ao disparar, executa pela mesma rotina do botão (desarma antes de armar,
 * anula setor aberto) e reagenda. Se a máquina dormiu e o timer chegou atrasado mais
 * que TOLERANCIA_MS, não executa: armar/desarmar horas depois do combinado pode pegar
 * gente dentro; fica registrado como "perdida" para o painel mostrar.
 */

const TOLERANCIA_MS = 10 * 60_000;
// setTimeout aceita até ~24,8 dias; o próximo item está a no máximo 7 dias.
const MAX_TIMER_MS = 2 ** 31 - 1;

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function validaItens(lista: unknown): AgendaItem[] {
  if (!Array.isArray(lista)) return [];
  const out: AgendaItem[] = [];
  for (const x of lista.slice(0, 20)) {
    if (typeof x !== "object" || x === null) continue;
    const i = x as Partial<AgendaItem>;
    const dias = Array.isArray(i.dias)
      ? [...new Set(i.dias.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
      : [];
    if (!dias.length || typeof i.hora !== "string" || !HORA.test(i.hora)) continue;
    if (i.acao !== "armar" && i.acao !== "desarmar") continue;
    out.push({
      id: typeof i.id === "string" && i.id ? i.id.slice(0, 40) : Math.random().toString(36).slice(2, 10),
      dias,
      hora: i.hora,
      acao: i.acao,
      ativo: i.ativo !== false,
    });
  }
  return out;
}

// Fuso fixo de Brasília/São Paulo: a agenda não depende do fuso configurado no Windows.
export const FUSO = "America/Sao_Paulo";
const partes = new Intl.DateTimeFormat("en-US", {
  timeZone: FUSO,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  weekday: "short",
});
const DIAS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Data/hora de parede em São Paulo para um instante. */
export function emSaoPaulo(ms: number) {
  const p = Object.fromEntries(partes.formatToParts(ms).map((x) => [x.type, x.value]));
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora: Number(p.hour),
    minuto: Number(p.minute),
    semana: DIAS.indexOf(String(p.weekday)),
  };
}

/** Instante (epoch ms) de uma hora de parede em São Paulo. */
function deSaoPaulo(ano: number, mes: number, dia: number, h: number, m: number): number {
  const ingenuo = Date.UTC(ano, mes - 1, dia, h, m);
  // Desvio de SP nesse instante (hoje -3 h, sem horário de verão; calculado para não
  // quebrar se a regra mudar). Duas passadas acertam a virada de desvio.
  let t = ingenuo;
  for (let i = 0; i < 2; i++) {
    const s = emSaoPaulo(t);
    const visto = Date.UTC(s.ano, s.mes - 1, s.dia, s.hora, s.minuto);
    t = ingenuo - (visto - t);
  }
  return t;
}

/** Próxima vez (epoch ms) em que o item vale, estritamente depois de `agora`. */
export function proxima(item: AgendaItem, agora: number): number | null {
  if (!item.ativo || !item.dias.length) return null;
  const [h, m] = item.hora.split(":").map(Number);
  const hoje = emSaoPaulo(agora);
  for (let d = 0; d <= 7; d++) {
    // Meio-dia evita cair no dia errado ao somar dias perto da meia-noite.
    const dia = emSaoPaulo(deSaoPaulo(hoje.ano, hoje.mes, hoje.dia, 12, 0) + d * 86_400_000);
    const em = deSaoPaulo(dia.ano, dia.mes, dia.dia, h, m);
    if (em > agora && item.dias.includes(dia.semana)) return em;
  }
  return null;
}

export class Agenda {
  #itens: AgendaItem[] = [];
  #timer: NodeJS.Timeout | undefined;
  #proxima: { id: string; em: number } | null = null;
  #ultima: AgendaExecucao | null = null;

  constructor(
    private readonly executar: (acao: "armar" | "desarmar") => Promise<{ ok: boolean; falha: string | null }>,
    private readonly avisar: (msg: AgendaMsg) => void,
    private readonly log: (m: string) => void,
    private readonly agora: () => number = Date.now,
  ) {}

  get itens(): AgendaItem[] {
    return this.#itens;
  }

  msg(): AgendaMsg {
    return { type: "agenda", itens: this.#itens, proxima: this.#proxima, ultima: this.#ultima };
  }

  definir(itens: AgendaItem[]): void {
    this.#itens = itens;
    this.#agenda();
    this.avisar(this.msg());
  }

  parar(): void {
    clearTimeout(this.#timer);
  }

  #agenda(): void {
    clearTimeout(this.#timer);
    this.#proxima = null;
    const agora = this.agora();
    for (const i of this.#itens) {
      const em = proxima(i, agora);
      if (em !== null && (this.#proxima === null || em < this.#proxima.em)) this.#proxima = { id: i.id, em };
    }
    if (!this.#proxima) return;
    const alvo = this.#proxima;
    this.#timer = setTimeout(() => void this.#dispara(alvo), Math.min(alvo.em - agora, MAX_TIMER_MS));
    this.#timer.unref(); // a agenda sozinha não segura o processo vivo
  }

  async #dispara(alvo: { id: string; em: number }): Promise<void> {
    const agora = this.agora();
    if (agora < alvo.em - 1000) return this.#agenda(); // timer longo encurtado: reagenda
    const item = this.#itens.find((i) => i.id === alvo.id);
    if (!item) return this.#agenda();
    let res: { ok: boolean; falha: string | null };
    if (agora - alvo.em > TOLERANCIA_MS) {
      res = { ok: false, falha: `perdida: a máquina estava parada às ${item.hora}` };
    } else {
      this.log(`[agenda] ${item.acao} (${item.hora})`);
      res = await this.executar(item.acao).catch((e: unknown) => ({ ok: false, falha: String(e) }));
    }
    this.#ultima = { id: item.id, em: agora, acao: item.acao, ok: res.ok, falha: res.falha };
    this.log(`[agenda] ${item.acao} ${res.ok ? "ok" : `falhou: ${res.falha}`}`);
    this.#agenda();
    this.avisar(this.msg());
  }
}
