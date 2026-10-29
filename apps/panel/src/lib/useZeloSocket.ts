import {
  type AgendaMsg,
  type AlertaMsg,
  type TipoZona,
  type ZonasCamera,
  type AvisosMsg,
  type AlarmeMsg,
  type ChannelPhase,
  type BuscaMsg,
  type RecursosEstado,
  type RedeEstado,
  type VideoNormal,
  type ChannelStats,
  type ClientMsg,
  decodeFrameBin,
  type GruposCanal,
  type ModoModelo,
  type QuadroHeader,
  type ServerMsg,
  type SnapshotMsg,
  type TetoEstado,
  type LicencaMsg,
} from "@zelo/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { defineEnvio } from "./diag";
import { defineDiagSom, somPronto } from "./som";
import { guardaRedeLenta, lembraRedeLenta, proximaRede, type RedeLenta } from "./video";

export interface ChannelView {
  phase?: ChannelPhase; // conexão do vídeo ao vivo
  detail?: string;
  phaseDet?: ChannelPhase; // conexão da detecção (stream principal)
  stats?: ChannelStats; // do último quadro ao vivo, atualizado no máx. 2×/s
  snapshot?: SnapshotMsg;
}

export interface ZeloState {
  connected: boolean;
  channels: number;
  model: string;
  device: string;
  fonte: string;
  modo: ModoModelo;
  hibridoDisponivel: boolean;
  detectar: number[];
  maxDeteccoes: number;
  teto: TetoEstado | null; // quantas detectam: modo, ativas agora e pausadas pelo automático
  grupos: Record<number, GruposCanal>; // Pessoas/Veículos por câmera (do gateway)
  alarmeDisponivel: boolean;
  h264Disponivel: boolean; // o gateway pode mandar o ao vivo em H.264 (econômico)
  nomes: Record<number, string>; // nome de cada câmera (do .env, via gateway)
  comBusca: number[]; // câmeras com o botão "Procurar câmera"
  comAnimais: number[]; // câmeras com a opção "Cachorros"
  redeLenta: RedeLenta; // o gateway mediu o caminho deste painel e sugeriu o econômico (video.ts)
  // Quadros por segundo do ao vivo normal: a escolha (auto ou fixo) e o teto de agora.
  fps: VideoNormal | null;
  recursos: RecursosEstado | null;
  // Rede das câmeras: modo escolhido e onde cada uma está sendo encontrada. Vale para a
  // MÁQUINA que lê as câmeras — este aparelho pode estar em outra rede e nada muda para ele.
  rede: RedeEstado | null;
  ignorado: { evento: string; ok: boolean } | null; // resposta ao "não é pessoa/veículo" de um aviso
  busca: Record<number, BuscaMsg>; // último estado da busca de cada uma
  buscaFaixa: Record<number, string>; // onde cada uma é procurada ("192.168.1.0/24")
  buscaAuto: boolean; // o Zelo procura sozinho quando a câmera some
  alarme: AlarmeMsg | null; // último estado que a central disse (do gateway)
  agenda: AgendaMsg | null; // agenda do alarme (do gateway)
  avisos: AvisosMsg | null; // avisos no celular: câmeras marcadas e chave VAPID
  zonas: Record<number, ZonasCamera>; // zonas de invasão/campainha por câmera
  zonasDesligadas: Record<number, TipoZona[]>; // salvas mas desligadas (não alertam)
  ignorar: Record<number, number[][]>; // "isto não é pessoa": caixas marcadas pela tela
  alerta: AlertaMsg | null; // último alerta de zona (o painel toca e mostra)
  licenca: LicencaMsg | null; // licença de uso (ausente = gateway sem licenciamento)
  views: Map<number, ChannelView>;
}

/** Quadro ao vivo entregue direto a quem desenha, sem passar pelo estado do React. */
export interface QuadroAoVivo {
  header: QuadroHeader;
  jpeg: Uint8Array; // JPEG do quadro, ou o pacote H.264 quando header.type é "video"
}
type Ouvinte = (q: QuadroAoVivo) => void;

