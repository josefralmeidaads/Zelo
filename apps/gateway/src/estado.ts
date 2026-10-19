// Guardar e achar o estado do Zelo (zonas, agendamentos, avisos) sem poder perdê-lo (19/10).
//
// O que aconteceu: o estado era gravado com um `writeFileSync` direto no arquivo final, que
// trunca e depois escreve. O gateway morre a cada reinício — atalho, tarefa do Windows,
// `reinicia-producao.ps1` — e morrer nessa fresta deixa um JSON cortado. Na partida seguinte a
// leitura falhava, o gateway voltava ao padrão **em silêncio**, e o primeiro ajuste no painel
// gravava esse padrão por cima. Entre o backup de 18/10 e o de 19/10 sumiram 5 zonas e 5 avisos
// do dono exatamente assim.
//
// Aqui estão só as duas coisas que estavam erradas — escrever e achar o arquivo. Quem valida o
// conteúdo continua no `index.ts`, porque validação é regra de negócio e tem os limites de canal.
//
// Custo: um arquivo pequeno a mais por gravação, e gravação só acontece quando alguém mexe num
// ajuste — nunca por quadro de vídeo. A leitura acontece uma vez, na partida.
import { copyFileSync, existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

/**
 * Grava de um jeito que nunca deixa o arquivo pela metade: escreve ao lado, guarda a cópia do
 * que estava valendo e só então TROCA o nome. Trocar nome é atômico no mesmo disco — ou vale o
 * velho inteiro, ou o novo inteiro.
 */
export function gravaAtomico(caminho: string, texto: string): void {
  const novo = `${caminho}.novo`;
  writeFileSync(novo, texto);
  if (existsSync(caminho)) copyFileSync(caminho, `${caminho}.anterior`);
  renameSync(novo, caminho);
}

/**
 * Onde procurar o estado, em ordem: o arquivo de sempre, a cópia de antes da última gravação e
 * os backups diários, do mais novo para o mais velho.
 */
export function ondeProcurar(caminho: string, pastaBackups: string): string[] {
  const lista = [caminho, `${caminho}.anterior`];
  try {
    for (const dia of readdirSync(pastaBackups).sort().reverse()) {
      lista.push(join(pastaBackups, dia, basename(caminho)));
    }
  } catch {
    /* sem backup ainda: valem só os dois de cima */
  }
  return lista;
}

/** Põe de lado o arquivo que não deu para ler, para ninguém gravar por cima da prova. */
export function guardaQuebrado(caminho: string, agora = new Date()): string | null {
  try {
    if (!existsSync(caminho)) return null;
    const quando = agora.toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const destino = `${caminho}.quebrado-${quando}`;
    copyFileSync(caminho, destino);
    return destino;
  } catch {
    return null; // é só evidência: não pode atrapalhar a partida
  }
}

export type Achado<T> = { valor: T; de: string; foiReserva: boolean };

/**
 * Tenta cada candidato até um servir. `interpreta` devolve `null` para "não serve" — assim um
 * arquivo que existe mas está cortado não vira "começa do zero".
 */
export function achaEstado<T>(candidatos: string[], interpreta: (texto: string) => T | null): Achado<T> | null {
  for (const arq of candidatos) {
    let texto: string;
    try {
      texto = readFileSync(arq, "utf8");
    } catch {
      continue; // não existe: segue para o próximo
    }
    const valor = interpreta(texto);
    if (valor !== null) return { valor, de: arq, foiReserva: arq !== candidatos[0] };
  }
  return null;
}
