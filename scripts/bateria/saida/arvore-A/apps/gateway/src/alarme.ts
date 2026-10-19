/**
 * Alarme: central Intelbras (ANM 24 Net G2 do MR Despachante) pelo Cloud da
 * fabricante, protocolo ISECNet v1. Portado do ZELO_SECURITY_IA (branch
 * mr_despachante_teste_performance), onde o protocolo foi conferido contra esta
 * central em 2026-10-07 (estado lido em ~115 ms).
 *
 * Desempenho: sem conexão de pé. Cada conversa abre um TCP curto com o Cloud, fala e
 * fecha — o Cloud entrega a central a um aparelho por vez, e conexão esquecida aberta
 * deixaria o app do dono de fora. Conversas entram em fila. Este módulo não tem timer:
 * a consulta periódica (para o estado chegar sozinho ao painel) é da `vigia.ts`, que só
 * roda com alguém interessado e chama `espiar()`.
 *
 *     [nº de bytes] [0xE9] [0x21] [senha ASCII] [comando…] [0x21] [conferência]
 */
import { Socket } from "node:net";

// ── Quadros (sem rede) ─────────────────────────────────────────────────

/** Onde fica o Cloud. Só os testes trocam (central de mentira em 127.0.0.1). */
export interface Nuvem {
  host: string;
  porta: number;
}
const NUVEM: Nuvem = { host: "amt.intelbras.com.br", porta: 9015 };
const PRAZO_MS = 6_000;
const PRAZO_DA_VERSAO_MS = 500;
/** Quem pede, para o servidor: oito bytes fixos — "ZELO" e um número. */
const CLIENTE = [0x5a, 0x45, 0x4c, 0x4f, 0x00, 0x00, 0x00, 0x01];
const SOBRAS_TOLERADAS = 8;

const DELIM = 0x21;
const ISEC = 0xe9;
const CMD = { armar: 0x41, anular: 0x42, desarmar: 0x44, estado: 0x5a } as const;
const CONEXAO_ACEITA = new Set([0xfe, 0x45, 0x47, 0xe6]);
const CONEXAO_COM_VERSAO = 0xe6;
const CENTRAL_DESCONECTADA = 0xe4;
const CENTRAL_OCUPADA = 0xe8;
const ACEITO = 0xfe;

type MotivoDaRecusa = "senha_incorreta" | "setores_abertos" | "sem_permissao" | "sem_permissao_de_anular" | "outro";
const RECUSAS: Record<number, MotivoDaRecusa> = {
  0xe1: "senha_incorreta",
  0xe4: "setores_abertos",
  0xe6: "sem_permissao_de_anular",
  0xe7: "sem_permissao",
};
const FRASE_RECUSA: Record<MotivoDaRecusa, string> = {
  senha_incorreta: "A central recusou a senha do alarme (ALARME_SENHA no .env).",
  setores_abertos: "A central não armou: diz que há setor aberto. Confira portas e sensores.",
  sem_permissao: "A senha configurada não tem permissão para esse comando.",
  sem_permissao_de_anular: "Há setor aberto e a senha configurada não pode anular setor.",
  outro: "A central recusou o comando.",
};

type Motivo = "sem_resposta" | "central_desconectada" | "central_ocupada";
const FRASE_ALCANCE: Record<Motivo, string> = {
  sem_resposta: "A central de alarme não respondeu. Confira a internet desta máquina.",
  central_desconectada: "A central de alarme está fora do ar (não está ligada ao Cloud da Intelbras).",
  central_ocupada: "A central está ocupada com outro aparelho. Feche o app da Intelbras e tente de novo.",
};

class Recusa extends Error {
  constructor(readonly motivo: MotivoDaRecusa) {
    super(FRASE_RECUSA[motivo]);
  }
}
class ForaDeAlcance extends Error {
  constructor(readonly motivo: Motivo) {
    super(FRASE_ALCANCE[motivo]);
  }
}
class Prazo extends Error {}

