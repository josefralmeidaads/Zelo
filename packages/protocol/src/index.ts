// Fonte única da verdade das mensagens WebSocket entre detector, gateway e painel.
// Mudou o formato? Muda aqui primeiro.

/** Classes que o Zelo reporta (mapeadas a partir do COCO no detector). */
export type ZeloClass = "PESSOA" | "CARRO" | "MOTO" | "CACHORRO";

/**
 * Grupos que o painel liga/desliga. PESSOA = pessoas; CARRO/MOTO = veículos; CACHORRO =
 * animais (desligado até a câmera pedir).
 */
export type DetectGroup = "pessoas" | "veiculos" | "animais";

export const CLASS_GROUP: Record<ZeloClass, DetectGroup> = {
  PESSOA: "pessoas",
  CARRO: "veiculos",
  MOTO: "veiculos",
  CACHORRO: "animais",
};

/** Cor do overlay por classe (desenhada no navegador). */
export const CLASS_COLOR: Record<ZeloClass, string> = {
  PESSOA: "#1e3a8a", // azul escuro
  CARRO: "#ffffff", // branco
  MOTO: "#ffffff", // branco
  CACHORRO: "#f59e0b", // âmbar
};

/**
 * Tipo de veículo só para mostrar: por dentro o caminhão continua sendo CARRO (rastreio e
 * avisos não mudam). Carreta = caminhão comprido visto de lado (aproximação, não é classe do
 * modelo).
 */
export type ZeloSub = "CAMINHAO" | "CARRETA" | "ONIBUS";
export const ROTULO: Record<ZeloClass | ZeloSub, string> = {
  PESSOA: "PESSOA",
  CARRO: "CARRO",
  MOTO: "MOTO",
  CACHORRO: "CACHORRO",
  CAMINHAO: "CAMINHÃO",
  CARRETA: "CARRETA",
  ONIBUS: "ÔNIBUS",
};

/** Uma caixa de detecção. Coordenadas normalizadas [0..1] sobre o frame. */
export interface Box {
  cls: ZeloClass;
  sub?: ZeloSub;
  conf: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * Velocidade do objeto (fração do quadro por segundo) entre as duas últimas inferências; só de quem
   * anda (16/10). O painel anda a caixa por v × (quadro − `bts`), até 0,4 s: a caixa é da última
   * inferência (a cada 200 ms) e era pintada atrás do carro rápido.
   */
  vx?: number;
  vy?: number;
}

/** Estado de conexão de um canal, para o loading por etapa no painel. */
export type ChannelPhase =
  | "conectando" // abrindo a conexão TCP/RTSP
  | "autenticando" // handshake/credenciais
  | "streaming" // recebendo vídeo
  | "erro"
  | "parado";

/** Métricas exibidas na legenda abaixo de cada câmera. */
export interface ChannelStats {
  width: number;
  height: number;
  fps: number; // fps do vídeo recebido
  codec: string; // h264 | h265 | ...
  decodeMs: number; // tempo de decode do frame
  encodeMs: number; // tempo de encode JPEG
  inferMs: number; // tempo de inferência YOLO
  detectFps: number; // detecções por segundo
  device: string; // CPU | GPU
  model: string; // modelo que gerou as caixas; muda sozinho com ZELO_MODEL_NOITE (dia/IR)
}

// ── Mensagens detector → gateway → painel ────────────────────────────

/** Frame pronto: JPEG (base64) + caixas daquele frame. Vêm juntos (nunca dessincronizam). */
export interface FrameMsg {
  type: "frame";
  channel: number;
  seq: number;
  ts: number; // epoch ms
  /**
   * Relógio da própria câmera (ms, pts do quadro): o DVR e as Xiongmai marcam os quadros a
   * intervalos certos (66 / 83 ms), mas pela rede eles chegam aos pares (0 e ~130 ms, medido em
   * 15/10). O painel mostra cada quadro no compasso deste relógio (lib/compasso.ts). Ausente na
   * ponte e em detector antigo: mostra na chegada.
   */
  pts?: number;
  jpeg: string; // data base64 (sem prefixo data:)
  boxes: Box[];
  bts?: number; // epoch ms do quadro de onde saíram as caixas (para andar as caixas que têm vx/vy)
  stats: ChannelStats;
  /**
   * Quadro da "ponte" (14/10): tirado do stream de detecção, já no tamanho do ao vivo, enquanto
   * o stream do ao vivo desta câmera abre (~0,7 s pelo Tailscale). O painel econômico também o
   * recebe até o 1º quadro-chave H.264 dele. Some no 1º quadro do ao vivo de verdade.
   */
  ponte?: true;
}

