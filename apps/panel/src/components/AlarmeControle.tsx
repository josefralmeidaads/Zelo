import type { AgendaMsg, AlarmeMsg, ClientMsg } from "@zelo/protocol";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AgendaAlarme } from "./AgendaAlarme";

/** Quanto o "confirmar desarme" espera o segundo toque. */
const CONFIRMACAO_MS = 5_000;

interface Props {
  alarme: AlarmeMsg | null;
  agenda: AgendaMsg | null;
  conectado: boolean;
  children?: ReactNode; // controles extras na mesma linha (avisos)
  send: (msg: ClientMsg) => void;
}

const hora = (ms: number) =>
  new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/**
 * Armar/desarmar a central de alarme. Custo zero parado: nenhum timer de consulta.
 * Pede a leitura ao conectar e ao voltar a ficar visível (o gateway responde do cache
 * se leu há menos de 20 s). **O que aparece é o que a central disse**: o toque só põe
 * o carregando; ARMADO/DESARMADO vem da confirmação dela. Desarmar pede dois toques.
 */
export function AlarmeControle({ alarme, agenda, conectado, send, children }: Props) {
  const [confirmando, setConfirmando] = useState(false);
  const desistir = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!conectado) return;
    send({ type: "alarme", pedido: "ver" });
    const aoVoltar = () => {
      if (document.visibilityState === "visible") send({ type: "alarme", pedido: "ver" });
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => document.removeEventListener("visibilitychange", aoVoltar);
  }, [conectado, send]);

  useEffect(() => () => clearTimeout(desistir.current), []);

  const aguardando = alarme?.aguardando ?? null;
  const ocupado = aguardando !== null;
  const situacao = alarme?.situacao ?? null;

  const desarmar = () => {
    clearTimeout(desistir.current);
    if (!confirmando) {
      setConfirmando(true);
      desistir.current = setTimeout(() => setConfirmando(false), CONFIRMACAO_MS);
      return;
    }
    setConfirmando(false);
    send({ type: "alarme", pedido: "desarmar" });
  };

  const botao =
    "flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold disabled:opacity-50";
  const giro = (
    <span
      aria-hidden
      className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Alarme">
      <span
        role="status"
        aria-live="polite"
        title={alarme?.lidaEm ? `central lida às ${hora(alarme.lidaEm)}` : "central ainda não lida"}
        className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold ${
          situacao === "armado"
            ? "bg-[color:var(--color-ok)] text-black"
            : "bg-muted text-muted-foreground"
        }`}
      >
        <span
          className={`h-2 w-2 rounded-full ${situacao === "armado" ? "bg-black" : "bg-muted-foreground"}`}
        />
        {aguardando === "ler" && !situacao
          ? "ALARME…"
          : situacao === "armado"
            ? "ARMADO"
            : situacao === "desarmado"
              ? "DESARMADO"
              : "ALARME —"}
      </span>

      <button
        type="button"
        disabled={ocupado || !conectado}
        aria-busy={aguardando === "armar"}
        onClick={() => send({ type: "alarme", pedido: "armar" })}
        className={`${botao} border-[color:var(--color-ok)] text-[color:var(--color-ok)]`}
      >
        {aguardando === "armar" && giro}
        {aguardando === "armar" ? "ARMANDO" : "ARMAR"}
      </button>

      <button
        type="button"
        disabled={ocupado || !conectado}
        aria-busy={aguardando === "desarmar"}
        onClick={desarmar}
        className={`${botao} ${
          confirmando
            ? "border-[color:var(--color-warn)] text-[color:var(--color-warn)]"
            : "text-foreground"
        }`}
      >
        {aguardando === "desarmar" && giro}
        {aguardando === "desarmar" ? "DESARMANDO" : confirmando ? "CONFIRMAR" : "DESARMAR"}
      </button>

      <button
        type="button"
        disabled={ocupado || !conectado}
        onClick={() => send({ type: "alarme", pedido: "atualizar" })}
        title="Ler a central de novo"
        className="text-xs text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
      >
        {aguardando === "ler" ? "lendo…" : "atualizar"}
      </button>

      <AgendaAlarme agenda={agenda} conectado={conectado} send={send} />
      {children}

      {alarme?.falha && !ocupado && (
        <span role="alert" className="basis-full text-xs text-[color:var(--color-danger)]">
          {alarme.falha}
        </span>
      )}
      {situacao === "armado" && (alarme?.setoresAnulados.length ?? 0) > 0 && !ocupado && (
        <span role="status" className="basis-full text-xs text-[color:var(--color-warn)]">
          Armado com setor {alarme?.setoresAnulados.join(", ")} anulado (estava aberto e fica fora
          da proteção até desarmar).
        </span>
      )}
    </div>
  );
}