const conferencia = (bytes: Iterable<number>) => {
  let x = 0;
  for (const b of bytes) x ^= b;
  return x ^ 0xff;
};
const comConferencia = (bytes: number[]) => Buffer.from([...bytes, conferencia(bytes)]);

function bytesDoMac(mac: string): number[] {
  const limpo = mac.trim().replace(/[:-]/g, "");
  if (!/^[0-9a-f]{12}$/i.test(limpo)) throw new Error("ALARME_MAC não é um MAC (12 dígitos hex).");
  return (limpo.match(/../g) ?? []).map((par) => Number.parseInt(par, 16));
}

function quadroDeComando(senha: string, comando: readonly number[]): Buffer {
  if (!/^\d{4,6}$/.test(senha)) throw new Error("ALARME_SENHA tem de ter de 4 a 6 dígitos.");
  const corpo = [ISEC, DELIM, ...Buffer.from(senha, "ascii"), ...comando, DELIM];
  return comConferencia([corpo.length, ...corpo]);
}

function pedidoDeConexao(mac: string, byte: number, canal: "ethernet" | "chip"): Buffer {
  const q = comConferencia([18, 0xe5, 5, ...CLIENTE, ...bytesDoMac(mac), 0, canal === "ethernet" ? 0x45 : 0x47]);
  return Buffer.from(q.map((v) => v ^ byte));
}

/** Setores por modelo: ANM 24 Net (0x24/0x25) 24; AMT 1000 Smart (0x36) 36; AMT 2018, 48. */
const bytesDeSetores = (modelo: number) => (modelo === 0x24 || modelo === 0x25 ? 3 : modelo === 0x36 ? 5 : 6);

function setoresDoMapa(mapa: Uint8Array): number[] {
  const out: number[] = [];
  mapa.forEach((byte, pos) => {
    for (let bit = 0; bit < 8; bit++) if (byte & (1 << bit)) out.push(pos * 8 + bit + 1);
  });
  return out;
}

function comandoDeAnular(modelo: number, setores: readonly number[]): number[] {
  const mapa = new Array<number>(bytesDeSetores(modelo)).fill(0);
  for (const s of setores) {
    const pos = Math.floor((s - 1) / 8);
    if (s >= 1 && mapa[pos] !== undefined) mapa[pos] |= 1 << ((s - 1) % 8);
  }
  return [CMD.anular, ...mapa];
}

interface Estado {
  armada: boolean;
  setoresAbertos: number[];
  setoresAnulados: number[];
  modelo: number;
}
type Resposta = { tipo: "aceito" } | { tipo: "recusado"; codigo: number } | { tipo: "estado"; estado: Estado } | { tipo: "alheio" } | { tipo: "invalido" };

function interpretar(q: Buffer): Resposta {
  const n = q[0];
  if (n === undefined || q.length < n + 2) return { tipo: "invalido" };
  const sem = q.subarray(0, n + 1);
  if (conferencia(sem) !== q[n + 1]) return { tipo: "invalido" };
  if (q[1] !== ISEC) return { tipo: "alheio" }; // sobra de outra conversa (app do dono)
  const c = sem.subarray(2);
  if (c.length === 1) return c[0] === ACEITO ? { tipo: "aceito" } : { tipo: "recusado", codigo: c[0] ?? 0 };
  const particoes = c[21];
  const central = c[22];
  const modelo = c[18];
  if (particoes === undefined || central === undefined || modelo === undefined) return { tipo: "invalido" };
  const b = bytesDeSetores(modelo);
  return {
    tipo: "estado",
    estado: {
      modelo,
      setoresAbertos: setoresDoMapa(c.subarray(0, b)),
      setoresAnulados: setoresDoMapa(c.subarray(12, 12 + b)),
      // ANM 24 Net G2: acende o bit das partições (0x03 armada); AMT 2018: o da central.
      armada: (central & 0b1000) !== 0 || (particoes & 0x0f) !== 0,
    },
  };
}

// ── Linha: o socket com leitura por quantidade de bytes ────────────────

