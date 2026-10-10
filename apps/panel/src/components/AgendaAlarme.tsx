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
  const [aberta, setAberta] = useState(false);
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
      <button
        type="button"
        onClick={() => setAberta((a) => !a)}
        aria-expanded={aberta}
        title="Armar e desarmar sozinho em horários fixos (horário de Brasília)"
        className="min-h-8 px-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
      >
        agenda
        {proxItem && proxima ? ` · ${proxItem.acao === "armar" ? "arma" : "desarma"} ${quando(proxima.em)}` : ""}
      </button>

      {aberta && (
        <div className="basis-full rounded-md border p-2 text-xs" aria-label="Agenda do alarme">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-muted-foreground">
            <span>Horário de Brasília</span>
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
              <li key={i.id} className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => muda(i.id, { acao: i.acao === "armar" ? "desarmar" : "armar" })}
                  title="Trocar entre armar e desarmar"
                  className={`w-20 rounded border px-2 py-1 font-semibold ${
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
                  className="rounded border bg-transparent px-1.5 py-1 [color-scheme:dark]"
                />
                <div className="flex gap-0.5" role="group" aria-label="Dias da semana">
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
                        className={`h-6 w-6 rounded ${
                          on ? "bg-[color:var(--color-ok)] font-semibold text-black" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {letra}
                      </button>
                    );
                  })}
                </div>
                <span className="text-muted-foreground">{resumoDias(i.dias)}</span>
                <label className="flex items-center gap-1 text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={i.ativo}
                    onChange={(e) => muda(i.id, { ativo: e.target.checked })}
                  />
                  ativo
                </label>
                <button
                  type="button"
                  onClick={() => remove(i.id)}
                  className="text-muted-foreground hover:text-[color:var(--color-danger)]"
                  aria-label="Remover horário"
                >
                  remover
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => adiciona("armar")} className="rounded border px-2 py-1">
              + armar
            </button>
            <button type="button" onClick={() => adiciona("desarmar")} className="rounded border px-2 py-1">
              + desarmar
            </button>
            {sujo && (
              <>
                <button
                  type="button"
                  disabled={!conectado}
                  onClick={salvar}
                  className="rounded bg-[color:var(--color-ok)] px-3 py-1 font-semibold text-black disabled:opacity-50"
                >
                  Salvar
                </button>
                <button type="button" onClick={descartar} className="text-muted-foreground">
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