const WS_URL = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
// Legenda (fps, inf, decode...) não precisa de 12 atualizações por segundo.
const STATS_MS = 500;
// Legendas que chegam juntas (várias câmeras) viram uma renderização só.
const LEGENDA_JUNTA_MS = 250;
// Confirmação de recebimento do vídeo (o gateway mede o atraso da rede com ela).
const RECEBI_MS = 100;

/**
 * Conexão única com o gateway. Mensagens de texto (fotos, fases, estado) vão para
 * o estado do React; quadros ao vivo chegam em binário e vão direto para o canvas
 * de quem assinou (assinarQuadros), sem re-renderizar a página a cada quadro.
 */
export function useZeloSocket() {
  const [state, setState] = useState<ZeloState>({
    connected: false,
    channels: 4,
    model: "",
    device: "",
    fonte: "",
    modo: "n",
    hibridoDisponivel: false,
    detectar: [],
    maxDeteccoes: 6,
    teto: null,
    grupos: {},
    nomes: {},
    comBusca: [],
    comAnimais: [],
    redeLenta: lembraRedeLenta(),
    busca: {},
    buscaFaixa: {},
    buscaAuto: true,
    fps: null,
    recursos: null,
    rede: null,
    ignorado: null,
    alarmeDisponivel: false,
    h264Disponivel: false,
    alarme: null,
    agenda: null,
    avisos: null,
    zonas: {},
    zonasDesligadas: {},
    ignorar: {},
    alerta: null,
    licenca: null,
    views: new Map(),
  });
  const wsRef = useRef<WebSocket | null>(null);
  const ouvintes = useRef(new Map<number, Set<Ouvinte>>());
  const statsEm = useRef(new Map<number, number>());
  // Quadros que chegaram por câmera desde a última legenda: o "fps" mostrado é o que este
  // aparelho de fato recebeu (em rede fraca o gateway descarta), não o que a câmera manda.
  const chegaram = useRef(new Map<number, number>());

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;

    // Confirma ao gateway quantos quadros chegaram: já, se a última confirmação tem mais de
    // RECEBI_MS; senão uma vez só, daqui a pouco. Sem vídeo chegando, nenhum timer.
    let recebidos = 0;
    let confirmados = 0;
    let confirmadoEm = 0;
    let confirmaDepois: ReturnType<typeof setTimeout> | undefined;
    const confirma = () => {
      confirmaDepois = undefined;
      const ws = wsRef.current;
      if (ws?.readyState !== WebSocket.OPEN || recebidos === confirmados) return;
      confirmados = recebidos;
      confirmadoEm = performance.now();
      ws.send(`{"type":"recebi","n":${recebidos}}`);
    };

    const quadro = (buf: ArrayBuffer) => {
      const q = decodeFrameBin(buf);
      const ch = q.header.channel;
      const agora = performance.now();
      recebidos++;
      // As primeiras confirmações saem na hora: é com elas que o gateway mede a rede logo ao
      // abrir o vídeo (em rede local, em milissegundos).
      if (recebidos <= 16 || agora - confirmadoEm >= RECEBI_MS) confirma();
      else confirmaDepois ??= setTimeout(confirma, RECEBI_MS);
      for (const cb of ouvintes.current.get(ch) ?? []) cb(q);
      const n = (chegaram.current.get(ch) ?? 0) + 1;
      chegaram.current.set(ch, n);
      const stats = q.header.stats; // no H.264 só vem nos quadros-chave
      const antes = statsEm.current.get(ch) ?? 0;
      if (!stats || agora - antes < STATS_MS) return;
      statsEm.current.set(ch, agora);
      chegaram.current.set(ch, 0);
      // 1ª legenda (ou volta depois de parado): ainda sem intervalo para medir
      const fps = antes && agora - antes < 5000 ? Math.round((n / (agora - antes)) * 10000) / 10 : stats.fps;
      // As legendas de todas as câmeras vão juntas numa renderização só (15/10): com 8 ao vivo eram
      // até 16 renderizações da página por segundo, cada uma refazendo os 8 cartões.
      legendas.set(ch, { ...stats, fps });
      legendaTimer ??= setTimeout(soltaLegendas, LEGENDA_JUNTA_MS);
    };
    const legendas = new Map<number, ChannelStats>();
    let legendaTimer: ReturnType<typeof setTimeout> | undefined;
    const soltaLegendas = () => {
      legendaTimer = undefined;
      if (!legendas.size) return;
      const novas = [...legendas];
      legendas.clear();
      setState((s) => {
        const views = new Map(s.views);
        for (const [ch, stats] of novas) views.set(ch, { ...views.get(ch), phase: "streaming", stats });
        return { ...s, views };
      });
    };

    const connect = () => {
      const ws = new WebSocket(WS_URL);
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;
      recebidos = confirmados = 0; // a contagem é por conexão

      ws.onopen = () => setState((s) => ({ ...s, connected: true }));
      ws.onclose = () => {
        setState((s) => ({ ...s, connected: false }));
        if (!closed) retry = setTimeout(connect, 1500);
      };
      ws.onmessage = (ev) => {
        if (ev.data instanceof ArrayBuffer) {
          quadro(ev.data);
          return;
        }
        let msg: ServerMsg;
        try {
          msg = JSON.parse(ev.data as string);
        } catch {
          return;
        }
        setState((s) => {
          switch (msg.type) {
            case "hello":
              return {
                ...s,
                channels: msg.channels,
                model: msg.model,
                device: msg.device,
                fonte: msg.fonte,
                modo: msg.modo,
                hibridoDisponivel: msg.hibridoDisponivel,
                detectar: msg.detectar,
                maxDeteccoes: msg.maxDeteccoes,
                teto: msg.teto ?? null,
                grupos: msg.grupos,
                alarmeDisponivel: msg.alarme,
                h264Disponivel: msg.h264 === true,
                nomes: msg.nomes ?? {},
                comBusca: msg.busca ?? [],
                buscaFaixa: msg.buscaFaixa ?? {},
                buscaAuto: msg.buscaAuto !== false,
                comAnimais: msg.animais ?? [],
                fps: msg.fps ?? null,
                recursos: msg.recursos ?? null,
                rede: msg.rede ?? null,
              };
            case "fps":
              return s.fps
                ? {
                    ...s,
                    fps: {
                      ...s.fps,
                      modo: msg.modo ?? s.fps.modo,
                      res: msg.res ?? s.fps.res,
                      atual: msg.atual,
                      menor: msg.menor ?? s.fps.menor,
                      economia: msg.economia ?? s.fps.economia,
                    },
                  }
                : s;
            case "rede":
              return {
                ...s,
                rede: { modo: msg.modo, cameras: msg.cameras, sondando: msg.sondando, quando: msg.quando },
              };
            case "recursos":
              return { ...s, recursos: { modo: msg.modo, preset: msg.preset, escolha: msg.escolha, motivo: msg.motivo } };
            case "ignorado":
              return { ...s, ignorado: { evento: msg.evento, ok: msg.ok } };
            case "teto":
              return { ...s, teto: { modo: msg.modo, ativas: msg.ativas, pausadas: msg.pausadas } };
            case "semH264":
              return s; // só do detector para o gateway
            case "redeLenta": {
              const rede: RedeLenta = proximaRede(s.redeLenta, msg);
              guardaRedeLenta(rede);
              return s.redeLenta === rede ? s : { ...s, redeLenta: rede };
            }
            case "busca":
              return { ...s, busca: { ...s.busca, [msg.channel]: msg } };
            case "buscaAuto":
              return { ...s, buscaAuto: msg.ligado };
            case "modo":
              return { ...s, modo: msg.modo };
            case "estado":
              return { ...s, detectar: msg.detectar, grupos: msg.grupos };
            case "alarme":
              return { ...s, alarme: msg };
            case "agenda":
              return { ...s, agenda: msg };
            case "avisos":
              return { ...s, avisos: msg };
            case "zonas":
              return { ...s, zonas: msg.cameras, zonasDesligadas: msg.desligadas ?? {} };
            case "alerta":
              // o mesmo alerta pode ter chegado antes pelo service worker
              return s.alerta?.visita === msg.visita ? s : { ...s, alerta: msg };
            case "ignorar":
              return { ...s, ignorar: msg.cameras };
            case "licenca":
              return { ...s, licenca: msg };
            case "visita":
            case "zona":
            case "aquece":
              return s; // só do detector ao gateway
            case "frame":
              return s; // quadros chegam em binário; JSON aqui seria de versão antiga
          }
          const views = new Map(s.views);
          const prev = views.get(msg.channel) ?? {};
          if (msg.type === "snapshot") {
            views.set(msg.channel, { ...prev, snapshot: msg });
          } else if (msg.stream === "deteccao") {
            views.set(msg.channel, { ...prev, phaseDet: msg.phase });
          } else {
            views.set(msg.channel, { ...prev, phase: msg.phase, detail: msg.detail });
          }
          return { ...s, views };
        });
      };
    };

    // Alerta de zona que chega como push com o painel aberto: o service worker repassa
        // (cobre o WebSocket reconectando). Só um ouvinte; nada roda parado.
    const doSw = (ev: MessageEvent) => {
      // Pergunta do service worker antes de um push de zona: "você toca a sirene?"
      if ((ev.data as { type?: string } | undefined)?.type === "somPronto?") {
        ev.ports[0]?.postMessage(somPronto());
        return;
      }
      const m = ev.data as AlertaMsg | undefined;
      if (m?.type === "alerta" && m.visita) {
        setState((s) => (s.alerta?.visita === m.visita ? s : { ...s, alerta: m }));
      }
    };
    navigator.serviceWorker?.addEventListener("message", doSw);

    // Voltou à tela ou a rede voltou: reconecta já, sem esperar o timer (que o navegador
    // atrasa com a página oculta). Só ouvintes; nada roda parado.
    const acorda = () => {
      if (closed || document.visibilityState !== "visible") return;
      if (wsRef.current?.readyState !== WebSocket.CLOSED) return;
      clearTimeout(retry);
      connect();
    };
    document.addEventListener("visibilitychange", acorda);
    window.addEventListener("online", acorda);

    connect();
    return () => {
      document.removeEventListener("visibilitychange", acorda);
      window.removeEventListener("online", acorda);
      navigator.serviceWorker?.removeEventListener("message", doSw);
      closed = true;
      clearTimeout(retry);
      clearTimeout(confirmaDepois);
      clearTimeout(legendaTimer);
      wsRef.current?.close();
    };
  }, []);

  const send = useCallback((msg: ClientMsg) => {
    const ws = wsRef.current;
    if (ws?.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(msg));
    // Chave muda na hora neste painel; o gateway confirma para todos com "estado".
    if (msg.type === "toggle") {
      setState((s) => {
        const grupos = { ...s.grupos };
        const alvo = msg.channel ? [msg.channel] : Object.keys(grupos).map(Number);
        for (const ch of alvo) {
          if (grupos[ch]) grupos[ch] = { ...grupos[ch], [msg.group]: msg.enabled };
        }
        return { ...s, grupos };
      });
    }
  }, []);

  useEffect(() => defineEnvio(send), [send]);
  useEffect(() => defineDiagSom((texto) => send({ type: "diagSom", texto })), [send]);

  /** Recebe cada quadro ao vivo do canal; devolve a função para cancelar. */
  const assinarQuadros = useCallback((channel: number, cb: Ouvinte) => {
    let set = ouvintes.current.get(channel);
    if (!set) ouvintes.current.set(channel, (set = new Set()));
    set.add(cb);
    return () => set.delete(cb);
  }, []);

  return { state, send, assinarQuadros };
}
