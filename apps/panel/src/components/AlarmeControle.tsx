import type { AgendaMsg, AlarmeMsg, ClientMsg } from "@zelo/protocol";
import { Shield, ShieldOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AgendaAlarme } from "./AgendaAlarme";

/** Quanto o "confirmar desarme" espera o segundo toque. */
const CONFIRMACAO_MS = 5_000;

interface Props {
  // "barra": estado + ARMAR/DESARMAR em linha, no cabeçalho do PC.
  // "pagina": a seção do alarme (botões grandes para o polegar, agenda embaixo).
  variante: "barra" | "pagina";
  alarme: AlarmeMsg | null;
  agenda?: AgendaMsg | null;
  conectado: boolean;
  send: (msg: ClientMsg) => void;
}

const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/**
 * Armar/desarmar a central de alarme. Nenhum timer aqui: o gateway acompanha a central
 * enquanto o painel está visível e manda o estado pelo WebSocket. **O que aparece é o que a
 * central disse**: o toque só põe o carregando; ARMADO/DESARMADO vem da confirmação dela.
 * Desarmar pede dois toques.
 */
export function AlarmeControle({ variante, alarme, agenda = null, conectado, send }: Props) {
  const [confirmando, setConfirmando] = useState(false);
  const desistir = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(desistir.current), []);

  const aguardando = alarme?.aguardando ?? null;
  const ocupado = aguardando !== null;
  const situacao = alarme?.situacao ?? null;
  const armado = situacao === "armado";

  const armar = () => send({ type: "alarme", pedido: "armar" });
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

  const giro = (
    <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
  );
  const textoEstado =
    aguardando === "ler" && !situacao ? "ALARME…" : armado ? "ARMADO" : situacao === "desarmado" ? "DESARMADO" : "ALARME —";
  const textoArmar = aguardando === "armar" ? "ARMANDO" : "ARMAR";
  const textoDesarmar = aguardando === "desarmar" ? "DESARMANDO" : confirmando ? "CONFIRMAR" : "DESARMAR";
  const lida = alarme?.lidaEm
    ? `acompanhando a central · lida às ${hora(alarme.lidaEm)}`
    : "central ainda não lida";

  const avisos = (
    <>
      {alarme?.falha && !ocupado && (
        <p role="alert" className="text-[color:var(--color-danger)]">
          {alarme.falha}
        </p>
      )}
      {armado && (alarme?.setoresAnulados.length ?? 0) > 0 && !ocupado && (
        <p role="status" className="text-[color:var(--color-warn)]">
          Armado com setor {alarme?.setoresAnulados.join(", ")} anulado (estava aberto e fica fora da proteção
          até desarmar).
        </p>
      )}
    </>
  );

  if (variante === "barra") {
    const botao = "flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold disabled:opacity-50";
    return (
      <div className="flex items-center gap-2" aria-label="Alarme">
        <span
          role="status"
          aria-live="polite"
          title={lida}
          className={`flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold ${
            armado ? "bg-[color:var(--color-ok)] text-black" : "bg-muted text-muted-foreground"
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${armado ? "bg-black" : "bg-muted-foreground"}`} />
          {textoEstado}
        </span>
        <button
          type="button"
          disabled={ocupado || !conectado}
          aria-busy={aguardando === "armar"}
          onClick={armar}
          className={`${botao} border-[color:var(--color-ok)] text-[color:var(--color-ok)]`}
        >
          {aguardando === "armar" && giro}
          {textoArmar}
        </button>
        <button
          type="button"
          disabled={ocupado || !conectado}
          aria-busy={aguardando === "desarmar"}
          onClick={desarmar}
          className={`${botao} ${confirmando ? "border-[color:var(--color-warn)] text-[color:var(--color-warn)]" : "text-foreground"}`}
        >
          {aguardando === "desarmar" && giro}
          {textoDesarmar}
        </button>
        {(alarme?.falha || (armado && (alarme?.setoresAnulados.length ?? 0) > 0)) && !ocupado && (
          <span
            className="max-w-56 truncate text-xs text-[color:var(--color-warn)]"
            title={alarme?.falha ?? `Setor ${alarme?.setoresAnulados.join(", ")} anulado`}
          >
            {alarme?.falha ?? `setor ${alarme?.setoresAnulados.join(", ")} anulado`}
          </span>
        )}
      </div>
    );
  }

  const Icone = armado ? Shield : ShieldOff;
  return (
    <div className="flex flex-col gap-4 text-sm" aria-label="Alarme">
      <section
        role="status"
        aria-live="polite"
        className={`flex items-center gap-3 rounded-xl p-4 ${
          armado ? "bg-[color:var(--color-ok)] text-black" : "bg-muted text-foreground"
        }`}
      >
        <Icone className="h-9 w-9 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="text-2xl font-bold leading-tight tracking-tight">{textoEstado}</p>
          <p className={`text-xs ${armado ? "text-black/70" : "text-muted-foreground"}`}>{lida}</p>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={ocupado || !conectado}
          aria-busy={aguardando === "armar"}
          onClick={armar}
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-[color:var(--color-ok)] text-base font-bold text-black disabled:opacity-50"
        >
          {aguardando === "armar" && giro}
          {textoArmar}
        </button>
        <button
          type="button"
          disabled={ocupado || !conectado}
          aria-busy={aguardando === "desarmar"}
          onClick={desarmar}
          className={`flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 text-base font-bold disabled:opacity-50 ${
            confirmando ? "border-[color:var(--color-warn)] text-[color:var(--color-warn)]" : "text-foreground"
          }`}
        >
          {aguardando === "desarmar" && giro}
          {textoDesarmar}
        </button>
      </div>
      {confirmando && (
        <p role="status" className="-mt-2 text-xs text-[color:var(--color-warn)]">
          Toque de novo em CONFIRMAR para desarmar.
        </p>
      )}
      {avisos}

      <button
        type="button"
        disabled={ocupado || !conectado}
        onClick={() => send({ type: "alarme", pedido: "atualizar" })}
        className="min-h-11 self-start rounded-lg border px-4 text-muted-foreground disabled:opacity-50"
      >
        {aguardando === "ler" ? "lendo a central…" : "ler a central de novo"}
      </button>

      <section className="rounded-lg border p-3" aria-labelledby="al-agenda">
        <h2 id="al-agenda" className="mb-2 font-semibold">
          Agenda
        </h2>
        <AgendaAlarme agenda={agenda} conectado={conectado} send={send} />
      </section>
    </div>
  );
}
