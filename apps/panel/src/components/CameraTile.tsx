import { MAX_DETECCOES } from "@zelo/protocol";
import { Loader2, Lock, VideoOff } from "lucide-react";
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
  nome: string;
  view: ChannelView | undefined;
  pessoas: boolean;
  veiculos: boolean;
  detectando: boolean; // câmera escolhida para detecção (máx. 4)
  compacto?: boolean; // controles ocultos: só o vídeo (sem métricas nem chaves)
  assinar: (channel: number, cb: (q: QuadroAoVivo) => void) => () => void;
  onToggle: (group: "pessoas" | "veiculos", enabled: boolean) => void;
}

/** Vídeo ao vivo de uma câmera (só existe enquanto alguém a está vendo). */
export function CameraTile({
  channel,
  nome,
  view,
  pessoas,
  veiculos,
  detectando,
  compacto = false,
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
          {nome}
        </span>
      </div>

      {/* legenda / métricas */}
      {!compacto && (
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
      )}

      {/* chaves de detecção; sem detecção nesta câmera: travadas (cinza, cadeado) */}
      {compacto ? null : detectando ? (
        <div className="flex items-center justify-end gap-4 border-t px-3 py-2 text-xs">
          <label className="flex items-center gap-2">
            <span className="text-[color:var(--color-ok)]">Pessoas</span>
            <Switch
              checked={pessoas}
              onCheckedChange={(v) => onToggle("pessoas", v)}
            />
          </label>
          <label className="flex items-center gap-2">
            <span>Veículos</span>
            <Switch
              checked={veiculos}
              onCheckedChange={(v) => onToggle("veiculos", v)}
            />
          </label>
        </div>
      ) : (
        <Travada />
      )}
    </div>
  );
}

/** Chaves cinza com cadeado; o toque só explica o porquê (sem timer quando parado). */
function Travada() {
  const [aviso, setAviso] = useState(false);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(false), 4000);
    return () => clearTimeout(t);
  }, [aviso]);
  const pilula = (
    <span aria-hidden className="inline-flex h-5 w-9 items-center rounded-full bg-muted opacity-60">
      <span className="ml-0.5 block h-4 w-4 rounded-full bg-muted-foreground/60" />
    </span>
  );
  return (
    <div className="border-t px-3 py-2 text-xs">
      <button
        type="button"
        onClick={() => setAviso(true)}
        aria-disabled
        title={`Sem detecção nesta câmera (máximo de ${MAX_DETECCOES} ao mesmo tempo)`}
        className="ml-auto flex cursor-not-allowed items-center gap-3 text-muted-foreground"
      >
        <Lock className="h-3.5 w-3.5" aria-hidden />
        <span className="flex items-center gap-2">Pessoas {pilula}</span>
        <span className="flex items-center gap-2">Veículos {pilula}</span>
      </button>
      {aviso && (
        <p role="status" className="mt-1 text-right text-[color:var(--color-warn)]">
          Só {MAX_DETECCOES} câmeras podem detectar ao mesmo tempo.
        </p>
      )}
    </div>
  );
}

function Metric({ label, highlight }: { label: string; highlight?: boolean }) {
  return (
    <span className={highlight ? "font-semibold text-foreground" : ""}>{label}</span>
  );
}
