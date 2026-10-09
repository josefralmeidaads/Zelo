import { Loader2, VideoOff } from "lucide-react";
import { useRef } from "react";
import { Switch } from "@/components/ui/switch";
import { useImagemNoCanvas } from "@/lib/desenho";
import type { ChannelView } from "@/lib/useZeloSocket";

const PHASE_LABEL: Record<string, string> = {
  conectando: "Conectando…",
  autenticando: "Autenticando…",
  streaming: "",
  erro: "Sem sinal",
  parado: "Parado",
};

interface Props {
  channel: number;
  view: ChannelView | undefined;
  pessoas: boolean;
  veiculos: boolean;
  detectando: boolean; // câmera escolhida para detecção (máx. 4)
  onToggle: (group: "pessoas" | "veiculos", enabled: boolean) => void;
}

/** Vídeo ao vivo de uma câmera (só existe enquanto alguém a está vendo). */
export function CameraTile({ channel, view, pessoas, veiculos, detectando, onToggle }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useImagemNoCanvas(canvasRef, view?.frame?.jpeg, "image/jpeg", view?.frame?.boxes);

  const streaming = view?.phase === "streaming" && view.frame;
  const stats = view?.stats;

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border bg-card">
      {/* área de vídeo */}
      <div className="relative aspect-video bg-black">
        <canvas ref={canvasRef} className="h-full w-full object-contain" />
        {!streaming && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            {view?.phase === "erro" ? (
              <VideoOff className="h-8 w-8" />
            ) : (
              <Loader2 className="h-8 w-8 animate-spin" />
            )}
            <span className="text-sm">{PHASE_LABEL[view?.phase ?? "parado"] || "…"}</span>
            {view?.detail && view.phase === "erro" && (
              <span className="max-w-[80%] truncate text-xs opacity-60">{view.detail}</span>
            )}
          </div>
        )}
        <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
          Canal {channel}
        </span>
      </div>

      {/* legenda / métricas */}
      <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
          {stats ? (
            <>
              <Metric label={`${stats.width}×${stats.height}`} />
              <Metric label={`${stats.fps} fps`} />
              <Metric label={stats.codec.toUpperCase()} />
              <Metric label={`dec ${stats.decodeMs}ms`} />
              <Metric label={`enc ${stats.encodeMs}ms`} />
              <Metric label={`inf ${stats.inferMs}ms`} />
              <Metric label={`${stats.detectFps} det/s`} />
              {/* "yolo26s_int8" -> "26s int8": cabe na legenda e mostra a troca dia/noite */}
              <Metric label={stats.model.replace(/^yolo/, "").replace(/_/g, " ")} />
              <Metric label={stats.device} highlight />
            </>
          ) : (
            <span className="opacity-50">—</span>
          )}
        </div>
      </div>

      {/* chaves de detecção */}
      <div className="flex items-center justify-end gap-4 border-t px-3 py-2 text-xs">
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
  );
}

function Metric({ label, highlight }: { label: string; highlight?: boolean }) {
  return (
    <span className={highlight ? "font-semibold text-foreground" : ""}>{label}</span>
  );
}
