import type { ClientMsg, TipoZona, ZonasCamera } from "@zelo/protocol";
import { Bell, Siren } from "lucide-react";
import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { COR_ZONA } from "@/lib/desenho";
import { tocaTeste } from "@/lib/som";

export const NOME_ZONA: Record<TipoZona, string> = { invasao: "Invasão", campainha: "Campainha" };
const TIPOS = ["invasao", "campainha"] as const;

interface Props {
  channel: number;
  zonas: ZonasCamera | undefined;
  desligadas: TipoZona[];
  editando: TipoZona | null; // zona aberta no desenho, se houver
  ignoradas: number; // caixas "não é pessoa" marcadas nesta câmera
  ignorando: boolean; // modo de marcar/desmarcar ligado
  onIgnorando: (v: boolean) => void;
  conectado: boolean;
  onEditar: (tipo: TipoZona) => void;
  send: (msg: ClientMsg) => void;
}

/**
 * Zonas de uma câmera: cada zona salva tem a sua chave (ligar/desligar sem apagar — de dia
 * só a campainha, de noite a invasão também) e o toque no nome abre o desenho. Os dois
 * botões de teste disparam o alerta de verdade (aviso no celular com a foto de agora + som
 * neste painel), marcado como teste. Nada roda parado: só reage a toque.
 */
export function ZonasBarra({
  channel,
  zonas,
  desligadas,
  editando,
  ignoradas,
  ignorando,
  onIgnorando,
  conectado,
  onEditar,
  send,
}: Props) {
  const [testado, setTestado] = useState<TipoZona | null>(null);
  useEffect(() => {
    if (!testado) return;
    const t = setTimeout(() => setTestado(null), 4000);
    return () => clearTimeout(t);
  }, [testado]);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="text-muted-foreground">Zonas</span>
      {TIPOS.map((tipo) => {
        const salva = Boolean(zonas?.[tipo]);
        const ligada = salva && !desligadas.includes(tipo);
        return (
          <span key={tipo} className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={editando === tipo}
              onClick={() => onEditar(tipo)}
              title={salva ? `Redesenhar a zona de ${NOME_ZONA[tipo].toLowerCase()}` : "Desenhar esta zona"}
              className={`min-h-11 rounded-full border px-3.5 md:min-h-8 md:px-3 ${salva ? "" : "border-dashed"} ${
                salva && !ligada && editando !== tipo ? "opacity-60" : ""
              }`}
              style={
                editando === tipo
                  ? { background: COR_ZONA[tipo], color: "#000", borderColor: "transparent", fontWeight: 600 }
                  : { borderColor: COR_ZONA[tipo] }
              }
            >
              {salva ? NOME_ZONA[tipo] : `+ ${NOME_ZONA[tipo]}`}
            </button>
            {salva && (
              <>
                <Switch
                  checked={ligada}
                  disabled={!conectado}
                  onCheckedChange={(v) => send({ type: "zonaLigar", channel, zona: tipo, ligada: v })}
                  aria-label={`${NOME_ZONA[tipo]} ${ligada ? "ligada" : "desligada"}`}
                />
                <span className={ligada ? "text-[color:var(--color-ok)]" : "font-semibold text-[color:var(--color-danger)]"}>
                  {ligada ? "ligada" : "desligada: não alerta"}
                </span>
              </>
            )}
          </span>
        );
      })}
      <button
        type="button"
        aria-pressed={ignorando}
        onClick={() => onIgnorando(!ignorando)}
        title="Marcar na imagem uma caixa que não é pessoa, veículo nem cachorro (telha, prateleira, placa): ela deixa de ser detectada ali"
        className={`min-h-11 rounded-lg border px-3 md:min-h-8 md:px-2.5 ${
          ignorando ? "border-transparent bg-foreground font-semibold text-background" : "text-muted-foreground"
        }`}
      >
        não é pessoa/veículo{ignoradas ? ` · ${ignoradas}` : ""}
      </button>
      <span
        className="flex basis-full items-center gap-1.5 md:ml-auto md:basis-auto"
        title="Manda o alerta de teste aos celulares inscritos, com a foto de agora, e toca o som neste painel"
      >
        <span className="text-muted-foreground">testar</span>
        {(["campainha", "invasao"] as const).map((tipo) => (
          <button
            key={tipo}
            type="button"
            disabled={!conectado || testado === tipo}
            data-som
            onClick={() => {
              void tocaTeste(tipo); // o som sai já, dentro do toque (o iPhone só deixa assim)
              send({ type: "zonaTestar", channel, zona: tipo });
              setTestado(tipo);
            }}
            className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 disabled:opacity-60 md:min-h-8 md:flex-none md:px-2.5"
            style={{ borderColor: COR_ZONA[tipo] }}
          >
            {tipo === "invasao" ? <Siren className="h-4 w-4" aria-hidden /> : <Bell className="h-4 w-4" aria-hidden />}
            {testado === tipo ? "enviado" : NOME_ZONA[tipo].toLowerCase()}
          </button>
        ))}
      </span>
    </div>
  );
}
