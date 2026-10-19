/**
 * Quais câmeras este painel pede ao vivo (18/10).
 *
 * O gateway só manda vídeo das câmeras que o painel diz estar vendo, e o detector só abre o ao
 * vivo do que alguém pediu: quem escolhe menos câmeras gasta menos rede, menos CPU aqui e menos
 * CPU na máquina do Zelo. Por isso esta conta é uma função pura e tem teste — errar para mais
 * custa vídeo à toa, errar para menos deixa câmera sem imagem.
 *
 * Vistas: "inicio" (só fotos, nada ao vivo), "camera" (uma), "escolhidas" (as marcadas no
 * aparelho) e "todas".
 */
export type Vista = "inicio" | "camera" | "escolhidas" | "todas";

const CHAVE_ESCOLHIDAS = "zelo.escolhidas";
const MAX_CANAIS = 9; // teto do Zelo

/** Câmeras marcadas neste aparelho, limpas e em ordem. Lixo no armazenamento vira lista vazia. */
export function escolhidasSalvas(): number[] {
  try {
    return limpaEscolhidas(JSON.parse(localStorage.getItem(CHAVE_ESCOLHIDAS) ?? "null"));
  } catch {
    return []; // sem armazenamento (aba privada) ou texto inválido
  }
}

/** Guarda a escolha neste aparelho e devolve a lista como ficou guardada. */
export function guardaEscolhidas(lista: readonly number[]): number[] {
  const nova = limpaEscolhidas(lista);
  try {
    localStorage.setItem(CHAVE_ESCOLHIDAS, JSON.stringify(nova));
  } catch {
    /* sem armazenamento: vale só nesta aba */
  }
  return nova;
}

/** Só inteiros de 1 a 9, sem repetidos, em ordem. */
export function limpaEscolhidas(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const n = v.filter((x): x is number => Number.isInteger(x) && x >= 1 && x <= MAX_CANAIS);
  return [...new Set(n)].sort((a, b) => a - b);
}

/** Marca/desmarca uma câmera. */
export function alterna(escolhidas: readonly number[], canal: number): number[] {
  return limpaEscolhidas(escolhidas.includes(canal) ? escolhidas.filter((c) => c !== canal) : [...escolhidas, canal]);
}

/**
 * As câmeras que vão no recado `assistir`. `vendo` = aba Câmeras e janela à frente; sem isso
 * não corre vídeo nenhum. Câmera marcada que não existe mais (o Zelo passou a ter menos canais)
 * fica de fora.
 */
export function canaisAoVivo(o: {
  vendo: boolean;
  vista: Vista;
  camSel: number;
  canais: readonly number[];
  escolhidas: readonly number[];
}): number[] {
  if (!o.vendo) return [];
  switch (o.vista) {
    case "camera":
      return o.canais.includes(o.camSel) ? [o.camSel] : [];
    case "todas":
      return [...o.canais];
    case "escolhidas":
      return o.escolhidas.filter((ch) => o.canais.includes(ch));
    default:
      return [];
  }
}