/**
 * Pacote H.264 do ao vivo econômico (rede móvel): o vídeo como o DVR mandou, sem virar
 * JPEG — ~194 kbps por câmera contra ~1.980 (medido em 11/10). Vai no mesmo registro
 * binário do quadro (cabeçalho JSON + bytes do pacote, com códigos de início). O painel
 * decodifica com WebCodecs. `codec` e `stats` só vêm nos quadros-chave (a cada ~2 s).
 */
export interface VideoHeader {
  type: "video";
  channel: number;
  seq: number; // contínuo por câmera; buraco = esperar o próximo quadro-chave
  ts: number; // epoch ms
  pts?: number; // relógio da câmera, ms (ver FrameMsg.pts)
  key: boolean;
  codec?: string; // "avc1.PPCCLL"
  boxes?: Box[]; // só quando mudam e em todo quadro-chave; ausente = as mesmas de antes
  bts?: number; // junto de boxes: epoch ms do quadro de onde saíram (ver Box.vx)
  stats?: ChannelStats;
}

/** Teto de câmeras com detecção ao mesmo tempo: o orçamento da GPU é 4 câmeras × 5 det/s. */
export const MAX_DETECCOES = 6;
/** Quantas câmeras detectam ao mesmo tempo: fixo 4 ou 6, ou automático (pela máquina). */
export type TetoModo = 4 | 5 | 6 | "auto";
export interface TetoEstado {
  modo: TetoModo;
  ativas: number; // quantas podem detectar agora
  pausadas: number[]; // escolhidas mas pausadas pelo automático (máquina sem folga)
}

/** Qual conexão do canal mudou: a da detecção (principal) ou a do vídeo ao vivo. */
export type StreamKind = "deteccao" | "video";

export interface PhaseMsg {
  type: "phase";
  channel: number;
  phase: ChannelPhase;
  detail?: string;
  stream?: StreamKind;
}

/**
 * Último quadro da câmera, capturado quando a conexão ao vivo dela é encerrada.
 * Fica no lugar do vídeo enquanto a câmera está fechada: custo zero (nenhuma
 * conexão com o DVR). O detector gera PNG (guardado em disco pelo gateway) e JPEG
 * (o que vai aos painéis: ~4× menor, importa no celular). Fotos antigas só têm PNG.
 */
export interface SnapshotMsg {
  type: "snapshot";
  channel: number;
  ts: number; // epoch ms do quadro
  jpeg?: string; // base64, sem prefixo data: — enviado aos painéis
  png?: string; // base64 — só detector → gateway → disco (fotos antigas: também ao painel)
  boxes: Box[];
  width: number;
  height: number;
  detectando: boolean;
  inferMs: number;
  model: string;
  device: string;
}

/** Câmeras com detecção ligada (máx. MAX_DETECCOES), salvo no gateway; vale com o painel fechado. */
export interface EstadoMsg {
  type: "estado";
  detectar: number[];
  grupos: Record<number, GruposCanal>;
}

/**
 * Pessoas/Veículos ligados por câmera. Fica no gateway (salvo em disco) e vale para
 * todos os painéis: quem detecta é sempre o PC; celular e PC só controlam e mostram.
 */
export interface GruposCanal {
  pessoas: boolean;
  veiculos: boolean;
  animais?: boolean; // cachorro; ausente = desligado
}

/**
 * Modo de detecção escolhido no painel.
 * "n"       = YOLO26n em todas as câmeras (menor custo; o modelo da noite sai da memória).
 * "hibrido" = 26n nas câmeras coloridas + modelo da noite (26s) só nas que estão em IR.
 * "s"       = modelo da noite (26s) em todas as câmeras, dia e noite: vê pessoas pequenas
 *             e distantes que o 26n perde (medido em 09/10); custa mais GPU, CPU igual.
 * "auto"    = o detector escolhe entre os três pela folga da máquina (latência da
 *             inferência, CPU, RAM livre), com histerese de minutos.
 */
export type ModoModelo = "n" | "hibrido" | "s" | "auto";

/** Snapshot do estado ao conectar o painel. */
export interface HelloMsg {
  type: "hello";
  channels: number;
  model: string;
  device: string;
  fonte: string; // principal | substream | hibrido
  modo: ModoModelo;
  hibridoDisponivel: boolean; // false sem ZELO_MODEL_NOITE no .env
  detectar: number[];
  maxDeteccoes: number;
  teto?: TetoEstado;
  grupos: Record<number, GruposCanal>;
  alarme: boolean; // central de alarme configurada (ALARME_MAC/ALARME_SENHA no .env)
  nomes: Record<number, string>; // nome de cada câmera (ZELO_CAMERA_<n> ou "Canal N")
  h264?: boolean; // o ao vivo pode ir em H.264 (o stream de exibição é o substream do DVR)
  busca?: number[]; // câmeras que podem ser procuradas se mudarem de endereço (ZELO_BUSCA_<n>)
  buscaFaixa?: Record<number, string>; // onde cada uma é procurada ("192.168.1.0/24")
  buscaAuto?: boolean; // o Zelo procura sozinho quando a câmera some (ausente = sim)
  fps?: VideoNormal; // vídeo normal: quadros por segundo e resolução, escolha e em vigor
  recursos?: RecursosEstado; // modo de recursos e preset do econômico em vigor
  animais?: number[]; // câmeras que têm a opção "Cachorros" (ZELO_CACHORRO ou as fora do DVR)
  rede?: RedeEstado; // modo de rede e onde cada câmera está sendo encontrada (detector/rede.py)
}

