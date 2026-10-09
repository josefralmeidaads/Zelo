import type {
  ChannelPhase,
  ChannelStats,
  ClientMsg,
  FrameMsg,
  ModoModelo,
  ServerMsg,
  SnapshotMsg,
} from "@zelo/protocol";
import { useCallback, useEffect, useRef, useState } from "react";

export interface ChannelView {
  phase?: ChannelPhase; // conexão do vídeo ao vivo
  detail?: string;
  phaseDet?: ChannelPhase; // conexão da detecção (stream principal)
  frame?: FrameMsg;
  stats?: ChannelStats;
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
  views: Map<number, ChannelView>;
}

const WS_URL = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

/**
 * Conexão única com o gateway. Por padrão chegam só fotos; vídeo ao vivo só das
 * câmeras pedidas com {type:"assistir"}. "Último frame vence": guarda só o mais
 * recente por canal.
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
    maxDeteccoes: 4,
    views: new Map(),
  });
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;

    const connect = () => {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => setState((s) => ({ ...s, connected: true }));
      ws.onclose = () => {
        setState((s) => ({ ...s, connected: false }));
        if (!closed) retry = setTimeout(connect, 1500);
      };
      ws.onmessage = (ev) => {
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
              };
            case "modo":
              return { ...s, modo: msg.modo };
            case "estado":
              return { ...s, detectar: msg.detectar };
          }
          const views = new Map(s.views);
          const prev = views.get(msg.channel) ?? {};
          if (msg.type === "frame") {
            views.set(msg.channel, { ...prev, phase: "streaming", frame: msg, stats: msg.stats });
          } else if (msg.type === "snapshot") {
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

    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      wsRef.current?.close();
    };
  }, []);

  const send = useCallback((msg: ClientMsg) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  return { state, send };
}
