import { CLASS_COLOR, type FrameMsg } from "@zelo/protocol";
import { Loader2, VideoOff } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ChannelView } from "@/lib/useZeloSocket";
import { Switch } from "@/components/ui/switch";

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
  onToggle: (group: "pessoas" | "veiculos", enabled: boolean) => void;
}

/**
 * Um frame é desenhado no <canvas> e o overlay (caixas + rótulo) é pintado por
 * cima, no navegador — texto nítido em qualquer tamanho. Vídeo e caixas vêm do
 * mesmo frame, então nunca ficam dessincronizados.
 */
export function CameraTile({ channel, view, pessoas, veiculos, onToggle }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const frame = view?.frame;
    const canvas = canvasRef.current;
    if (!frame || !canvas) return;

    const img = imgRef.current ?? new Image();
    imgRef.current = img;
    img.onload = () => draw(canvas, img, frame);
    img.src = `data:image/jpeg;base64,${frame.jpeg}`;
  }, [view?.frame]);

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
          <Switch checked={pessoas} onCheckedChange={(v) => onToggle("pessoas", v)} />
        </label>
        <label className="flex items-center gap-2">
          <span>Veículos</span>
          <Switch checked={veiculos} onCheckedChange={(v) => onToggle("veiculos", v)} />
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

function draw(canvas: HTMLCanvasElement, img: HTMLImageElement, frame: FrameMsg) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(img, 0, 0, w, h);

  const fontSize = Math.max(16, Math.round(h * 0.045));
  ctx.lineWidth = Math.max(2, Math.round(h * 0.004));
  ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textBaseline = "top";

  for (const b of frame.boxes) {
    const color = CLASS_COLOR[b.cls];
    const x = b.x * w;
    const y = b.y * h;
    const bw = b.w * w;
    const bh = b.h * h;

    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, bw, bh);

    // rótulo grande com fundo para contraste
    const text = b.cls;
    const padX = fontSize * 0.3;
    const tw = ctx.measureText(text).width + padX * 2;
    const th = fontSize * 1.25;
    const ly = y - th < 0 ? y : y - th;
    ctx.fillStyle = color;
    ctx.fillRect(x, ly, tw, th);
    ctx.fillStyle = b.cls === "PESSOA" ? "#ffffff" : "#000000";
    ctx.fillText(text, x + padX, ly + th * 0.12);
  }
}
