import { aspectoDoQuadro } from "@/lib/quadro";
import { ImageOff, Play } from "lucide-react";
import { useRef } from "react";
import { Switch } from "@/components/ui/switch";
import { useImagemNoCanvas } from "@/lib/desenho";
import type { ChannelView } from "@/lib/useZeloSocket";

interface Props {
  channel: number;
  nome: string;
  view: ChannelView | undefined;
  detectando: boolean;
  vaiSair: number | undefined; // câmera que perde a detecção se esta ligar (teto atingido)
  maxDeteccoes: number;
  denso?: boolean; // duas por linha no celular: só o nome e o ponto de estado sobre a foto
  pessoas: boolean;
  veiculos: boolean;
  onDetectar: (enabled: boolean) => void;
  onToggle: (group: "pessoas" | "veiculos", enabled: boolean) => void;
  onAbrir: () => void;
}

const hora = (ts: number) =>
  new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * Câmera fechada: mostra o último quadro (PNG tirado quando o ao vivo dela foi
 * encerrado). Não abre conexão nenhuma; clicar abre a câmera ao vivo.
 */
export function SnapshotCard({
  nome,
  view,
  detectando,
  vaiSair,
  maxDeteccoes,
  denso = false,
  pessoas,
  veiculos,
  onDetectar,
  onToggle,
  onAbrir,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const foto = view?.snapshot;
  // mesma proporção do ao vivo: a das Intelbras, salvo câmera de duas lentes (lib/quadro.ts)
  const { aspecto, alta } = aspectoDoQuadro(foto?.width, foto?.height);
  // JPEG (leve) quando existe; fotos antigas, de antes do JPEG, só têm PNG.
  useImagemNoCanvas(
    canvasRef,
    foto?.jpeg ?? foto?.png,
    foto?.jpeg ? "image/jpeg" : "image/png",
    foto?.boxes,
  );

  const semSinal = detectando && view?.phaseDet === "erro";
  const status = semSinal
    ? { texto: "sem sinal", cor: "bg-[color:var(--color-danger)]" }
    : detectando
      ? { texto: "detectando", cor: "bg-[color:var(--color-ok)]" }
      : { texto: "sem detecção", cor: "bg-muted-foreground/60" };

  return (
    <div className={`flex flex-col overflow-hidden rounded-lg border bg-card ${alta ? "row-span-2" : ""}`}>
      <button
        type="button"
        onClick={onAbrir}
        className="group relative bg-black text-left"
        style={{ aspectRatio: aspecto }}
        title="Abrir esta câmera ao vivo"
      >
        <canvas ref={canvasRef} className="h-full w-full object-contain" />
        {!foto && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageOff className="h-8 w-8" />
            <span className="text-sm">Sem imagem ainda</span>
            <span className="text-xs opacity-70">Abra a câmera para ver</span>
          </div>
        )}
        <span className="absolute left-1.5 top-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1.5 rounded bg-black/65 px-2 py-0.5 text-xs font-medium text-white">
          <span className={`h-2 w-2 shrink-0 rounded-full ${status.cor}`} aria-hidden />
          <span className="truncate">{nome}</span>
          <span className={`font-normal text-white/75 ${denso ? "hidden sm:inline" : ""}`}>· {status.texto}</span>
        </span>
        {foto && (
          <span
            className={`absolute bottom-1.5 left-1.5 rounded bg-black/65 px-2 py-0.5 text-[11px] text-white/80 ${
              denso ? "hidden sm:inline" : ""
            }`}
          >
            foto das {hora(foto.ts)}
          </span>
        )}
        <span className="absolute inset-0 hidden items-center justify-center bg-black/30 group-hover:flex">
          <span className="flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-sm text-white">
            <Play className="h-4 w-4" /> Ao vivo
          </span>
        </span>
      </button>

      {/* No celular estas chaves ficam em Ajustes: aqui é só a imagem. */}
      {(
        <div className="hidden flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-3 py-2 text-xs lg:flex">
          <label
            className="flex items-center gap-2"
            title={
              !detectando && vaiSair !== undefined
                ? `Máximo de ${maxDeteccoes} câmeras com detecção: ligar aqui desliga a câmera ${vaiSair}`
                : "Detecção em segundo plano, mesmo com o painel fechado"
            }
          >
            <span className="font-medium">Detecção</span>
            <Switch
              checked={detectando}
              onCheckedChange={onDetectar}
            />
          </label>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2">
              <span className="text-[color:var(--color-ok)]">Pessoas</span>
              <Switch
                checked={pessoas}
                disabled={!detectando}
                onCheckedChange={(v) => onToggle("pessoas", v)}
              />
            </label>
            <label className="flex items-center gap-2">
              <span>Veículos</span>
              <Switch
                checked={veiculos}
                disabled={!detectando}
                onCheckedChange={(v) => onToggle("veiculos", v)}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
