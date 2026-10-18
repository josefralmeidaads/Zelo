import { type Box, CLASS_COLOR, type Ponto, ROTULO, type TipoZona, type ZonasCamera } from "@zelo/protocol";

export const COR_ZONA: Record<TipoZona, string> = { invasao: "#ef4444", campainha: "#f59e0b" };

/** Zonas salvas + a que está sendo desenhada (pontos ainda soltos). */
export interface Camadas {
  zonas?: ZonasCamera;
  desligadas?: TipoZona[]; // salvas mas desligadas: só o contorno tracejado
  ignoradas?: number[][]; // "isto não é pessoa": mostradas só enquanto se marca/desmarca
  edicao?: { tipo: TipoZona; pontos: Ponto[] } | null;
}

function poligono(
  ctx: CanvasRenderingContext2D,
  pts: Ponto[],
  w: number,
  h: number,
  cor: string,
  fecha: boolean,
  desligada = false,
) {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
  for (const [x, y] of pts.slice(1)) ctx.lineTo(x * w, y * h);
  if (fecha) ctx.closePath();
  ctx.strokeStyle = cor;
  if (desligada) {
    // Desligada: contorno tracejado e apagado, sem preenchimento ("está aqui, mas não vale").
    ctx.setLineDash([ctx.lineWidth * 4, ctx.lineWidth * 3]);
    ctx.globalAlpha = 0.6;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    return;
  }
  ctx.stroke();
  if (fecha) {
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = cor;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
import { type RefObject, useEffect, useRef } from "react";

/**
 * Pinta uma imagem (base64: JPEG do vídeo ao vivo ou PNG do último quadro) no
 * <canvas> e as caixas por cima, no navegador — texto nítido em qualquer tamanho.
 * Imagem e caixas vêm da mesma mensagem, então nunca dessincronizam.
 */
export function useImagemNoCanvas(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  base64: string | undefined,
  mime: "image/jpeg" | "image/png",
  boxes: Box[] | undefined,
) {
  // Um <img> reaproveitado por canvas: evita alocar um elemento por quadro.
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!base64 || !canvas) return;
    const img = imgRef.current ?? new Image();
    imgRef.current = img;
    img.onload = () => desenha(canvas, img, boxes ?? []);
    img.src = `data:${mime};base64,${base64}`;
  }, [canvasRef, base64, mime, boxes]);
}

/** Pinta imagem + caixas. Exportada para o vivo, que desenha um ImageBitmap direto. */
export function desenha(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement | ImageBitmap | VideoFrame,
  boxes: Box[],
  camadas?: Camadas,
) {
  const w = img instanceof HTMLImageElement ? img.naturalWidth : "displayWidth" in img ? img.displayWidth : img.width;
  const h = img instanceof HTMLImageElement ? img.naturalHeight : "displayHeight" in img ? img.displayHeight : img.height;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  // alpha:false: o quadro cobre o canvas inteiro, então o navegador o compõe como opaco
  // (sem mistura com o fundo a cada quadro ao vivo).
  // willReadFrequently: canvas em software. O quadro é pequeno (352×240) e a 12 por segundo
  // por câmera o canvas acelerado enchia o processo de GPU do Edge de texturas: com 4 ao vivo,
  // 620–790 MB de RAM oscilando → 260 MB estáveis, CPU igual ou menor (medido em 11/10).
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(img, 0, 0, w, h);

  const fontSize = Math.max(16, Math.round(h * 0.045));
  ctx.lineWidth = Math.max(2, Math.round(h * 0.004));
  ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textBaseline = "top";

  // Zonas por baixo das caixas: um polígono por zona (custo desprezível por quadro).
  if (camadas?.zonas) {
    for (const tipo of ["invasao", "campainha"] as const) {
      const pts = camadas.zonas[tipo];
      if (pts && camadas.edicao?.tipo !== tipo) {
        poligono(ctx, pts, w, h, COR_ZONA[tipo], true, camadas.desligadas?.includes(tipo));
      }
    }
  }
  if (camadas?.edicao) {
    const { tipo, pontos } = camadas.edicao;
    poligono(ctx, pontos, w, h, COR_ZONA[tipo], pontos.length >= 3);
    ctx.save(); // a fonte/alinhamento das alças não pode vazar para os rótulos das caixas
    // Alças grandes e numeradas (ordem dos cantos), fáceis de pegar com o dedo.
    const r = Math.max(7, Math.round(h * 0.035));
    ctx.font = `700 ${Math.round(r * 1.1)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    pontos.forEach(([x, y], i) => {
      ctx.beginPath();
      ctx.arc(x * w, y * h, r, 0, Math.PI * 2);
      ctx.fillStyle = COR_ZONA[tipo];
      ctx.fill();
      ctx.lineWidth = Math.max(1, r * 0.2);
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.fillStyle = "#000";
      ctx.fillText(String(i + 1), x * w, y * h + 1);
    });
    ctx.restore();
  }

  if (camadas?.ignoradas?.length) {
    ctx.save();
    ctx.strokeStyle = "#9ca3af";
    ctx.setLineDash([ctx.lineWidth * 3, ctx.lineWidth * 2]);
    ctx.font = `600 ${Math.round(fontSize * 0.7)}px ui-sans-serif, system-ui, sans-serif`;
    for (const [x, y, bw, bh] of camadas.ignoradas) {
      ctx.strokeRect(x * w, y * h, bw * w, bh * h);
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(x * w, y * h, bw * w, bh * h);
      ctx.fillStyle = "#e5e7eb";
      ctx.fillText("ignorada", x * w + 4, y * h + 4);
    }
    ctx.restore();
  }

  for (const b of boxes) {
    const color = CLASS_COLOR[b.cls];
    const x = b.x * w;
    const y = b.y * h;
    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, b.w * w, b.h * h);

    // rótulo grande com fundo para contraste; a confiança vem na mesma mensagem (custo zero)
    const texto = `${ROTULO[b.sub ?? b.cls] ?? b.cls} ${Math.round(b.conf * 100)}%`;
    const padX = fontSize * 0.3;
    const tw = ctx.measureText(texto).width + padX * 2;
    const th = fontSize * 1.25;
    const ly = y - th < 0 ? y : y - th;
    ctx.fillStyle = color;
    ctx.fillRect(x, ly, tw, th);
    ctx.fillStyle = b.cls === "PESSOA" ? "#ffffff" : "#000000";
    ctx.fillText(texto, x + padX, ly + th * 0.12);
  }
}