/** Resolução do vídeo normal: como a câmera manda, ou 352 px de largura, ou o sistema decide. */
export type ResVivo = "auto" | "inteira" | "menor";

export interface VideoNormal {
  modo: FpsVivo; // quadros por segundo: escolha
  atual: number; // em vigor agora
  min: number;
  max: number;
  res: ResVivo; // resolução: escolha
  menor: boolean; // resolução menor em vigor agora
  economia: boolean; // JPEG mais comprimido em vigor agora (último degrau do automático)
}

/**
 * Quadros por segundo do ao vivo normal (JPEG): fixo, ou "auto" — o detector decide pela folga
 * da máquina (CPU, RAM, latência da inferência) e pela rede dos painéis (detector/fps.py).
 * O ao vivo econômico não passa por isto: vem no ritmo da câmera.
 */
export type FpsVivo = "auto" | number;
export const FPS_VIVO_MIN = 11;
export const FPS_VIVO_MAX = 15;

/** Escolhas e o que vale agora (gateway → painéis; do detector vêm atual/menor/economia). */
export interface FpsMsg {
  type: "fps";
  modo?: FpsVivo;
  res?: ResVivo;
  atual: number;
  menor?: boolean;
  economia?: boolean;
}

/**
 * Busca de uma câmera de endereço próprio que mudou de IP (detector/busca.py): o detector
 * percorre a rede dela e a reconhece pelo vídeo. "igual" = está no endereço de sempre;
 * "varias" = mais de uma igual, não troca. Automática depois de falhas seguidas ou pelo botão.
 */
export type EstadoBusca = "procurando" | "achou" | "igual" | "nao_achou" | "varias" | "erro";

export interface BuscaMsg {
  type: "busca";
  channel: number;
  estado: EstadoBusca;
  manual?: boolean; // pedida pelo botão do painel
  endereco?: string; // onde a câmera respondeu (achou/igual)
  quantas?: number;
  detalhe?: string;
}

/** Troca de modo: painel → gateway → detector, e gateway → todos os painéis. */
export interface ModoMsg {
  type: "modo";
  modo: ModoModelo;
}

// ── Alarme (central Intelbras pelo Cloud da fabricante) ───────────────

/**
 * O que a central disse por último, igual para todos os painéis. O gateway lê a central
 * ao abrir/voltar ao painel, depois de cada comando e, enquanto houver painel visível (ou
 * aparelho que quer o aviso do alarme), de tempos em tempos — a mudança feita no teclado
 * do local chega sozinha. "O que aparece é o que a central disse": o toque não muda o
 * estado, só põe `aguardando` até a central confirmar.
 */
export interface AlarmeMsg {
  type: "alarme";
  situacao: "armado" | "desarmado" | null; // null = ainda não lida
  aguardando: "ler" | "armar" | "desarmar" | null;
  falha: string | null; // frase do motivo, quando não deu certo
  lidaEm: number | null; // epoch ms da última leitura confirmada
  setoresAnulados: number[]; // armado com estes setores fora da proteção
}

/**
 * Agenda do alarme: armar/desarmar sozinho em dias e horário fixos (hora local).
 * Gateway guarda (`.zelo-estado.json`) e dispara com um único timer até o próximo item.
 */
export interface AgendaItem {
  id: string;
  dias: number[]; // 0 = domingo … 6 = sábado
  hora: string; // "HH:MM"
  acao: "armar" | "desarmar";
  ativo: boolean;
}

/** Resultado do último disparo da agenda (some quando a agenda muda). */
export interface AgendaExecucao {
  id: string;
  em: number; // epoch ms
  acao: "armar" | "desarmar";
  ok: boolean;
  falha: string | null; // motivo (central, rede, perdida por atraso)
}

/** Gateway → painéis (e painel → gateway para salvar, com `itens`). */
export interface AgendaMsg {
  type: "agenda";
  itens: AgendaItem[];
  proxima?: { id: string; em: number } | null; // só do gateway
  ultima?: AgendaExecucao | null; // só do gateway
}

