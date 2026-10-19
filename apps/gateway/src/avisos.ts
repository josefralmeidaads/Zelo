import type { AlertaMsg, VisitaMsg, ZonaEventoMsg } from "@zelo/protocol";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFile, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MudancaLocal } from "./locais.js";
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
export const ID_VISITA = /^\d{1,2}-[pvaic]-\d{10,14}$/;

const NOMES: Record<string, [string, string]> = {
  PESSOA: ["pessoa", "pessoas"],
  CARRO: ["carro", "carros"],
  MOTO: ["moto", "motos"],
  CAMINHAO: ["caminhão", "caminhões"],
  CARRETA: ["carreta", "carretas"],
  CACHORRO: ["cachorro", "cachorros"],
};
type Grupo = VisitaMsg["grupo"];
const LETRA_GRUPO: Record<string, Grupo> = { p: "pessoas", v: "veiculos", a: "animais" };
const TITULO: Record<Grupo, [string, string, string]> = {
  pessoas: ["Pessoa", "Pessoa saiu", "1 pessoa"],
  veiculos: ["Veículo", "Veículo saiu", "1 veículo"],
  animais: ["Cachorro", "Cachorro saiu", "1 cachorro"],
};

/** "1 pessoa", "2 pessoas", "1 carro, 1 moto". */
export function resumo(contagem: Record<string, number> | undefined, grupo: VisitaMsg["grupo"]): string {
  const partes = Object.entries(contagem ?? {})
    .filter(([c, n]) => NOMES[c] && n > 0)
    .map(([c, n]) => `${n} ${NOMES[c][n > 1 ? 1 : 0]}`);
  return partes.join(", ") || TITULO[grupo][2];
}

const hora = (ms: number) =>
  new Date(ms).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });

