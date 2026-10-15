/**
 * Local inteiro sem câmera (15/10): o escritório (DVR + Garagem + Recanto, todos atrás do PC de
 * lá no Tailscale) e a chácara (atrás da TV box) caem juntos quando o caminho até eles cai. Em
 * 15/10 os dois ficaram fora das 07:09 às 09:30 e só se soube abrindo o app.
 *
 * Usa só as fases que o detector já manda ("phase", por conexão aberta): nenhuma leitura nova.
 * Um local está FORA quando tem conexão aberta e nenhuma delas está "streaming". Sem conexão
 * aberta (ninguém detecta nem assiste ali) não se sabe nada: o estado fica como está.
 *
 *   ok ──(fora)──▶ caindo ──(foraMs sem voltar)──▶ FORA: avisa
 *   FORA ──(volta)──▶ voltando ──(voltaMs sem cair de novo)──▶ ok: avisa a volta
 *
 * As quedas curtas do Tailscale (5–8 s) morrem em "caindo" sem aviso. O "voltando" segura o
 * aviso de volta até ela se firmar: um caminho que pisca não vira "voltou / caiu / voltou".
 * Custo parado: zero (só reage a mensagem de fase); timer só enquanto algum local está mudando.
 */

export type Situacao = "online" | "offline" | "desconhecido";
type Estado = "ok" | "caindo" | "fora" | "voltando";

export interface MudancaLocal {
  local: string;
  fase: "fora" | "volta";
  desde: number; // quando o local ficou sem câmera (epoch ms)
  ate?: number; // quando voltou (só na volta)
  cameras: number[];
}

/** "Escritório=1,2,3,4,6,7;Chácara=5,8" → { Escritório: [1,2,3,4,6,7], Chácara: [5,8] }. */
export function lerLocais(v: string | undefined, canais: number): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const parte of (v ?? "").split(";")) {
    const i = parte.indexOf("=");
    if (i < 1) continue;
    const nome = parte.slice(0, i).trim();
    const cams = [...new Set(parte.slice(i + 1).split(",").map((x) => Number(x.trim())))].filter(
      (n) => Number.isInteger(n) && n >= 1 && n <= canais,
    );
    if (nome && cams.length) out[nome] = cams;
  }
  return out;
}

interface Local {
  cameras: Set<number>;
  estado: Estado;
  desde: number; // início da queda (caindo/fora/voltando)
  voltouEm: number;
  timer: ReturnType<typeof setTimeout> | null;
}

export class Locais {
  #locais = new Map<string, Local>();
  // "canal/stream" -> fase da conexão (só as abertas; "parado" sai)
  #conexoes = new Map<string, string>();

  constructor(
    locais: Record<string, number[]>,
    private readonly avisa: (m: MudancaLocal) => void,
    private readonly log: (m: string) => void,
    private readonly foraMs = 5 * 60_000,
    private readonly voltaMs = 60_000,
  ) {
    for (const [nome, cams] of Object.entries(locais))
      this.#locais.set(nome, { cameras: new Set(cams), estado: "ok", desde: 0, voltouEm: 0, timer: null });
  }

  get configurado(): boolean {
    return this.#locais.size > 0;
  }

  get nomes(): string[] {
    return [...this.#locais.keys()];
  }

  /** Fase de uma conexão de câmera, como veio do detector. */
  fase(channel: number, stream: string, fase: string): void {
    if (!this.#locais.size) return;
    const chave = `${channel}/${stream}`;
    if (fase === "parado") this.#conexoes.delete(chave);
    else this.#conexoes.set(chave, fase);
    for (const [nome, l] of this.#locais) if (l.cameras.has(channel)) this.#reage(nome, l);
  }

  situacao(nome: string): Situacao {
    const l = this.#locais.get(nome);
    if (!l) return "desconhecido";
    let aberta = false;
    for (const [chave, f] of this.#conexoes) {
      if (!l.cameras.has(Number(chave.slice(0, chave.indexOf("/"))))) continue;
      if (f === "streaming") return "online";
      aberta = true;
    }
    return aberta ? "offline" : "desconhecido";
  }

  /** Para a /saude: estado de cada local e desde quando está fora. */
  resumo(): Record<string, { estado: Estado; situacao: Situacao; fora_ha_s?: number }> {
    const agora = Date.now();
    return Object.fromEntries(
      [...this.#locais].map(([nome, l]) => [
        nome,
        {
          estado: l.estado,
          situacao: this.situacao(nome),
          ...(l.estado !== "ok" ? { fora_ha_s: Math.round((agora - l.desde) / 1000) } : {}),
        },
      ]),
    );
  }

  #reage(nome: string, l: Local): void {
    const s = this.situacao(nome);
    if (s === "desconhecido") {
      // Conexões fechadas de propósito (teto pausou, ninguém assiste): não é queda nem volta.
      // Uma queda ainda não confirmada perde a contagem; FORA espera a próxima notícia.
      if (l.estado === "caindo") this.#vai(l, "ok");
      return;
    }
    const agora = Date.now();
    switch (l.estado) {
      case "ok":
        if (s === "offline") {
          l.desde = agora;
          this.#vai(l, "caindo", this.foraMs, () => {
            this.#vai(l, "fora");
            this.log(`[local] ${nome}: sem câmera desde ${new Date(l.desde).toLocaleTimeString("pt-BR")}`);
            this.avisa({ local: nome, fase: "fora", desde: l.desde, cameras: [...l.cameras] });
          });
        }
        break;
      case "caindo":
        if (s === "online") this.#vai(l, "ok");
        break;
      case "fora":
        if (s === "online") {
          l.voltouEm = agora;
          this.#vai(l, "voltando", this.voltaMs, () => {
            this.#vai(l, "ok");
            this.log(`[local] ${nome}: voltou`);
            this.avisa({ local: nome, fase: "volta", desde: l.desde, ate: l.voltouEm, cameras: [...l.cameras] });
          });
        }
        break;
      case "voltando":
        if (s === "offline") this.#vai(l, "fora"); // piscou: segue fora, sem aviso
        break;
    }
  }

  #vai(l: Local, estado: Estado, ms?: number, fim?: () => void): void {
    if (l.timer) clearTimeout(l.timer);
    l.timer = null;
    l.estado = estado;
    if (ms !== undefined && fim) {
      l.timer = setTimeout(() => {
        l.timer = null;
        fim();
      }, ms);
      l.timer.unref?.();
    }
  }

  para(): void {
    for (const l of this.#locais.values()) this.#vai(l, l.estado);
  }
}