/** O que uma câmera avisa no celular: pessoas, veículos, zonas, tudo ou nada. */
export interface GruposAviso {
  pessoas: boolean;
  veiculos: boolean;
  animais?: boolean; // cachorros: só nas câmeras com essa detecção (HelloMsg.animais)
  sempre?: boolean; // pessoas/veículos também com o alarme DESARMADO (só nesta câmera)
  // Alertas das zonas desta câmera (campainha e invasão) vão ao celular. Ausente = sim: a
  // zona vale sempre e na hora; false = só o painel aberto toca e mostra.
  zonas?: boolean;
}

/**
 * Quantos avisos de pessoa/veículo chegam (vale para todas as câmeras; as zonas não entram:
 * campainha e invasão são sempre na hora).
 * intervalo: segundos mínimos entre dois avisos da mesma câmera e grupo. 0 = todos (cada
 *   pessoa ou veículo novo avisa). Quem chega dentro do intervalo entra no aviso que está
 *   aberto; se ficar na câmera, avisa quando o intervalo acabar.
 * saida: o que acontece quando a visita acaba — a notificação é trocada em silêncio por
 *   "ficou X" com a melhor foto ("silenciosa"), avisa de novo com som ("som") ou nada.
 */
export interface PerfilAvisos {
  intervalo: number;
  saida: "silenciosa" | "som" | "nenhuma";
  // Avisa quando o alarme passa a ARMADO ou DESARMADO (visto numa leitura da central: na
  // hora quando é pelo painel ou pela agenda; pelo teclado do local, na leitura seguinte).
  alarme: boolean;
  // Avisa quando um local inteiro (ZELO_LOCAIS: escritório, chácara) fica sem câmera por mais
  // de 5 min e quando volta. Ausente (painel/estado antigo) = sim.
  locais?: boolean;
}

export const PERFIL_PADRAO: PerfilAvisos = { intervalo: 0, saida: "silenciosa", alarme: true, locais: true };

/**
 * Avisos no celular (Web Push): por câmera, de pessoas e/ou veículos, **só com o alarme
 * ARMADO**. Gateway → painéis; o painel inscreve o aparelho com `chave` (VAPID).
 */
export interface AvisosMsg {
  type: "avisos";
  cameras: Record<number, GruposAviso>; // só câmeras com algum grupo ligado
  chave: string; // applicationServerKey (VAPID, base64url)
  aparelhos: number; // aparelhos inscritos
  perfil?: PerfilAvisos; // ausente (gateway antigo) = PERFIL_PADRAO
  locais?: string[]; // locais vigiados (ZELO_LOCAIS); ausente ou vazio = o painel não mostra a opção
}

/** Painel → gateway: troca o perfil de quantidade de avisos. */
export interface AvisosPerfilMsg {
  type: "avisosPerfil";
  perfil: PerfilAvisos;
}

/**
 * Detector → gateway: apareceu alguém numa câmera que pode avisar. Não vai aos painéis:
 * serve para o gateway abrir a conexão com o serviço de push antes de o aviso ficar pronto.
 */
export interface AqueceMsg {
  type: "aquece";
  channel: number;
}

/**
 * "Isto não é pessoa": caixas [x, y, w, h] (0–1) que cada câmera ignora, marcadas pela
 * tela. Somam-se às do `.env` (ZELO_IGNORAR_<canal>). Gateway → painéis.
 */
export interface IgnorarMsg {
  type: "ignorar";
  cameras: Record<number, number[][]>;
}

/**
 * Painel → gateway: "não é pessoa" / "não é veículo" a partir de um aviso. O gateway acha a
 * caixa daquele aviso e passa a ignorá-la naquele lugar, só para aquele tipo (5º número da
 * caixa: 1 = pessoas, 2 = veículos). Responde com `IgnoradoMsg` a quem pediu.
 */
export interface IgnorarEventoMsg {
  type: "ignorarEvento";
  evento: string; // "<câmera>-<p|v>-<epoch ms>"
}

/** Gateway → um painel: este painel está perdendo boa parte dos quadros do vídeo normal
 * (JPEG) há vários segundos. O painel em "Automático" passa ao econômico (H.264, ~15× menos
 * dados) até ser recarregado; quem escolheu "Normal" fica como está. */
export interface RedeLentaMsg {
  type: "redeLenta";
  /** false = o caminho voltou a ser de rede local: o "Automático" volta ao normal. Ausente = true. */
  lenta?: boolean;
  /** Por que: o painel perdia vídeo normal ("perda") ou a ida e volta é de rede de fora ("longe"). */
  motivo?: "perda" | "longe";
}

export interface IgnoradoMsg {
  type: "ignorado";
  evento: string;
  ok: boolean; // false = o gateway não tem mais a caixa desse aviso
}

