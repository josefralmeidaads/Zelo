/**
 * Proporção da área de vídeo dos cartões de câmera (foto e ao vivo).
 *
 * Todas as câmeras usam a proporção das Intelbras do DVR (substream 352×240), para a grade
 * ficar uniforme: uma câmera 16:9 (a da chácara, a Recanto das Flores) entra inteira, com
 * faixas pretas finas em cima e embaixo, no mesmo tamanho de cartão dos canais 1 a 4 (pedido
 * do usuário em 13/10). Exceção: câmera "alta" — duas lentes empilhadas, como a Garagem —
 * mantém a própria proporção e ocupa duas linhas da grade, sem esticar o cartão ao lado.
 */
export const ASPECTO_INTELBRAS = "352 / 240";

export function aspectoDoQuadro(largura?: number, altura?: number): { aspecto: string; alta: boolean } {
  if (!largura || !altura) return { aspecto: ASPECTO_INTELBRAS, alta: false };
  const alta = largura / altura < 1.2;
  return { aspecto: alta ? `${largura} / ${altura}` : ASPECTO_INTELBRAS, alta };
}
