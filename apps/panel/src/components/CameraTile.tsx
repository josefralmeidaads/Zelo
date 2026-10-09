import { Loader2, VideoOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { desenha } from "@/lib/desenho";
import type { ChannelView, QuadroAoVivo } from "@/lib/useZeloSocket";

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
  assinar: (channel: number, cb: (q: QuadroAoVivo) => void) => () => void;
  onToggle: (group: "pessoas" | "veiculos", enabled: boolean) => void;
}

/** Vídeo ao vivo de uma câmera (só existe enquanto alguém a está vendo). */
export function CameraTile({
  channel,
  view,
  pessoas,
  veiculos,
  detectando,
  assinar,
  onToggle,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [temQuadro, setTemQuadro] = useState(false);

  // Quadros chegam fora do React: decodifica o JPEG fora da thread principal
  // (createImageBitmap) e pinta direto no canvas. Se chegar quadro com o anterior
  // ainda decodificando, guarda só o mais novo ("último frame vence").
  useEffect(() => {
    let vivo = true;
    let ocupado = false;
    let pendente: QuadroAoVivo | null = null;
    let primeiro = true;
    setTemQuadro(false);

    const pinta = async (q: QuadroAoVivo) => {
      ocupado = true;
      try {
        const blob = new Blob([q.jpeg as Uint8Array<ArrayBuffer>], { type: "image/jpeg" });
        const bmp = await createImageBitmap(blob);
        if (vivo && canvasRef.current) desenha(canvasRef.current, bmp, q.header.boxes);
        bmp.close();
        if (vivo && primeiro) {
          primeiro = false;
          setTemQuadro(true);
        }
      } catch {
        /* quadro corrompido: espera o próximo */
      } finally {
        ocupado = false;
        const p = pendente;
        pendente = null;
        if (p && vivo) void pinta(p);
      }
    };

    const cancela = assinar(channel, (q) => {
      if (ocupado) pendente = q;
      else void pinta(q);
    });
    return () => {
      vivo = false;
      cancela();
    };
  }, [channel, assinar]);

  const streaming = view?.phase === "streaming" && temQuadro;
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