class Linha {
  #chegou = Buffer.alloc(0);
  #fim: Error | undefined;
  #espera: { n: number; ok: (b: Buffer) => void; erro: (e: Error) => void; t: NodeJS.Timeout } | undefined;

  private constructor(private readonly s: Socket) {
    s.on("data", (d: Buffer) => {
      this.#chegou = Buffer.concat([this.#chegou, d]);
      this.#servir();
    });
    const acabar = (e: Error) => {
      this.#fim ??= e;
      this.#servir();
    };
    s.on("error", acabar);
    s.on("close", () => acabar(new Error("a conexão com o Cloud fechou")));
  }

  static abrir(nuvem: Nuvem): Promise<Linha> {
    return new Promise((pronta, falhar) => {
      const s = new Socket();
      s.setNoDelay(true); // quadros pequenos: sem esperar o Nagle
      const t = setTimeout(() => {
        s.destroy();
        falhar(new Prazo());
      }, PRAZO_MS);
      s.once("error", (e) => {
        clearTimeout(t);
        falhar(e);
      });
      s.once("connect", () => {
        clearTimeout(t);
        s.removeAllListeners("error");
        pronta(new Linha(s));
      });
      s.connect(nuvem.porta, nuvem.host);
    });
  }

  enviar(b: Buffer) {
    this.s.write(b);
  }

  ler(n: number, prazo = PRAZO_MS): Promise<Buffer> {
    return new Promise((ok, erro) => {
      const t = setTimeout(() => {
        this.#espera = undefined;
        erro(new Prazo());
      }, prazo);
      this.#espera = { n, ok, erro, t };
      this.#servir();
    });
  }

  async lerQuadro(): Promise<Buffer> {
    const p = await this.ler(1);
    return Buffer.concat([p, await this.ler((p[0] ?? 0) + 1)]);
  }

  fechar() {
    this.s.destroy();
  }

  #servir() {
    const e = this.#espera;
    if (!e) return;
    if (this.#chegou.length >= e.n) {
      const b = this.#chegou.subarray(0, e.n);
      this.#chegou = this.#chegou.subarray(e.n);
      this.#espera = undefined;
      clearTimeout(e.t);
      e.ok(b);
    } else if (this.#fim) {
      this.#espera = undefined;
      clearTimeout(e.t);
      e.erro(this.#fim);
    }
  }
}

// ── A conversa com a central ───────────────────────────────────────────

interface Conversa {
  ler(): Promise<Estado>;
  armar(): Promise<void>;
  desarmar(): Promise<void>;
  anular(setores: readonly number[]): Promise<void>;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const juntar = (a: readonly number[], b: readonly number[]) => [...new Set([...a, ...b])].sort((x, y) => x - y);

class Central {
  #fila: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly mac: string,
    private readonly senha: string,
    private readonly log: (m: string) => void,
    private readonly nuvem: Nuvem,
  ) {
    bytesDoMac(mac); // valida no boot, não no clique
    quadroDeComando(senha, [CMD.estado]);
  }

  conversar<T>(fn: (c: Conversa) => Promise<T>): Promise<T> {
    const vez = this.#fila.then(() => this.#conversar(fn));
    this.#fila = vez.catch(() => undefined);
    return vez;
  }

