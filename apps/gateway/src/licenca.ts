import type { EstadoLicenca, LicencaMsg, RecursoLicenca } from "@zelo/protocol";
import { type KeyObject, createPublicKey, sign, verify } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { appendFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Licença de uso do Zelo (assinatura mensal). Política completa: docs/licenciamento.md.
 *
 * - O arquivo da licença é assinado com Ed25519 (node:crypto = OpenSSL) no PC do dono
 *   (tools/licenca-admin). Aqui só existe a chave PÚBLICA: a verificação é 100% local.
 * - Fica FORA do caminho crítico: nada aqui roda por quadro, por inferência ou por aviso. O
 *   gateway pergunta `permite()` (um `includes` numa lista de no máximo 2 itens) e a consulta à
 *   rede é um timer de 24 h (60 s só enquanto há renovação pendente), com cache em disco.
 * - Sem internet não é inadimplência: vale a última licença válida guardada, e quem cruza o fim
 *   da tolerância sem conseguir consultar ganha mais `semRedeDias`.
 * - O que pode ser suspenso é uma lista FECHADA (SUSPENSIVEIS). Vídeo nesta máquina, detecção,
 *   zonas, alarme e aviso de local sem câmera nunca são — nem que a licença peça.
 *
 * Este arquivo não tem import relativo de propósito: os testes e a ferramenta do dono o importam
 * direto (node --experimental-transform-types).
 */

export const FORMATO = 1;
/** Prefixo assinado junto (separa esta assinatura de qualquer outro uso da mesma chave). */
const DOMINIO = "zelo-licenca-v1\n";
const DIA = 86_400_000;
const MAX_BYTES = 16 * 1024; // um arquivo de licença tem ~1 KB
export const SUSPENSIVEIS: readonly RecursoLicenca[] = ["video_remoto", "avisos_objeto", "fotos_remotas", "ajustes"];

/** Uma etapa da suspensão: N dias depois do vencimento, estes recursos ficam indisponíveis
 *  (acumulando com as etapas anteriores). */
export interface Etapa {
  dias: number;
  suspende: string[];
}
/** Padrão (escolhido pelo dono em 15/10): tolerância de 7 dias com tudo funcionando; no 8º dia o
 *  ao vivo no celular; no 16º os avisos de pessoa/veículo e as fotos/histórico no celular; no 31º os
 *  ajustes do sistema. */
export const ETAPAS_PADRAO: Etapa[] = [
  { dias: 7, suspende: ["video_remoto"] },
  { dias: 15, suspende: ["avisos_objeto", "fotos_remotas"] },
  { dias: 30, suspende: ["ajustes"] },
];
const MAX_ETAPAS = 6;

export interface Politica {
  avisoDias: number; // "próxima do vencimento" começa N dias antes
  toleranciaDias: number; // depois do vencimento, tudo funciona por N dias
  semRedeDias: number; // a mais, se no fim da tolerância a consulta estiver falhando
  avisosPorDia: number; // avisos comerciais no celular por dia (0 = nenhum)
}
export const POLITICA_PADRAO: Politica = { avisoDias: 7, toleranciaDias: 7, semRedeDias: 3, avisosPorDia: 1 };

/** O que vai assinado. `cliente` é pseudônimo (o nome fica só no cadastro do dono). */
export interface DadosLicenca {
  formato: 1;
  id: string; // único por emissão
  instalacao: string;
  cliente: string;
  emitidaEm: string; // ISO 8601
  validaAte: string; // ISO 8601
  plano: string;
  recursos: string[]; // funcionalidades contratadas (informativo; o que vale é `suspensao`)
  politica: Politica;
  suspensao: string[]; // tudo o que o contrato pode suspender (revogação; licença sem etapas: depois da tolerância)
  etapas?: Etapa[]; // suspensão por etapas (dias depois do vencimento); ausente = uma etapa só
  contato: string;
  maquina?: string; // nome do computador, se o dono o fixou (com o cliente sabendo)
  revogada?: boolean;
  motivo?: string;
}

export interface ArquivoLicenca {
  formato: 1;
  dados: string; // base64url do JSON de DadosLicenca
  assinatura: string; // base64url, Ed25519 sobre DOMINIO + dados
}

// ── Formato ──────────────────────────────────────────────────────────

export function chavePublica(b64: string): KeyObject {
  return createPublicKey({ key: Buffer.from(b64, "base64"), format: "der", type: "spki" });
}

export function assina(dados: DadosLicenca, privada: KeyObject): ArquivoLicenca {
  const b64 = Buffer.from(JSON.stringify(dados)).toString("base64url");
  const assinatura = sign(null, Buffer.from(DOMINIO + b64), privada).toString("base64url");
  return { formato: FORMATO, dados: b64, assinatura };
}

const ehTexto = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const ehData = (v: unknown): v is string => ehTexto(v, 40) && Number.isFinite(Date.parse(v));
const ehNum = (v: unknown, max: number): v is number => typeof v === "number" && v >= 0 && v <= max;

function validaDados(d: Partial<DadosLicenca>): string | null {
  if (d.formato !== FORMATO) return "formato desconhecido";
  if (!ehTexto(d.id, 80) || !ehTexto(d.instalacao, 80) || !ehTexto(d.cliente, 80)) return "identificadores";
  if (!ehData(d.emitidaEm) || !ehData(d.validaAte)) return "datas";
  if (!ehTexto(d.plano, 40) || !ehTexto(d.contato, 200)) return "plano/contato";
  if (!Array.isArray(d.recursos) || !Array.isArray(d.suspensao)) return "listas";
  const p = d.politica;
  if (!p || !ehNum(p.avisoDias, 60) || !ehNum(p.toleranciaDias, 60) || !ehNum(p.semRedeDias, 30) || !ehNum(p.avisosPorDia, 3))
    return "política";
  if (d.maquina !== undefined && !ehTexto(d.maquina, 64)) return "máquina";
  if (
    d.etapas !== undefined &&
    (!Array.isArray(d.etapas) ||
      d.etapas.length > MAX_ETAPAS ||
      !d.etapas.every((e) => e && ehNum(e.dias, 365) && Array.isArray(e.suspende) && e.suspende.every((x) => typeof x === "string")))
  )
    return "etapas";
  return null;
}

export type Conferida = { ok: true; lic: DadosLicenca } | { ok: false; motivo: string };

/** Confere assinatura, formato e destino. Nada aqui confia no conteúdo antes da assinatura. */
export function confere(texto: string, chave: KeyObject, instalacao: string, maquina?: string): Conferida {
  if (texto.length > MAX_BYTES) return { ok: false, motivo: "arquivo grande demais" };
  let a: Partial<ArquivoLicenca>;
  try {
    a = JSON.parse(texto) as Partial<ArquivoLicenca>;
  } catch {
    return { ok: false, motivo: "arquivo corrompido" };
  }
  if (a?.formato !== FORMATO || typeof a.dados !== "string" || typeof a.assinatura !== "string")
    return { ok: false, motivo: "arquivo corrompido" };
  let assinada = false;
  try {
    assinada = verify(null, Buffer.from(DOMINIO + a.dados), chave, Buffer.from(a.assinatura, "base64url"));
  } catch {
    assinada = false;
  }
  if (!assinada) return { ok: false, motivo: "assinatura inválida" };
  let d: Partial<DadosLicenca>;
  try {
    d = JSON.parse(Buffer.from(a.dados, "base64url").toString("utf8")) as Partial<DadosLicenca>;
  } catch {
    return { ok: false, motivo: "dados ilegíveis" };
  }
  const erro = validaDados(d);
  if (erro) return { ok: false, motivo: `dados inválidos (${erro})` };
  const lic = d as DadosLicenca;
  if (lic.instalacao !== instalacao) return { ok: false, motivo: "licença de outra instalação" };
  if (lic.maquina && maquina && lic.maquina.toLowerCase() !== maquina.toLowerCase())
    return { ok: false, motivo: `licença de outro computador (${lic.maquina})` };
  return { ok: true, lic };
}

// ── Máquina de estados (pura: mesmo tempo e mesma licença = mesma resposta) ──────────

export interface Avaliacao {
  estado: Exclude<EstadoLicenca, "desligada">;
  suspensos: RecursoLicenca[];
  validaAte?: number;
  toleranciaAte?: number; // fim da tolerância (1ª etapa)
  dias?: number;
  proximaEtapa?: { em: number; suspende: RecursoLicenca[] }; // o que sai a seguir, e quando
}

const validos = (lista: string[]): RecursoLicenca[] => SUSPENSIVEIS.filter((r) => lista.includes(r));

/** Etapas em ordem, só com o que pode ser suspenso; licença sem etapas = uma etapa no fim da
 *  tolerância com a lista `suspensao` (formato do 1º dia). */
export function etapasDe(lic: DadosLicenca | null): { dias: number; suspende: RecursoLicenca[] }[] {
  const brutas = !lic ? ETAPAS_PADRAO : (lic.etapas ?? [{ dias: lic.politica.toleranciaDias, suspende: lic.suspensao }]);
  return brutas
    .map((e) => ({ dias: e.dias, suspende: validos(e.suspende) }))
    .filter((e) => e.suspende.length)
    .sort((a, b) => a.dias - b.dias);
}

/**
 * @param semRede a consulta está falhando agora: cada etapa espera `semRedeDias` a mais
 * @param primeiraVez quando esta instalação ligou o licenciamento (sem licença, conta como vencida
 *        nesse dia e segue as etapas padrão: 7 dias com tudo funcionando)
 */
export function avalia(lic: DadosLicenca | null, agora: number, primeiraVez: number, semRede: boolean): Avaliacao {
  const etapas = etapasDe(lic);
  const fim = lic ? Date.parse(lic.validaAte) : primeiraVez;
  const extra = semRede ? (lic?.politica.semRedeDias ?? POLITICA_PADRAO.semRedeDias) : 0;
  const quando = (e: { dias: number }) => fim + (e.dias + extra) * DIA;
  const tolerancia = etapas.length ? quando(etapas[0]) : Infinity;
  const base = lic ? { validaAte: fim, dias: Math.floor((fim - agora) / DIA) } : {};
  if (lic?.revogada) {
    // revogação: tudo o que o contrato prevê, de uma vez
    const todos = validos([...lic.suspensao, ...etapas.flatMap((e) => e.suspende)]);
    return { ...base, estado: "suspensa", suspensos: todos };
  }
  if (lic && agora < fim - lic.politica.avisoDias * DIA) return { ...base, estado: "ativa", suspensos: [] };
  if (lic && agora < fim) return { ...base, estado: "proxima", suspensos: [], ...proxima(etapas, quando, []) };
  const passadas = etapas.filter((e) => agora >= quando(e));
  const suspensos = validos(passadas.flatMap((e) => e.suspende));
  const comum = { ...base, toleranciaAte: tolerancia, ...proxima(etapas, quando, suspensos, agora) };
  if (!passadas.length) return { ...comum, estado: lic ? "tolerancia" : "sem_licenca", suspensos: [] };
  return { ...comum, estado: "suspensa", suspensos };
}

function proxima(
  etapas: { dias: number; suspende: RecursoLicenca[] }[],
  quando: (e: { dias: number }) => number,
  ja: RecursoLicenca[],
  agora = -Infinity,
): { proximaEtapa?: Avaliacao["proximaEtapa"] } {
  for (const e of etapas) {
    const novos = e.suspende.filter((r) => !ja.includes(r));
    if (quando(e) > agora && novos.length) return { proximaEtapa: { em: quando(e), suspende: novos } };
  }
  return {};
}

const NOME_RECURSO: Record<RecursoLicenca, string> = {
  video_remoto: "o vídeo ao vivo no celular",
  avisos_objeto: "os avisos de pessoa/veículo no celular",
  fotos_remotas: "as fotos e o histórico no celular",
  ajustes: "as mudanças de ajustes",
};
const lista = (rs: RecursoLicenca[]) => {
  const n = rs.map((r) => NOME_RECURSO[r]);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n.at(-1)}` : (n[0] ?? "");
};
const data = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function mensagem(a: Avaliacao, contato?: string): string {
  const fale = contato ? ` Para regularizar: ${contato}.` : "";
  const preservado = " Câmeras neste computador, detecção, zonas e alarme continuam funcionando.";
  const depois = a.proximaEtapa
    ? ` Em ${data(a.proximaEtapa.em)}, a licença ${a.estado === "suspensa" ? "também " : ""}suspende ${lista(a.proximaEtapa.suspende)}.`
    : "";
  switch (a.estado) {
    case "ativa":
      return `Licença ativa até ${data(a.validaAte as number)}.`;
    case "proxima":
      return `A licença vence em ${data(a.validaAte as number)}.${fale}`;
    case "tolerancia":
      return `Licença vencida em ${data(a.validaAte as number)}. Tudo continua funcionando por enquanto.${depois}${fale}`;
    case "sem_licenca":
      return `Instalação ainda sem licença. Tudo funciona por enquanto.${depois}${fale}`;
    case "suspensa": {
      const o = lista(a.suspensos);
      return `${o ? `Suspenso por falta de pagamento: ${o}.` : "Licença suspensa."}${depois}${preservado}${fale}`;
    }
  }
}

// ── Licença desta instalação: cache, relógio e consulta agendada ──────────────────

export interface Resposta {
  status: number; // 200, 304, 404… (0 = sem resposta)
  texto?: string;
  etag?: string;
  data?: number; // cabeçalho Date do servidor (epoch ms): corrige um relógio que pulou para a frente
}
export type Busca = (url: string, etag?: string) => Promise<Resposta>;

/** fetch com prazo, tamanho limitado e ETag (a consulta repetida vira um 304 de poucos bytes). */
export const buscaHttp: Busca = async (url, etag) => {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    headers: { ...(etag ? { "if-none-match": etag } : {}), "cache-control": "no-cache" },
    redirect: "follow",
  });
  const data = Date.parse(r.headers.get("date") ?? "") || undefined;
  if (r.status !== 200) {
    await r.body?.cancel();
    return { status: r.status, data };
  }
  const tam = Number(r.headers.get("content-length") ?? 0);
  if (tam > MAX_BYTES) {
    await r.body?.cancel();
    return { status: 413 };
  }
  const texto = await r.text();
  return { status: 200, texto: texto.slice(0, MAX_BYTES + 1), etag: r.headers.get("etag") ?? undefined, data };
};

interface Guardado {
  primeiraVez: number;
  maiorVisto: number; // maior hora já vista (relógio que volta no tempo não volta a licença)
  etag?: string;
  ultimoAvisoEm?: number;
  verificadaEm?: number;
  falhaDesde?: number;
}

export interface OpcoesLicenca {
  url: string;
  instalacao: string;
  maquina?: string;
  chave: KeyObject;
  dir: string; // pasta própria (.zelo-licenca), fora do git
  log: (m: string) => void;
  aoMudar: (m: LicencaMsg) => void; // estado, suspensão ou renovação mudou
  aoAvisar?: (titulo: string, corpo: string) => void; // aviso comercial (no máx. avisosPorDia)
  agora?: () => number;
  busca?: Busca;
  consultaS?: number; // consulta normal (24 h)
  pendenteS?: number; // com renovação pendente (proxima/tolerancia/suspensa/sem licença)
  inicioS?: number; // 1ª consulta depois de subir: o painel e as câmeras sobem antes
}

const RELOGIO_FOLGA_MS = 3600_000; // relógio atrás disto da maior hora vista = atrasado
const SALVA_RELOGIO_MS = 10 * 60_000;
const MANUAL_MIN_MS = 10_000;
const PENDENTES: EstadoLicenca[] = ["proxima", "tolerancia", "suspensa", "sem_licenca"];

export class Licenca {
  #o: Required<Omit<OpcoesLicenca, "aoAvisar" | "maquina">> & Pick<OpcoesLicenca, "aoAvisar" | "maquina">;
  #lic: DadosLicenca | null = null;
  #g: Guardado;
  #av: Avaliacao;
  #msgAnt = "";
  #escrita: Promise<void> = Promise.resolve(); // gravações em fila, fora do laço de eventos
  #timer: ReturnType<typeof setTimeout> | undefined;
  #relogio: ReturnType<typeof setInterval> | undefined;
  #consultando: Promise<void> | null = null;
  #falhas = 0;
  #manualEm = 0;
  #salvoRelogioEm = 0;
  #renovadaEm: number | undefined;
  #relogioAtrasado = false;

  constructor(o: OpcoesLicenca) {
    this.#o = {
      agora: Date.now,
      busca: buscaHttp,
      consultaS: 86_400,
      pendenteS: 60,
      inicioS: 30,
      ...o,
    };
    mkdirSync(o.dir, { recursive: true });
    const agora = this.#o.agora();
    this.#g = this.#le<Guardado>("estado.json") ?? { primeiraVez: agora, maiorVisto: agora };
    if (!Number.isFinite(this.#g.primeiraVez)) this.#g.primeiraVez = agora;
    if (!Number.isFinite(this.#g.maiorVisto)) this.#g.maiorVisto = agora;
    // Licença guardada: conferida de novo (o arquivo pode ter sido trocado à mão).
    const texto = this.#leTexto("licenca.json");
    if (texto) {
      const c = confere(texto, o.chave, o.instalacao, o.maquina);
      if (c.ok) this.#lic = c.lic;
      else this.#audita(`licença guardada recusada: ${c.motivo}`);
    }
    this.#av = this.#avalia();
    this.#msgAnt = this.#chaveMsg();
    this.#salva();
  }

  /** Começa os timers (todos unref: não seguram o processo). */
  inicia(): void {
    this.#o.log(`[licença] ${this.#av.estado}${this.#lic ? ` até ${this.#lic.validaAte.slice(0, 10)}` : ""}; consulta em ${this.#o.inicioS} s (${this.#mascara()})`);
    this.#agenda(this.#o.inicioS * 1000);
    // Reavalia pela data a cada hora (vencer não depende de consulta) e confere o aviso do dia.
    this.#relogio = setInterval(() => this.#reavalia(), 3600_000);
    this.#relogio.unref?.();
  }

  parar(): void {
    clearTimeout(this.#timer);
    clearInterval(this.#relogio);
  }

  get estado(): EstadoLicenca {
    return this.#av.estado;
  }

  /** Caminho de cada aviso/assistir: só olha a lista em memória. */
  permite(r: RecursoLicenca): boolean {
    return !this.#av.suspensos.includes(r);
  }

  msg(): LicencaMsg {
    const a = this.#av;
    return {
      type: "licenca",
      estado: a.estado,
      mensagem: mensagem(a, this.#lic?.contato),
      ...(this.#lic ? { plano: this.#lic.plano, contato: this.#lic.contato } : {}),
      ...(a.validaAte !== undefined ? { validaAte: a.validaAte } : {}),
      ...(a.toleranciaAte !== undefined ? { toleranciaAte: a.toleranciaAte } : {}),
      ...(a.dias !== undefined ? { dias: a.dias } : {}),
      ...(a.proximaEtapa ? { proximaEtapa: a.proximaEtapa } : {}),
      suspensos: a.suspensos,
      instalacao: this.#o.instalacao,
      ...(this.#g.verificadaEm ? { verificadaEm: this.#g.verificadaEm } : {}),
      semConexao: this.#g.falhaDesde !== undefined,
      ...(this.#relogioAtrasado ? { relogioAtrasado: true } : {}),
      ...(this.#renovadaEm ? { renovadaEm: this.#renovadaEm } : {}),
    };
  }

  /** Botão "verificar agora" (no máximo uma a cada 10 s). Devolve quando a consulta termina. */
  async verificar(): Promise<void> {
    const agora = this.#o.agora();
    if (agora - this.#manualEm < MANUAL_MIN_MS) return this.#consultando ?? undefined;
    this.#manualEm = agora;
    this.#falhas = 0;
    await this.consulta();
  }

  /** Uma consulta ao canal de distribuição (nunca duas ao mesmo tempo). */
  consulta(): Promise<void> {
    if (!this.#consultando) {
      clearTimeout(this.#timer);
      this.#consultando = this.#consulta().then(() => this.#escrita).finally(() => {
        this.#consultando = null;
        this.#agenda(this.#proxima());
      });
    }
    return this.#consultando;
  }

  async #consulta(): Promise<void> {
    let r: Resposta;
    try {
      r = await this.#o.busca(this.#o.url, this.#lic ? this.#g.etag : undefined);
    } catch (e) {
      r = { status: 0, texto: (e as Error).message };
    }
    const agora = this.#o.agora();
    // Hora do servidor: um relógio que pulou para a frente (e voltou) não deixa a maior hora vista
    // presa no futuro. Só baixa até a hora do servidor; nunca abaixo dela.
    if (r.data && r.status > 0 && this.#g.maiorVisto > r.data + RELOGIO_FOLGA_MS) this.#g.maiorVisto = r.data;
    if (r.status === 304 && this.#lic) return this.#ok(agora, "sem mudança");
    if (r.status !== 200 || r.texto === undefined) return this.#falha(agora, r.status ? `HTTP ${r.status}` : `sem resposta (${String(r.texto ?? "").slice(0, 80)})`);
    const c = confere(r.texto, this.#o.chave, this.#o.instalacao, this.#o.maquina);
    if (!c.ok) {
      // Arquivo errado/adulterado não derruba a licença boa que já existe: só é anotado.
      this.#audita(`licença baixada recusada: ${c.motivo}`);
      return this.#falha(agora, `licença recusada (${c.motivo})`);
    }
    const nova = c.lic;
    const velha = this.#lic;
    // Repetição de uma licença mais velha (cache de CDN, arquivo antigo) não volta no tempo.
    if (velha && Date.parse(nova.emitidaEm) < Date.parse(velha.emitidaEm)) {
      this.#audita(`licença mais velha ignorada (${nova.id})`);
      return this.#ok(agora, "versão mais velha ignorada");
    }
    if (!velha || nova.id !== velha.id) {
      this.#gravaTexto("licenca.json", r.texto);
      this.#lic = nova;
      const renovou = velha && Date.parse(nova.validaAte) > Date.parse(velha.validaAte) && !nova.revogada;
      if (renovou && this.#av.estado !== "ativa") this.#renovadaEm = agora;
      this.#audita(`licença ${nova.id} aceita: ${nova.plano}, até ${nova.validaAte}${nova.revogada ? ", REVOGADA" : ""}${renovou ? " (renovação)" : ""}`);
    }
    this.#g.etag = r.etag;
    return this.#ok(agora, "ok");
  }

  #ok(agora: number, _o: string): void {
    this.#falhas = 0;
    this.#g.verificadaEm = agora;
    const voltou = this.#g.falhaDesde !== undefined;
    if (voltou) this.#o.log(`[licença] consulta voltou a responder`);
    this.#g.falhaDesde = undefined;
    this.#reavalia();
    // a consulta repetida (304) só vai ao disco quando algo mudou ou de 10 em 10 min
    if (voltou || this.#etagSalva !== this.#g.etag || agora - this.#salvoRelogioEm > SALVA_RELOGIO_MS) this.#salva();
  }

  #falha(agora: number, porque: string): void {
    this.#falhas++;
    const nova = this.#g.falhaDesde === undefined;
    if (nova) this.#g.falhaDesde = agora;
    // Só a 1ª falha e depois uma a cada 8 vão ao registro (sem internet não vira enxurrada).
    if (this.#falhas === 1 || this.#falhas % 8 === 0)
      this.#o.log(`[licença] consulta falhou (${porque}); vale a última licença válida (${this.#falhas}ª falha seguida)`);
    this.#reavalia();
    if (nova) this.#salva();
  }

  /** Espera até a próxima consulta: 24 h; 60 s com renovação pendente; falha = recuo exponencial
   *  (60 s, 2, 4… até 1 h) com sorteio de ±20% para várias instalações não baterem juntas. */
  #proxima(): number {
    const base = (PENDENTES.includes(this.#av.estado) ? this.#o.pendenteS : this.#o.consultaS) * 1000;
    const ms = this.#falhas ? Math.min(Math.max(this.#o.pendenteS * 1000, 60_000 * 2 ** (this.#falhas - 1)), 3600_000) : base;
    return ms * (0.8 + Math.random() * 0.4);
  }

  #agenda(ms: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.consulta(), ms);
    this.#timer.unref?.();
  }

  #agoraEfetivo(): number {
    const a = this.#o.agora();
    const emitida = this.#lic ? Date.parse(this.#lic.emitidaEm) : 0;
    const piso = Math.max(this.#g.maiorVisto, emitida);
    const atrasado = a < piso - RELOGIO_FOLGA_MS;
    if (atrasado !== this.#relogioAtrasado) {
      this.#relogioAtrasado = atrasado;
      if (atrasado) this.#audita(`relógio do computador atrás da maior hora já vista (${new Date(piso).toISOString()}): vale a maior`);
    }
    if (atrasado) return piso;
    if (a > this.#g.maiorVisto) this.#g.maiorVisto = a;
    return Math.max(a, emitida);
  }

  #avalia(): Avaliacao {
    return avalia(this.#lic, this.#agoraEfetivo(), this.#g.primeiraVez, this.#g.falhaDesde !== undefined);
  }

  #reavalia(): void {
    const antes = this.#av;
    this.#av = this.#avalia();
    if (antes.estado !== this.#av.estado || antes.suspensos.join() !== this.#av.suspensos.join()) {
      this.#audita(`estado ${antes.estado} -> ${this.#av.estado}${this.#av.suspensos.length ? ` (suspenso: ${this.#av.suspensos.join(", ")})` : ""}`);
      // Saiu da renovação pendente: a próxima consulta volta ao ritmo de 24 h.
      if (!this.#consultando) this.#agenda(this.#proxima());
    }
    // Só a "última verificação" mudou: não reenvia a todos os painéis (a cada 60 s com renovação
    // pendente); quem pede "verificar agora" recebe a mensagem nova direto.
    const m = this.#chaveMsg();
    if (m !== this.#msgAnt) {
      this.#msgAnt = m;
      this.#o.aoMudar(this.msg());
    }
    if (this.#o.agora() - this.#salvoRelogioEm > SALVA_RELOGIO_MS) this.#salva();
    this.#avisoDoDia();
  }

  /** No máximo `avisosPorDia` avisos comerciais por dia, entre 9 h e 20 h de Brasília, só na
   *  tolerância e na suspensão (e sem licença nos últimos 3 dias de carência). */
  #avisoDoDia(): void {
    const a = this.#av;
    const por = this.#lic?.politica.avisosPorDia ?? 1;
    if (!this.#o.aoAvisar || por <= 0) return;
    const agora = this.#o.agora();
    const quer =
      a.estado === "tolerancia" ||
      a.estado === "suspensa" ||
      (a.estado === "sem_licenca" && (a.toleranciaAte ?? Infinity) - agora < 3 * DIA);
    if (!quer || agora - (this.#g.ultimoAvisoEm ?? 0) < DIA / por - 3600_000) return;
    const h = Number(new Date(agora).toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }));
    if (h < 9 || h >= 20) return;
    this.#g.ultimoAvisoEm = agora;
    this.#salva();
    const titulo = a.estado === "suspensa" ? "Zelo: recursos suspensos" : "Zelo: mensalidade em aberto";
    this.#audita(`aviso comercial enviado (${a.estado})`);
    this.#o.aoAvisar(titulo, mensagem(a, this.#lic?.contato));
  }

  #chaveMsg(): string {
    const { verificadaEm: _v, ...resto } = this.msg();
    return JSON.stringify(resto);
  }

  // ── disco: gravação atômica (arquivo temporário + rename), assíncrona e em fila: a consulta
  // nunca segura o laço de eventos do gateway esperando o disco ──
  #le<T>(nome: string): T | null {
    try {
      return JSON.parse(readFileSync(join(this.#o.dir, nome), "utf8")) as T;
    } catch {
      return null;
    }
  }
  #leTexto(nome: string): string | null {
    try {
      return readFileSync(join(this.#o.dir, nome), "utf8");
    } catch {
      return null;
    }
  }
  #gravaTexto(nome: string, texto: string): void {
    const tmp = join(this.#o.dir, `${nome}.tmp`);
    this.#escrita = this.#escrita
      .then(() => writeFile(tmp, texto))
      .then(() => rename(tmp, join(this.#o.dir, nome)))
      .catch((e: Error) => this.#o.log(`[licença] não gravou ${nome}: ${e.message}`));
  }
  #etagSalva: string | undefined;
  #salva(): void {
    this.#salvoRelogioEm = this.#o.agora();
    this.#etagSalva = this.#g.etag;
    this.#gravaTexto("estado.json", JSON.stringify(this.#g));
  }
  /** Para testes e para sair limpo: espera as gravações pendentes. */
  gravado(): Promise<void> {
    return this.#escrita;
  }
  /** Registro de auditoria (sem segredo: o endereço da licença sai mascarado). */
  #audita(m: string): void {
    this.#o.log(`[licença] ${m}`);
    const linha = `${new Date(this.#o.agora()).toISOString()} ${m}\n`;
    // disco cheio: o registro do gateway já tem a linha
    this.#escrita = this.#escrita.then(() => appendFile(join(this.#o.dir, "auditoria.log"), linha)).catch(() => {});
  }
  #mascara(): string {
    try {
      const u = new URL(this.#o.url);
      const fim = u.pathname.split("/").pop() ?? "";
      return `${u.host}/…/${fim.slice(0, 4)}…`;
    } catch {
      return "endereço inválido";
    }
  }
}