// ── Licença de uso (gateway/src/licenca.ts; política em docs/licenciamento.md) ──────

/**
 * Situação da licença desta instalação. "desligada" = instalação sem licenciamento configurado
 * (tudo funciona). A licença NUNCA mexe em: vídeo nesta máquina, detecção, zonas (alerta e
 * push), alarme, aviso de local sem câmera, dados e este painel de regularização.
 */
export type EstadoLicenca = "desligada" | "ativa" | "proxima" | "tolerancia" | "suspensa" | "sem_licenca";
/** Únicos recursos que uma licença vencida pode suspender, por etapas conforme o atraso (e só se o
 *  contrato os listar): ao vivo no celular, avisos de pessoa/veículo, fotos/histórico no celular,
 *  mudanças de ajustes. */
export type RecursoLicenca = "video_remoto" | "avisos_objeto" | "fotos_remotas" | "ajustes";

/** Gateway → painel: situação da licença (mandada ao conectar e quando muda). */
export interface LicencaMsg {
  type: "licenca";
  estado: EstadoLicenca;
  mensagem: string; // texto pronto para o cliente (o que acontece e o que fazer)
  plano?: string;
  validaAte?: number; // epoch ms
  toleranciaAte?: number; // epoch ms: depois disso, o que o contrato prevê fica suspenso
  dias?: number; // dias até o vencimento (negativo = vencida há N dias)
  suspensos: RecursoLicenca[]; // em vigor agora (as etapas acumulam com o atraso)
  proximaEtapa?: { em: number; suspende: RecursoLicenca[] }; // o que sai a seguir, e quando
  contato?: string; // como regularizar (telefone/WhatsApp do responsável)
  instalacao?: string; // identificador desta instalação (para o cliente informar)
  verificadaEm?: number; // última consulta que chegou ao servidor de licenças
  semConexao: boolean; // a última consulta falhou: vale a última licença válida guardada
  relogioAtrasado?: boolean; // o relógio do PC voltou no tempo: vale a maior hora já vista
  renovadaEm?: number; // renovação reconhecida (o painel mostra "renovada" uma vez)
  /** Só nesta conexão: painel de fora sem o ao vivo (o contrato suspende o vídeo remoto). */
  videoRemotoBloqueado?: boolean;
}

/** Painel → gateway: "verificar agora" (o cliente acabou de pagar). Limitado no gateway. */
export interface LicencaVerificarMsg {
  type: "licencaVerificar";
}

/** Painel → gateway: passa a ignorar esta caixa (caixa) ou tira uma da lista (indice). */
export interface IgnorarCaixaMsg {
  type: "ignorarCaixa";
  channel: number;
  caixa?: number[];
  indice?: number;
}

/** Painel → gateway: o que cada câmera avisa (lista inteira). */
export interface AvisosCamerasMsg {
  type: "avisosCameras";
  cameras: Record<number, GruposAviso>;
}

/** Painel → gateway: inscreve/remove este aparelho, ou pede um aviso de teste a ele. */
export interface AvisoAparelhoMsg {
  type: "avisoAparelho";
  acao: "inscrever" | "remover" | "testar";
  inscricao: { endpoint: string; keys?: { p256dh: string; auth: string } };
}

/** Detector → gateway: visita de pessoa ou veículo numa câmera marcada (um aviso por visita). */
export interface VisitaMsg {
  type: "visita";
  channel: number;
  grupo: "pessoas" | "veiculos" | "animais";
  // "perto": a pessoa chegou mais perto da câmera; só a foto guardada do aviso é trocada
  // (nenhuma notificação a mais). Quem tocar no aviso vê a foto de perto.
  fase: "entrou" | "perto" | "saiu";
  visita: string; // "<câmera>-<p|v>-<epoch ms do início>"; vira a tag da notificação
  ts: number; // início da visita (epoch ms)
  contagem?: Record<string, number>; // entrou: por classe na foto ({CARRO: 1, MOTO: 1})
  caixas?: number[][]; // entrou: [x, y, w, h] de cada objeto (para o log e o ZELO_IGNORAR)
  jpeg?: string; // entrou: foto (base64), melhor quadro dos primeiros ~2 s
  duracaoS?: number; // saiu: quanto tempo ficou
}

/** Zonas desenhadas por câmera (pontos normalizados 0–1, polígono fechado, ≥ 3 pontos). */
export type TipoZona = "invasao" | "campainha";
export type Ponto = [number, number];
export type ZonasCamera = Partial<Record<TipoZona, Ponto[]>>;

/**
 * Gateway → painéis: zonas de todas as câmeras. Zona em `desligadas` continua salva e
 * desenhada (tracejada), mas não alerta: o detector nem a recebe (custo zero).
 */
