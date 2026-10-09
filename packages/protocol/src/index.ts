// Fonte única da verdade das mensagens WebSocket entre detector, gateway e painel.
// Mudou o formato? Muda aqui primeiro.

/** Classes que o Zelo reporta (mapeadas a partir do COCO no detector). */
export type ZeloClass = "PESSOA" | "CARRO" | "MOTO";

/** Grupos que o painel liga/desliga. PESSOA = pessoas; CARRO/MOTO = veículos. */
export type DetectGroup = "pessoas" | "veiculos";

export const CLASS_GROUP: Record<ZeloClass, DetectGroup> = {
  PESSOA: "pessoas",
  CARRO: "veiculos",
  MOTO: "veiculos",
};

/** Cor do overlay por classe (desenhada no navegador). */
export const CLASS_COLOR: Record<ZeloClass, string> = {
  PESSOA: "#1e3a8a", // azul escuro
  CARRO: "#ffffff", // branco
  MOTO: "#ffffff", // branco
};

/** Uma caixa de detecção. Coordenadas normalizadas [0..1] sobre o frame. */
export interface Box {
  cls: ZeloClass;
  conf: number;
  x: number;
  y: number;
  w: number;
  h: number;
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
  jpeg: string; // data base64 (sem prefixo data:)
  boxes: Box[];
  stats: ChannelStats;
}

export interface PhaseMsg {
  type: "phase";
  channel: number;
  phase: ChannelPhase;
  detail?: string;
}

/**
 * Modo de detecção escolhido no painel.
 * "n"       = YOLO26n em todas as câmeras (menor custo; o modelo da noite sai da memória).
 * "hibrido" = 26n nas câmeras coloridas + modelo da noite (26s) só nas que estão em IR.
 */
export type ModoModelo = "n" | "hibrido";

/** Snapshot do estado ao conectar o painel. */
export interface HelloMsg {
  type: "hello";
  channels: number;
  model: string;
  device: string;
  fonte: string; // principal | substream | hibrido
  modo: ModoModelo;
  hibridoDisponivel: boolean; // false sem ZELO_MODEL_NOITE no .env
}

/** Troca de modo: painel → gateway → detector, e gateway → todos os painéis. */
export interface ModoMsg {
  type: "modo";
  modo: ModoModelo;
}

export type ServerMsg = FrameMsg | PhaseMsg | HelloMsg | ModoMsg;

// ── Mensagens painel → gateway → detector ────────────────────────────

/** Liga/desliga um grupo de detecção, global ou por canal. */
export interface ToggleMsg {
  type: "toggle";
  group: DetectGroup;
  enabled: boolean;
  channel?: number; // ausente = global
}

export type ClientMsg = ToggleMsg | ModoMsg;

export const isServerMsg = (m: unknown): m is ServerMsg =>
  typeof m === "object" && m !== null && "type" in m;
