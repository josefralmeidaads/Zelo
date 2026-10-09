import type {
  ChannelPhase,
  ChannelStats,
  ClientMsg,
  FrameMsg,
  ModoModelo,
  ServerMsg,
} from "@zelo/protocol";
import { useCallback, useEffect, useRef, useState } from "react";

export interface ChannelView {
  phase: ChannelPhase;
  detail?: string;
  frame?: FrameMsg;
  stats?: ChannelStats;
}

export interface ZeloState {
  connected: boolean;
  channels: number;
  model: string;
  device: string;
  fonte: string;
  modo: ModoModelo;
  hibridoDisponivel: boolean;
  views: Map<number, ChannelView>;
}

const WS_URL = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

/**
 * Conexão única com o gateway. Frames chegam já com as caixas daquele frame.
 * "Último frame vence": o estado guarda só o frame mais recente por canal.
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
          if (msg.type === "hello") {
            return {
              ...s,
              channels: msg.channels,
              model: msg.model,
              device: msg.device,
              fonte: msg.fonte,
              modo: msg.modo,
              hibridoDisponivel: msg.hibridoDisponivel,
            };
          }
          if (msg.type === "modo") return { ...s, modo: msg.modo };
          const views = new Map(s.views);
          if (msg.type === "frame") {
            views.set(msg.channel, { phase: "streaming", frame: msg, stats: msg.stats });
          } else if (msg.type === "phase") {
            const prev = views.get(msg.channel);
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