export interface ZonasMsg {
  type: "zonas";
  cameras: Record<number, ZonasCamera>;
  desligadas?: Record<number, TipoZona[]>;
}

/** Painel → gateway: salva (pontos) ou apaga (null) uma zona de uma câmera. */
export interface ZonaSalvarMsg {
  type: "zonaSalvar";
  channel: number;
  zona: TipoZona;
  pontos: Ponto[] | null;
}

/** Painel → gateway: liga/desliga uma zona salva sem apagá-la (ex.: invasão só à noite). */
export interface ZonaLigarMsg {
  type: "zonaLigar";
  channel: number;
  zona: TipoZona;
  ligada: boolean;
}

/**
 * Painel → gateway: alerta de teste desta câmera, igual ao de verdade (push com a foto de
 * agora + sirene/campainha nos painéis abertos), marcado como teste.
 */
export interface ZonaTestarMsg {
  type: "zonaTestar";
  channel: number;
  zona: TipoZona;
}

/** Detector → gateway: pessoa entrou numa zona (pés dentro), com foto de perto. */
export interface ZonaEventoMsg {
  type: "zona";
  channel: number;
  zona: TipoZona;
  visita: string; // "<câmera>-<i|c>-<epoch ms>"
  ts: number;
  jpeg?: string;
  teste?: boolean; // pedido pelo botão de teste (a foto é a área da zona, sem pessoa)
  objeto?: "cachorro"; // quem entrou não é pessoa (desde 16/10 a zona vale para cachorro também)
}

/** Gateway → painéis abertos: toca sirene/campainha e mostra a foto na hora. */
export interface AlertaMsg {
  type: "alerta";
  channel: number;
  zona: TipoZona;
  visita: string;
  ts: number;
  foto: string | null; // URL da foto de perto
  teste?: boolean;
  objeto?: "cachorro";
}

/**
 * Modo de recursos (18/10): quem decide as trocas de custo do ao vivo econômico, onde CPU e rede
 * puxam para lados opostos — preset do x264 mais rápido gasta menos CPU e manda mais bytes.
 *   manual      nada muda sozinho: vale o que o dono escolheu
 *   hibrido     parte da escolha dele e só PROTEGE (desce no aperto, volta na folga)
 *   automatico  anda pela escada inteira, buscando a melhor imagem por byte que a máquina aguenta
 * Ver detector/recursos.py.
 */
export type ModoRecursos = "manual" | "hibrido" | "automatico";
/** Escada do preset, de quem gasta menos rede a quem gasta menos CPU. */
export const PRESETS_ECON = ["veryfast", "superfast", "ultrafast"] as const;
export type PresetEcon = (typeof PRESETS_ECON)[number];

/**
 * Quanto vídeo parado no caminho o econômico tolera, em ms — a outra troca do ao vivo, medida em
 * 19/10 (§16 do relatório de 18/10). Aqui quem puxa para lados opostos são a TRAVADA e o ATRASO:
 *   1500  o engasgo da rádio (400 ms a cada ~6 s no 4G de banda média) passa sem derrubar a
 *         janela: buracos de mais de 1 s 33 → 0 nos sete perfis, e os quadros/s sobem.
 *    800  menos vídeo na fila, menos atraso: num enlace que já não entrega (4G de 1 Mbps, 2,7 q/s
 *         por câmera) o 1500 dobra o atraso sem dar um quadro a mais.
 * Por painel: o celular no 4G e o painel do PC no cabo não precisam da mesma escolha.
 */
export const ALVOS_ECON = [1500, 800] as const;
export type AlvoEcon = (typeof ALVOS_ECON)[number];

export interface RecursosEstado {
  modo: ModoRecursos;
  preset: PresetEcon; // em vigor agora
  escolha: PresetEcon; // o que o dono pôs (teto do híbrido)
  motivo?: string; // por que está onde está ("CPU 92%", "rede perdendo 30%", "máquina folgada")
  alvo?: AlvoEcon; // em vigor para ESTE painel agora
  alvoEscolha?: AlvoEcon; // o que o dono pôs (ponto de partida do híbrido)
  alvoMotivo?: string; // "escolha do dono", "o caminho não leva o vídeo (2,6 q/s por câmera)"
}

/** detector/gateway -> painéis: o modo de recursos e o preset em vigor. */
export interface RecursosMsg extends RecursosEstado {
  type: "recursos";
}

/** painel -> gateway: trocar o modo e/ou o preset de referência. */
export interface RecursosModoMsg {
  type: "recursosModo";
  modo?: ModoRecursos;
  preset?: PresetEcon;
  alvo?: AlvoEcon;
}