export function duracao(s: number): string {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min${s % 60 ? ` ${s % 60} s` : ""}` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export class Avisos {
  // visita -> título/corpo já avisados (para a saída trocar a mesma notificação)
  #avisadas = new Map<string, { titulo: string; corpo: string; saiu: string }>();
  // Fotos guardadas, da mais velha à mais nova. Lida do disco uma vez; depois só a lista em
  // memória (listar a pasta a cada foto custava ~3 ms por aviso, medido).
  #fotos: string[] | null = null;

  // Caixa de cada aviso recente (pessoa/veículo), para o "não é pessoa/veículo" do painel
  // achar o lugar a ignorar. Guardada em disco: o toque pode vir horas depois, com o gateway
  // já reiniciado. Um arquivo pequeno, reescrito a cada aviso (fora do caminho do envio).
  #caixas = new Map<string, number[][]>();
  #caixasCarregadas = false;

  #arquivoCaixas(): string {
    return join(this.dir, "caixas.json");
  }

  #carregaCaixas(): void {
    if (this.#caixasCarregadas) return;
    this.#caixasCarregadas = true;
    try {
      mkdirSync(this.dir, { recursive: true });
      const lido = JSON.parse(readFileSync(this.#arquivoCaixas(), "utf8")) as Record<string, number[][]>;
      for (const [k, v] of Object.entries(lido)) if (ID_VISITA.test(k) && Array.isArray(v)) this.#caixas.set(k, v);
    } catch {
      // primeiro uso ou arquivo ilegível: começa vazio
    }
  }

  #guardaCaixas(visita: string, caixas: number[][]): void {
    this.#carregaCaixas();
    this.#caixas.set(visita, caixas);
    while (this.#caixas.size > 300) this.#caixas.delete(this.#caixas.keys().next().value as string);
    writeFile(this.#arquivoCaixas(), JSON.stringify(Object.fromEntries(this.#caixas)), () => {});
  }

  /** Caixas do aviso (câmera, grupo e onde estavam), ou null se o gateway não as tem mais. */
  caixasDe(visita: string): { channel: number; grupo: Grupo; caixas: number[][] } | null {
    this.#carregaCaixas();
    const m = /^(\d{1,2})-([pva])-\d+$/.exec(visita);
    const caixas = this.#caixas.get(visita);
    if (!m || !caixas?.length) return null;
    return { channel: Number(m[1]), grupo: LETRA_GRUPO[m[2]], caixas };
  }

  constructor(
    private readonly push: Push,
    private readonly dir: string,
    private readonly nome: (ch: number) => string,
    // true = pode avisar agora (alarme armado). Consulta a central só quando há visita.
    private readonly armado: () => Promise<boolean>,
    // Câmera marcada "Sempre": avisa mesmo com o alarme desarmado (nem consulta a central).
    private readonly sempre: (ch: number) => boolean,
    private readonly log: (m: string) => void,
    // Zonas desta câmera avisam no celular (escolha do painel). O teste do botão avisa sempre.
    private readonly zonaAvisa: (ch: number) => boolean = () => true,
    // Perfil: o que fazer quando a visita acaba (troca silenciosa, aviso com som ou nada).
    private readonly saida: () => "silenciosa" | "som" | "nenhuma" = () => "silenciosa",
    // Licença (licenca.ts): false só se o contrato suspende os avisos de pessoa/veículo/cachorro
    // e a mensalidade passou da tolerância. Zonas, alarme e local sem câmera não passam por aqui.
    private readonly objeto: () => boolean = () => true,
  ) {}

  #suspensoEm = 0;

  async recebe(m: VisitaMsg): Promise<void> {
    if (!ID_VISITA.test(m.visita)) return;
    if (m.fase === "entrou") {
      if (!this.push.aparelhos) return;
      if (!this.objeto()) {
        // uma linha a cada 10 min no registro, não uma por visita
        if (m.ts - this.#suspensoEm > 600_000) {
          this.#suspensoEm = m.ts;
          this.log(`[licença] aviso de ${m.grupo} em ${this.nome(m.channel)} não enviado: avisos suspensos pela licença`);
        }
        return;
      }
      if (!(this.sempre(m.channel) || (await this.armado()))) return;
      const temFoto = Boolean(m.jpeg);
      const titulo = `${TITULO[m.grupo][0]} em ${this.nome(m.channel)}`;
      const corpo = `${resumo(m.contagem, m.grupo)} · ${hora(m.ts)}`;
      // título do aviso de saída quando ele vem com som ("Pessoa saiu de Canal 1")
      const saiu = `${TITULO[m.grupo][1]} de ${this.nome(m.channel)}`;
      this.#avisadas.set(m.visita, { titulo, corpo, saiu });
      if (this.#avisadas.size > 100) this.#avisadas.delete(this.#avisadas.keys().next().value as string);
      // A caixa no log: se o aviso for falso num ponto fixo, é ela que vai no ZELO_IGNORAR.
      const onde = (m.caixas ?? []).map((c) => c.join(",")).join(";");
      if (m.caixas?.length) this.#guardaCaixas(m.visita, m.caixas);
      this.log(`[avisos] ${titulo} (${corpo})${onde ? ` caixa=${onde}` : ""}`);
      // O aviso sai antes de a foto ir para o disco: ele só leva o endereço dela, e o
      // aparelho só vai buscá-la depois (o disco custa 1–3 ms, medido).
      const envio = this.push.envia({
        titulo,
        corpo,
        tag: m.visita,
        imagem: temFoto ? `/eventos/${m.visita}.jpg` : undefined,
        url: `/?vista=camera&cam=${m.channel}&evento=${m.visita}`,
      });
      if (temFoto) this.#guardaFoto(m.visita, m.jpeg as string);
      await envio;
    } else if (m.fase === "perto") {
      // A pessoa chegou mais perto: troca só o arquivo da foto. Nenhum push — o aviso já
      // aponta para ela, e o aparelho busca a foto ao mostrar/tocar (sem cache).
      if (m.jpeg && this.#avisadas.has(m.visita)) this.#guardaFoto(m.visita, m.jpeg);
    } else if (m.fase === "saiu") {
      const antes = this.#avisadas.get(m.visita);
      if (!antes) return; // a entrada não foi avisada (alarme desarmado): saída também não
      this.#avisadas.delete(m.visita);
      const modo = this.saida();
      if (modo === "nenhuma") return;
      // Melhor foto da visita (objeto maior/mais perto) substitui a do instante do aviso;
      // o ?v=2 fura o cache do aparelho, que já tinha baixado a primeira.
      if (m.jpeg) this.#guardaFoto(m.visita, m.jpeg);
      await this.push.envia({
        titulo: modo === "som" ? antes.saiu : antes.titulo,
        corpo: `${antes.corpo} · ficou ${duracao(m.duracaoS ?? 0)}`,
        tag: m.visita,
        silencioso: modo !== "som", // troca a notificação sem apitar de novo (padrão)
        imagem: `/eventos/${m.visita}.jpg${m.jpeg ? "?v=2" : ""}`,
        url: `/?vista=camera&cam=${m.channel}&evento=${m.visita}`,
      });
    }
  }

  /**
   * Pessoa entrou numa zona desenhada: alerta **sempre** (a zona foi desenhada para isso),
   * na hora, com a foto de perto. Push para os aparelhos + aviso aos painéis abertos, que
   * tocam sirene (invasão) ou campainha. Devolve o alerta para o gateway difundir.
   */
  async zona(m: ZonaEventoMsg): Promise<AlertaMsg | null> {
    if (!ID_VISITA.test(m.visita)) return null;
    const temFoto = Boolean(m.jpeg);
    const foto = temFoto ? `/eventos/${m.visita}.jpg` : null;
    const invasao = m.zona === "invasao";
    // Teste (botão do painel): mesmo caminho do alerta de verdade, só o texto muda.
    const titulo = invasao
      ? `🚨 ${m.teste ? "TESTE DE INVASÃO" : "INVASÃO"} — ${this.nome(m.channel)}`
      : `🔔 ${m.teste ? "Teste da campainha" : "Campainha"} — ${this.nome(m.channel)}`;
    const quem = m.objeto === "cachorro" ? "Cachorro" : "Pessoa";
    const oQue = m.teste ? "Teste do alerta" : invasao ? `${quem} na área de invasão` : `${quem} na entrada`;
    const corpo = `${oQue} · ${hora(m.ts)}`;
    this.log(`[zona] ${titulo} (${corpo})`);
    if (this.push.aparelhos && (m.teste || this.zonaAvisa(m.channel))) {
      void this.push.envia({
        titulo,
        corpo,
        tag: m.visita,
        imagem: foto ?? undefined,
        url: `/?vista=camera&cam=${m.channel}&evento=${m.visita}`,
        alerta: m.zona, // o service worker: vibração própria e, na invasão, fica até tocar
        ...(m.teste ? { teste: true } : {}), // o painel aberto mostra "teste" na faixa
      });
    }
    if (temFoto) this.#guardaFoto(m.visita, m.jpeg as string); // depois do envio (ver recebe)
    return {
      type: "alerta",
      channel: m.channel,
      zona: m.zona,
      visita: m.visita,
      ts: m.ts,
      foto,
      ...(m.teste ? { teste: true } : {}),
      ...(m.objeto === "cachorro" ? { objeto: "cachorro" as const } : {}),
    };
  }

  /**
   * Estado do alarme lido da central. Avisa quando ele muda entre ARMADO e DESARMADO. A
   * primeira leitura depois de o gateway subir só guarda o estado (não é mudança), e leitura
   * com comando em andamento é ignorada (armar faz desarmar → armar por dentro).
   */
  #alarme: "armado" | "desarmado" | null = null;
  alarmeLido(e: { situacao: "armado" | "desarmado" | null; aguardando: unknown; setoresAnulados: number[] }, avisar: boolean): void {
    if (!e.situacao || e.aguardando) return;
    const antes = this.#alarme;
    this.#alarme = e.situacao;
    if (!antes || antes === e.situacao || !avisar || !this.push.aparelhos) return;
    const armado = e.situacao === "armado";
    const anulados = armado && e.setoresAnulados.length ? ` · setor ${e.setoresAnulados.join(", ")} anulado` : "";
    this.log(`[alarme] aviso: ${e.situacao}`);
    void this.push.envia({
      titulo: armado ? "Alarme ARMADO" : "Alarme DESARMADO",
      corpo: `${hora(Date.now())}${anulados}`,
      tag: "alarme", // o aviso novo troca o anterior
      url: "/?aba=alarme",
    });
  }

  /**
   * Local inteiro sem câmera há mais de 5 min (ou de volta depois disso): ver locais.ts. A volta
   * troca a mesma notificação (mesma tag) e apita: o celular fica com "voltou", não com as duas.
   * Vale com o alarme armado ou não — sem câmera, nenhum outro aviso daquele local sai.
   */
  local(m: MudancaLocal, avisar: boolean): void {
    if (!avisar || !this.push.aparelhos) return;
    const n = m.cameras.length;
    const fora = m.fase === "fora";
    const titulo = fora ? `${m.local} sem câmeras` : `${m.local} voltou`;
    const corpo = fora
      ? `${n === 1 ? "A câmera não responde" : `Nenhuma das ${n} câmeras responde`} desde ${hora(m.desde)}`
      : `Câmeras de volta às ${hora(m.ate ?? Date.now())} · ficou fora ${duracao(Math.round(((m.ate ?? Date.now()) - m.desde) / 1000))} (desde ${hora(m.desde)})`;
    this.log(`[local] aviso: ${titulo} (${corpo})`);
    void this.push.envia({ titulo, corpo, tag: `local-${m.local}`, url: "/" });
  }

  async teste(endpoint: string): Promise<void> {
    await this.push.envia(
      { titulo: "Zelo: avisos ativos", corpo: `Este aparelho recebe os avisos · ${hora(Date.now())}`, tag: "teste", url: "/" },
      endpoint,
    );
  }

  #guardaFoto(visita: string, jpeg: string): void {
    try {
      if (!this.#fotos) {
        mkdirSync(this.dir, { recursive: true });
        // nome = "<câmera>-<p|v|i|c>-<epoch ms>.jpg": ordena pelo instante
        const ms = (x: string) => Number(x.slice(x.lastIndexOf("-") + 1, -4));
        this.#fotos = readdirSync(this.dir)
          .filter((x) => x.endsWith(".jpg"))
          .sort((a, b) => ms(a) - ms(b));
      }
      const nome = `${visita}.jpg`;
      writeFileSync(join(this.dir, nome), Buffer.from(jpeg, "base64"));
      if (!this.#fotos.includes(nome)) this.#fotos.push(nome); // a saída regrava a mesma foto
      while (this.#fotos.length > MAX_FOTOS) {
        rmSync(join(this.dir, this.#fotos.shift() as string), { force: true });
      }
    } catch (e) {
      this.log(`[avisos] não salvou a foto: ${String(e)}`);
    }
  }
}