  async #conversar<T>(fn: (c: Conversa) => Promise<T>): Promise<T> {
    let linha: Linha | undefined;
    try {
      linha = await Linha.abrir(this.nuvem);
      await this.#pedirACentral(linha);
      const l = linha;
      let modelo: number | undefined;
      const ler = async () => {
        const e = await this.#ler(l);
        modelo = e.modelo;
        return e;
      };
      return await fn({
        ler,
        armar: () => this.#comandar(l, [CMD.armar]),
        desarmar: () => this.#comandar(l, [CMD.desarmar]),
        anular: async (setores) => {
          if (modelo === undefined) await ler();
          await this.#comandar(l, comandoDeAnular(modelo ?? 0, setores));
        },
      });
    } catch (e) {
      if (e instanceof ForaDeAlcance || e instanceof Recusa) throw e;
      if (e instanceof Prazo || (e instanceof Error && ("code" in e || e.message.includes("Cloud")))) {
        throw new ForaDeAlcance("sem_resposta");
      }
      throw e;
    } finally {
      linha?.fechar();
    }
  }

  async #pedirACentral(l: Linha) {
    l.enviar(comConferencia([0x01, 0xfb])); // pede o byte que embaralha o pedido
    const byte = (await l.lerQuadro())[1] ?? 0;
    for (const canal of ["ethernet", "chip"] as const) {
      l.enviar(pedidoDeConexao(this.mac, byte, canal));
      const cod = (await l.ler(1))[0] ?? 0;
      if (CONEXAO_ACEITA.has(cod)) {
        if (cod === CONEXAO_COM_VERSAO) await l.ler(3, PRAZO_DA_VERSAO_MS).catch(() => undefined);
        return;
      }
      if (cod === CENTRAL_OCUPADA) throw new ForaDeAlcance("central_ocupada");
      if (cod !== CENTRAL_DESCONECTADA) {
        this.log(`alarme: o Cloud respondeu 0x${cod.toString(16)} ao pedido da central`);
        throw new ForaDeAlcance("sem_resposta");
      }
      // desconectada por este canal: pode estar no chip
    }
    throw new ForaDeAlcance("central_desconectada");
  }

  async #ler(l: Linha): Promise<Estado> {
    l.enviar(quadroDeComando(this.senha, [CMD.estado]));
    for (let sobras = 0; ; sobras++) {
      const r = interpretar(await l.lerQuadro());
      if ((r.tipo === "aceito" || r.tipo === "alheio") && sobras < SOBRAS_TOLERADAS) continue;
      if (r.tipo === "recusado") throw this.#recusa(r.codigo);
      if (r.tipo !== "estado") throw new ForaDeAlcance("sem_resposta");
      return r.estado;
    }
  }

  async #comandar(l: Linha, comando: readonly number[]) {
    // Só os bytes do comando no registro: a senha fica no quadro.
    this.log(`alarme: comando ${Buffer.from(comando).toString("hex")}`);
    l.enviar(quadroDeComando(this.senha, comando));
    for (let s = 0; s <= SOBRAS_TOLERADAS; s++) {
      let q: Buffer;
      try {
        q = await l.lerQuadro();
      } catch (e) {
        if (e instanceof Prazo) return; // calada não é recusa: a leitura seguinte decide
        throw e;
      }
      const r = interpretar(q);
      if (r.tipo === "recusado") throw this.#recusa(r.codigo);
      if (r.tipo !== "alheio") return;
    }
  }

  #recusa(codigo: number) {
    this.log(`alarme: a central recusou com 0x${codigo.toString(16)}`);
    return new Recusa(RECUSAS[codigo] ?? "outro");
  }
}

// ── Comandos com confirmação pela central ──────────────────────────────

const LEITURAS = 8; // confirmação: até ~8 s
const INTERVALO_MS = 1_000;
const TENTATIVAS_DE_ARMAR = 4;
const RESPIRO_MS = 300; // sensor de presença pisca: o setor aparece aberto ~2 s a cada ~10
const LEITURAS_DE_VIGIA = 20;
/** Cache da leitura: dois painéis abrindo juntos não leem a central duas vezes. */
const CACHE_MS = 20_000;
/** Vigia: só diz "sem resposta" depois de tantas leituras seguidas falhando (uma falha
 * isolada do Cloud não pisca aviso no painel). */
const FALHAS_PARA_AVISAR = 3;
/** Vigia sem mudança: os painéis recebem a hora da leitura no máximo uma vez por minuto. */
const HORA_DA_LEITURA_MS = 60_000;

export type Espiada = "ok" | "mudou" | "ocupada" | "falha" | "pulou";

export interface EstadoDoAlarme {
  situacao: "armado" | "desarmado" | null;
  aguardando: "ler" | "armar" | "desarmar" | null;
  falha: string | null;
  lidaEm: number | null;
  setoresAnulados: number[];
}