/**
 * Rede das câmeras (20/10). Onde o Zelo procura cada câmera quando a mesma máquina ora está
 * DENTRO da rede delas, ora fora:
 *   local       prefere o endereço que responde por uma placa desta máquina (sem Tailscale)
 *   externa     usa a rota padrão (hoje, o subnet router do Tailscale) — como era antes
 *   automatico  sonda e fica com o que responder, preferindo o caminho direto (menos atraso
 *               e não depende de outro PC estar ligado)
 * Nenhum modo derruba câmera: sem endereço do caminho preferido vale qualquer um que responda.
 * Ver detector/rede.py.
 */
export const MODOS_REDE = ["automatico", "local", "externa"] as const;
export type ModoRede = (typeof MODOS_REDE)[number];

/** Como o endereço em uso é alcançado. "tailscale" = sai pela interface do Tailscale. */
export type CaminhoRede = "direto" | "tailscale" | "sem";

export interface RedeCamera {
  channel: number;
  host: string; // endereço em uso agora (IP; a senha nunca sai daqui)
  caminho: CaminhoRede;
  ms?: number; // quanto a câmera levou para responder ao RTSP na última sonda
  candidatos?: number; // endereços configurados para esta câmera (DVR_HOST / ZELO_HOSTS_<n>)
  /** Responde também direto, mas o sistema está indo pelo Tailscale: a rota do túnel cobre o
   * endereço da câmera que está ao lado. É o conflito de 20/10 — some com uma rota de host. */
  desvio?: boolean;
}

export interface RedeEstado {
  modo: ModoRede;
  cameras: RedeCamera[];
  sondando?: number[]; // câmeras com sonda em andamento
  quando?: number; // ts da última sonda
}

/** detector -> gateway -> painéis: modo em vigor e onde cada câmera foi encontrada. */
export interface RedeMsg extends RedeEstado {
  type: "rede";
}

/** painel -> gateway: trocar o modo de rede, ou mandar sondar de novo agora. */
export interface RedeModoMsg {
  type: "redeModo";
  modo?: ModoRede;
  sondar?: boolean;
}

export type ServerMsg =
  | FrameMsg
  | PhaseMsg
  | HelloMsg
  | ModoMsg
  | SnapshotMsg
  | EstadoMsg
  | AlarmeMsg
  | AgendaMsg
  | AvisosMsg
  | VisitaMsg
  | AqueceMsg
  | IgnorarMsg
  | ZonasMsg
  | ZonaEventoMsg
  | AlertaMsg
  | BuscaMsg
  | BuscaAutoMsg
  | FpsMsg
  | RedeLentaMsg
  | TetoMsg
  | SemH264Msg
  | IgnoradoMsg
  | RecursosMsg
  | RedeMsg
  | LicencaMsg;

// ── Mensagens painel → gateway → detector ────────────────────────────

/** Liga/desliga um grupo de detecção, global ou por canal. */
export interface ToggleMsg {
  type: "toggle";
  group: DetectGroup;
  enabled: boolean;
  channel?: number; // ausente = global
}

/**
 * Câmeras que este painel está vendo ao vivo. Só elas recebem vídeo; o gateway
 * junta os pedidos de todos os painéis e o detector abre só esses streams.
 * Lista vazia = só fotos (zero vídeo ao vivo).
 */
export interface AssistirMsg {
  type: "assistir";
  channels: number[];
  h264?: boolean; // este painel quer o ao vivo econômico (e sabe decodificar H.264)
  // Este painel manda `recebi`. Dito já no pedido para o controle de atraso valer desde o
  // primeiro quadro: esperando a 1ª confirmação para começar, uma rede de 1 Mbps recebia
  // 2 MB de vídeo de uma vez (17 s de fila) antes de ela chegar.
  confirma?: boolean;
  /**
   * Painel econômico: câmeras que ele quer em JPEG mesmo assim (o decodificador H.264 dele
   * falhou naquela câmera). As outras continuam no H.264.
   */
  jpeg?: number[];
  /** Só para o registro do gateway: o modo escolhido neste aparelho e se ele decodifica H.264. */
  cli?: { modo: "auto" | "economico" | "normal"; dec: boolean };
}

/**
 * Confirmação de recebimento do vídeo: quantos quadros este painel já recebeu nesta conexão.
 * Mandada no máximo a cada 100 ms enquanto chega vídeo. É com ela que o gateway percebe a
 * rede lenta e descarta quadros em vez de deixá-los atrasar (ver gateway/src/fluxo.ts).
 */
export interface RecebiMsg {
  type: "recebi";
  n: number;
}

/** Liga/desliga a detecção de uma câmera (o gateway recusa passar de MAX_DETECCOES). */
export interface DetectarMsg {
  type: "detectar";
  channel: number;
  enabled: boolean;
}

