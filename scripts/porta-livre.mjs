// Confere se a porta do Zelo está livre antes de subir mais um gateway.
// Sai com 0 se está livre (pode subir) e com 1 se já tem Zelo no ar, dizendo em português o que
// fazer. Motivo (17/10): com a tarefa "Zelo" do Windows rodando, o atalho TERMINAL subia um
// segundo gateway que morria com EADDRINUSE — erro cru na tela de quem só queria abrir o painel.
// Uso: node scripts/porta-livre.mjs [porta]
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..");
let porta = Number(process.argv[2]);
if (!porta) {
  try {
    porta = Number(/^\s*ZELO_PORT\s*=\s*(\d+)/m.exec(readFileSync(join(RAIZ, ".env"), "utf8"))?.[1]);
  } catch {}
}
porta ||= 4800;

const s = createServer();
s.once("error", (e) => {
  if (e.code !== "EADDRINUSE") {
    console.error(`Nao foi possivel conferir a porta ${porta}: ${e.code}`);
    process.exit(0); // na duvida, deixa seguir: quem decide é o gateway
  }
  console.error(`
  O Zelo JA ESTA NO AR nesta maquina (porta ${porta}).

  Para ver as cameras, use o atalho do painel na Area de Trabalho.
  Para reiniciar, use o atalho "INICIAR-REINICIAR" na Area de Trabalho.
`);
  process.exit(1);
});
s.once("listening", () => s.close(() => process.exit(0)));
s.listen(porta, "127.0.0.1");