export class Alarme {
  readonly #central: Central;
  #estado: EstadoDoAlarme = { situacao: null, aguardando: null, falha: null, lidaEm: null, setoresAnulados: [] };

  #falhasSeguidas = 0;
  #avisadoEm = 0;

  constructor(
    mac: string,
    senha: string,
    private readonly avisar: (e: EstadoDoAlarme) => void,
    private readonly log: (m: string) => void,
    nuvem: Nuvem = NUVEM,
  ) {
    this.#central = new Central(mac, senha, log, nuvem);
  }

  get estado(): EstadoDoAlarme {
    return this.#estado;
  }

  #muda(parcial: Partial<EstadoDoAlarme>) {
    this.#estado = { ...this.#estado, ...parcial };
    this.#avisadoEm = Date.now();
    this.avisar(this.#estado);
  }

  /**
   * Leitura da vigia: igual a `atualizar`, mas calada. Não põe "lendo…" no painel e só
   * avisa quando o estado muda (armaram no teclado do local, no app da Intelbras…), quando
   * uma falha aparece ou some, ou uma vez por minuto para a hora da leitura. Central
   * ocupada com outro aparelho não é falha: a volta seguinte lê.
   */
  async espiar(): Promise<Espiada> {
    if (this.#estado.aguardando) return "pulou";
    let e: Estado;
    try {
      e = await this.#central.conversar((c) => c.ler());
    } catch (err) {
      if (err instanceof ForaDeAlcance && err.motivo === "central_ocupada") return "ocupada";
      if (++this.#falhasSeguidas === FALHAS_PARA_AVISAR && !this.#estado.aguardando) {
        this.log(`alarme: a vigia não consegue ler a central — ${(err as Error).message}`);
        this.#muda({ falha: (err as Error).message });
      }
      return "falha";
    }
    if (this.#falhasSeguidas >= FALHAS_PARA_AVISAR) this.log("alarme: a vigia voltou a ler a central");
    this.#falhasSeguidas = 0;
    if (this.#estado.aguardando) return "pulou"; // entrou um comando no meio: ele decide
    const novo = this.#confirmado(e);
    const antes = this.#estado;
    const mudou =
      antes.situacao !== novo.situacao ||
      antes.falha !== null ||
      antes.setoresAnulados.join() !== (novo.setoresAnulados ?? []).join();
    if (mudou || Date.now() - this.#avisadoEm >= HORA_DA_LEITURA_MS) {
      if (mudou && antes.situacao && antes.situacao !== novo.situacao) {
        this.log(`alarme: ${novo.situacao} fora do painel (visto pela vigia)`);
      }
      this.#muda({ ...novo, falha: null });
    } else {
      this.#estado = { ...antes, ...novo }; // só a hora da leitura; ninguém precisa saber já
    }
    return mudou ? "mudou" : "ok";
  }

  /** Lê a central se a última leitura tem mais de `idadeMs`. Comando em curso: não lê. */
  async atualizar(idadeMs = CACHE_MS) {
    if (this.#estado.aguardando) return;
    if (this.#estado.lidaEm && Date.now() - this.#estado.lidaEm < idadeMs) return;
    this.#muda({ aguardando: "ler", falha: null });
    try {
      const e = await this.#central.conversar((c) => c.ler());
      this.#muda({ ...this.#confirmado(e), aguardando: null });
    } catch (err) {
      this.#muda({ aguardando: null, falha: (err as Error).message });
    }
  }

  async executar(pedido: "armar" | "desarmar") {
    if (this.#estado.aguardando === "armar" || this.#estado.aguardando === "desarmar") return;
    this.#muda({ aguardando: pedido, falha: null });
    const quer = pedido === "armar";
    try {
      const final = await this.#central.conversar(async (c) => {
        const antes = await c.ler();
        let anulados: number[] = [];
        let recusa: Recusa | undefined;
        if (quer) {
          if (antes.armada) return { ...antes, setoresAnulados: antes.setoresAnulados };
          // Bug do projeto anterior: ARMAR direto era recusado ("setores abertos")
          // e DESARMAR antes resolvia. Com a central desarmada, desarmar limpa esse
          // estado e não piora nada: se o armar falhar, ela segue desarmada.
          await c.desarmar().catch((e) => {
            if (!(e instanceof Recusa)) throw e;
          });
          await esperar(RESPIRO_MS);
          anulados = await this.#armarForcado(c, await c.ler());
        } else {
          await c.desarmar().catch((e) => {
            if (!(e instanceof Recusa)) throw e;
            recusa = e; // recusa a desarme que já valia não é falha: decide a leitura
          });
        }
        for (let i = 0; i < LEITURAS; i++) {
          if (i > 0) await esperar(INTERVALO_MS);
          const agora = await c.ler();
          if (agora.armada === quer) {
            return { ...agora, setoresAnulados: quer ? juntar(agora.setoresAnulados, anulados) : agora.setoresAnulados };
          }
          if (recusa) throw recusa;
        }
        throw new Error(`A central não confirmou: o comando de ${pedido} não mudou o estado dela.`);
      });
      this.#muda({ ...this.#confirmado(final), aguardando: null });
      this.log(`alarme: ${final.armada ? "armado" : "desarmado"} pelo painel`);
    } catch (err) {
      this.#muda({ aguardando: null, falha: (err as Error).message });
      this.log(`alarme: "${pedido}" não deu certo — ${(err as Error).message}`);
    }
  }

  #confirmado(e: Estado): Partial<EstadoDoAlarme> {
    return {
      situacao: e.armada ? "armado" : "desarmado",
      lidaEm: Date.now(),
      setoresAnulados: e.armada ? e.setoresAnulados : [],
    };
  }

  /** Arma; recusado por setor aberto, anula os abertos e tenta de novo. Não armou: desfaz a anulação. */
  async #armarForcado(c: Conversa, antes: Estado): Promise<number[]> {
    const jaAnulados = antes.setoresAnulados;
    let abertos = antes.setoresAbertos;
    let anulou = false;
    try {
      for (let tentativa = 1; ; tentativa++) {
        try {
          if (abertos.length > 0) {
            await c.anular(juntar(jaAnulados, abertos));
            anulou = true;
            await esperar(RESPIRO_MS);
          }
          await c.armar();
          return abertos;
        } catch (e) {
          if (!(e instanceof Recusa)) throw e;
          const insistir = e.motivo === "setores_abertos" && tentativa < TENTATIVAS_DE_ARMAR;
          const vistos = await this.#vigiar(c, abertos, insistir);
          if (vistos === "armada") return abertos;
          if (!insistir) throw e;
          abertos = vistos;
        }
      }
    } catch (e) {
      if (anulou) await c.anular(jaAnulados).catch(() => undefined);
      throw e;
    }
  }

  async #vigiar(c: Conversa, conhecidos: number[], insistir: boolean): Promise<number[] | "armada"> {
    for (let i = 0; i < (insistir ? LEITURAS_DE_VIGIA : 1); i++) {
      await esperar(RESPIRO_MS);
      const lido = await c.ler();
      if (lido.armada) return "armada";
      const vistos = juntar(conhecidos, lido.setoresAbertos);
      if (vistos.length > conhecidos.length) return vistos;
    }
    return conhecidos;
  }
}

/** O alarme do .env, ou `undefined` (sem MAC/senha ou valor inválido: o Zelo segue sem alarme). */
export function alarmeDoAmbiente(
  mac: string | undefined,
  senha: string | undefined,
  avisar: (e: EstadoDoAlarme) => void,
  log: (m: string) => void,
  nuvem?: Nuvem,
): Alarme | undefined {
  if (!mac?.trim() || !senha?.trim()) return undefined;
  try {
    return new Alarme(mac.trim(), senha.trim(), avisar, log, nuvem);
  } catch (e) {
    log(`alarme desligado: ${(e as Error).message}`);
    return undefined;
  }
}
