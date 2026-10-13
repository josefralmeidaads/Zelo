import { type ClassValue, clsx } from "clsx";

// Só junta classes: o tailwind-merge (8% do painel) resolvia conflitos que não existem aqui —
// o único uso é o interruptor, sem classes de fora (13/10).
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}
