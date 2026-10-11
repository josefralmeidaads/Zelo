import type { AgendaItem, AgendaMsg, ClientMsg } from "@zelo/protocol";
import { useEffect, useState } from "react";

const FUSO = "America/Sao_Paulo";
const DIAS = ["D", "S", "T", "Q", "Q", "S", "S"];
const NOMES_DIA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const UTEIS = [1, 2, 3, 4, 5];

const novoId = () => Math.random().toString(36).slice(2, 10);

/** "seg 18:00" no fuso de Brasília. */
function quando(ms: number): string {
  const d = new Date(ms);
  const dia = d.toLocaleDateString("pt-BR", { timeZone: FUSO, weekday: "short" }).replace(".", "");
  const h = d.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
  return `${dia} ${h}`;
}

function resumoDias(dias: number[]): string {
  const k = [...dias].sort().join();
  if (k === "0,1,2,3,4,5,6") return "todo dia";
  if (k === "1,2,3,4,5") return "seg a sex";
  if (k === "0,6") return "fim de semana";
  return dias.map((d) => NOMES_DIA[d]).join(", ");
}

interface Props {
  agenda: AgendaMsg | null;
  conectado: boolean;
  send: (msg: ClientMsg) => void;
}

/**
 * Agenda do alarme: armar/desarmar sozinho em dias e horário fixos (Brasília).
 * Quem dispara é o gateway (um timer até o próximo item), com o painel fechado.
 * Aqui só se edita a lista e salva de uma vez; nenhum timer no painel.
 */
export function AgendaAlarme({ agenda, conectado, send }: Props) {
  const [itens, setItens] = useState<AgendaItem[]>([]);
  const [sujo, setSujo] = useState(false);

  // Lista do gateway é a verdade; só substitui o rascunho se não houver edição pendente.
  useEffect(() => {
    if (!sujo) setItens(agenda?.itens ?? []);
  }, [agenda, sujo]);

  const muda = (id: string, parte: Partial<AgendaItem>) => {
    setItens((xs) => xs.map((x) => (x.id === id ? { ...x, ...parte } : x)));
    setSujo(true);
  };
  const adiciona = (acao: AgendaItem["acao"]) => {
    const hora = acao === "armar" ? "18:00" : "08:00";
    setItens((xs) => [...xs, { id: novoId(), dias: UTEIS, hora, acao, ativo: true }]);
    setSujo(true);
  };
  const remove = (id: string) => {
    setItens((xs) => xs.filter((x) => x.id !== id));
    setSujo(true);
  };
  const salvar = () => {
    send({ type: "agenda", itens });
    setSujo(false);
  };
  const descartar = () => {
    setItens(agenda?.itens ?? []);
    setSujo(false);
  };

  const proxima = agenda?.proxima;
  const proxItem = proxima && agenda?.itens.find((i) => i.id === proxima.id);
  const ultima = agenda?.ultima;

  return (
    <>
      {(
        <div className="text-sm md:text-xs" aria-label="Agenda do alarme">
          <div className="mb-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>
              Arma e desarma sozinho em horários fixos (horário de Brasília).
              {proxItem && proxima
                ? ` Próximo: ${proxItem.acao === "armar" ? "armar" : "desarmar"} ${quando(proxima.em)}.`
                : ""}
            </span>
            {ultima && (
              <span className={ultima.ok ? "" : "text-[color:var(--color-danger)]"}>
                · último: {ultima.acao === "armar" ? "armar" : "desarmar"} {quando(ultima.em)}{" "}
                {ultima.ok ? "ok" : `— ${ultima.falha ?? "falhou"}`}
              </span>
            )}
          </div>

          {itens.length === 0 && <p className="mb-2 text-muted-foreground">Nenhum horário.</p>}

          <ul className="flex flex-col gap-2">
            {itens.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 md:border-0 md:p-0">
                <button
                  type="button"
                  onClick={() => muda(i.id, { acao: i.acao === "armar" ? "desarmar" : "armar" })}
                  title="Trocar entre armar e desarmar"
                  className={`min-h-11 w-28 rounded-lg border px-2 font-semibold md:min-h-8 md:w-24 ${
                    i.acao === "armar"
                      ? "border-[color:var(--color-ok)] text-[color:var(--color-ok)]"
                      : "text-foreground"
                  }`}
                >
                  {i.acao === "armar" ? "ARMAR" : "DESARMAR"}
                </button>
                <input
                  type="time"
                  value={i.hora}
                  onChange={(e) => e.target.value && muda(i.id, { hora: e.target.value })}
                  aria-label="Horário"
                  className="min-h-11 rounded-lg border bg-transparent px-2 text-base [color-scheme:dark] md:min-h-8 md:text-xs"
                />
                <div className="flex basis-full gap-1 md:basis-auto md:gap-0.5" role="group" aria-label="Dias da semana">
                  {DIAS.map((letra, d) => {
                    const on = i.dias.includes(d);
                    return (
                      <button
                        key={NOMES_DIA[d]}
                        type="button"
                        aria-pressed={on}
                        title={NOMES_DIA[d]}
                        onClick={() => {
                          const dias = on ? i.dias.filter((x) => x !== d) : [...i.dias, d].sort();
                          if (dias.length) muda(i.id, { dias });
                        }}
                        className={`h-11 flex-1 rounded-lg md:h-7 md:w-7 md:flex-none ${
                          on ? "bg-[color:var(--color-ok)] font-semibold text-black" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {letra}
                      </button>
                    );
                  })}
                </div>
                <span className="text-muted-foreground">{resumoDias(i.dias)}</span>
                <label className="flex min-h-11 items-center gap-2 text-muted-foreground md:min-h-8">
                  <input
                    type="checkbox"
                    className="h-5 w-5 md:h-4 md:w-4"
                    checked={i.ativo}
                    onChange={(e) => muda(i.id, { ativo: e.target.checked })}
                  />
                  ativo
                </label>
                <button
                  type="button"
                  onClick={() => remove(i.id)}
                  className="ml-auto min-h-11 px-2 text-muted-foreground hover:text-[color:var(--color-danger)] md:min-h-8"
                  aria-label="Remover horário"
                >
                  remover
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => adiciona("armar")} className="min-h-11 rounded-lg border px-3 md:min-h-8">
              + armar
            </button>
            <button type="button" onClick={() => adiciona("desarmar")} className="min-h-11 rounded-lg border px-3 md:min-h-8">
              + desarmar
            </button>
            {sujo && (
              <>
                <button
                  type="button"
                  disabled={!conectado}
                  onClick={salvar}
                  className="min-h-11 rounded-lg bg-[color:var(--color-ok)] px-5 font-semibold text-black disabled:opacity-50 md:min-h-8"
                >
                  Salvar
                </button>
                <button type="button" onClick={descartar} className="min-h-11 px-2 text-muted-foreground md:min-h-8">
                  descartar
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