/**
 * Pedido ao alarme. Armar já faz desarmar → armar quando a central está desarmada.
 * "ver" = painel abriu/voltou a ficar visível (usa o cache de 20 s) e passa a acompanhar;
 * "sai" = painel ficou oculto: deixa de contar para a leitura periódica;
 * "atualizar" = botão (lê de novo se a última leitura tem mais de 3 s).
 */
export interface AlarmePedidoMsg {
  type: "alarme";
  pedido: "armar" | "desarmar" | "atualizar" | "ver" | "sai";
}

/** Botão "Procurar câmera": só vale para câmera com busca (HelloMsg.busca). Canal 0 = todas. */
export interface BuscarCameraMsg {
  type: "buscarCamera";
  channel: number;
}

/**
 * Chave "Procurar sozinho" (Ajustes): deixar o Zelo varrer a rede da câmera quando ela some.
 * Desligada, só o botão procura — a câmera que mudar de IP fica sem sinal até alguém pedir.
 */
export interface BuscaAutoMsg {
  type: "buscaAuto";
  ligado: boolean;
}

/** Detector → gateway: o ao vivo desta câmera não serve o econômico (HEVC); quem pediu o
 * econômico recebe o JPEG dela. */
export interface SemH264Msg {
  type: "semH264";
  channel: number;
  sem: boolean;
}

/** Gateway → painéis: teto de detecção em vigor. */
export interface TetoMsg extends TetoEstado {
  type: "teto";
}

/** Painel → gateway: quantas câmeras detectam ao mesmo tempo. */
export interface TetoDeteccaoMsg {
  type: "tetoDeteccao";
  modo: TetoModo;
}

/** Painel → gateway (só para o registro): câmera aberta ao vivo sem pintar imagem há um tempo
 *  (panel/src/lib/diag.ts). `chegouHaMs` null = nenhum quadro chegou a este painel. */
export interface DiagMsg {
  type: "diag";
  channel: number;
  semPintarMs: number;
  chegouHaMs: number | null;
  pintouAlguma: boolean;
}

/** Painel → gateway (só para o registro): o que aconteceu com o som do alerta neste aparelho
 *  (panel/src/lib/som.ts). Achar no aparelho de verdade por que um som não saiu (16/10, iPhone). */
export interface DiagSomMsg {
  type: "diagSom";
  texto: string;
}

/** Seletores do vídeo normal (valem para todos os painéis): quadros e/ou resolução. */
export interface FpsVivoMsg {
  type: "fpsVivo";
  modo?: FpsVivo;
  res?: ResVivo;
}

export type ClientMsg =
  | ToggleMsg
  | ModoMsg
  | AssistirMsg
  | RecebiMsg
  | DetectarMsg
  | AlarmePedidoMsg
  | AgendaMsg
  | AvisosCamerasMsg
  | AvisoAparelhoMsg
  | AvisosPerfilMsg
  | IgnorarCaixaMsg
  | IgnorarEventoMsg
  | ZonaSalvarMsg
  | ZonaLigarMsg
  | ZonaTestarMsg
  | BuscarCameraMsg
  | BuscaAutoMsg
  | TetoDeteccaoMsg
  | FpsVivoMsg
  | LicencaVerificarMsg
  | DiagMsg
  | RecursosModoMsg
  | RedeModoMsg
  | DiagSomMsg;

// ── Quadro ao vivo em binário (gateway → painel) ─────────────────────
//
// [u32 LE tamanho do cabeçalho][cabeçalho JSON = FrameMsg sem o jpeg][bytes do JPEG]
// Sem base64 (+33% de bytes) nem JSON.parse de string grande por quadro, e o
// navegador decodifica o JPEG fora da thread principal (createImageBitmap).
// Mensagens de texto continuam JSON (ServerMsg); binária é sempre um quadro.

export type FrameHeader = Omit<FrameMsg, "jpeg">;
/** Cabeçalho de um registro binário: quadro em JPEG ou pacote H.264. */
export type QuadroHeader = FrameHeader | VideoHeader;

export function encodeFrameBin(header: FrameHeader, jpeg: Uint8Array): Uint8Array {
  const cab = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + cab.length + jpeg.length);
  new DataView(out.buffer).setUint32(0, cab.length, true);
  out.set(cab, 4);
  out.set(jpeg, 4 + cab.length);
  return out;
}

export function decodeFrameBin(buf: ArrayBuffer): { header: QuadroHeader; jpeg: Uint8Array } {
  const n = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as QuadroHeader;
  return { header, jpeg: new Uint8Array(buf, 4 + n) };
}

export const isServerMsg = (m: unknown): m is ServerMsg =>
  typeof m === "object" && m !== null && "type" in m;
