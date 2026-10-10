import { type Box, CLASS_COLOR } from "@zelo/protocol";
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
  img: HTMLImageElement | ImageBitmap,
  boxes: Box[],
) {
  const w = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const h = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  // alpha:false: o quadro cobre o canvas inteiro, então o navegador o compõe como opaco
  // (sem mistura com o fundo a cada quadro ao vivo).
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;
  ctx.drawImage(img, 0, 0, w, h);

  const fontSize = Math.max(16, Math.round(h * 0.045));
  ctx.lineWidth = Math.max(2, Math.round(h * 0.004));
  ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textBaseline = "top";

  for (const b of boxes) {
    const color = CLASS_COLOR[b.cls];
    const x = b.x * w;
    const y = b.y * h;
    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, b.w * w, b.h * h);

    // rótulo grande com fundo para contraste; a confiança vem na mesma mensagem (custo zero)
    const texto = `${b.cls} ${Math.round(b.conf * 100)}%`;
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
