// A/B INTERCALADO do gateway: licença desligada × ligada (ativa) × ligada com renovação pendente
// (licença vencida em tolerância: consulta a cada ZELO_LICENCA_PENDENTE_S; aqui 15 s, mais apertado
// que os 60 s da produção, para exagerar o custo). Mesmo medidor (gateway-carga.mjs), mesma carga
// (8 câmeras × 15 quadros/s), um "GitHub Pages" de mentira contando as consultas.
// Uso: node scripts/bateria/ab-licenca.mjs [--rodadas 4] [--s 30] [--aquece 5]
//        [--lados desligada,ativa,pendente,ativa_sem_consulta]          Saída: AB {...} por rodada.
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const AQUI = import.meta.dirname;
const RAIZ = join(AQUI, "..", "..");
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const RODADAS = Number(arg("rodadas", 4));
const S = arg("s", "30");
const AQUECE = arg("aquece", "5");

const ADMIN = mkdtempSync(join(tmpdir(), "zelo-admin-"));
const PUBLICA = mkdtempSync(join(tmpdir(), "zelo-pages-"));
const admin = (...a) =>
  execFileSync(process.execPath, ["--experimental-transform-types", "--no-warnings", join(RAIZ, "tools/licenca-admin/zelo-licenca.ts"), ...a], {
    env: { ...process.env, ZELO_LICENCA_ADMIN_DIR: ADMIN, ZELO_LICENCA_SENHA: "senha-so-deste-teste" },
    encoding: "utf8",
  });
let pedidos = 0;
const pages = createServer((req, res) => {
  pedidos++;
  try {
    const corpo = readFileSync(join(PUBLICA, req.url.split("?")[0]));
    const etag = `"${createHash("sha1").update(corpo).digest("hex").slice(0, 16)}"`;
    if (req.headers["if-none-match"] === etag) return res.writeHead(304, { etag }).end();
    res.writeHead(200, { etag }).end(corpo);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => pages.listen(0, "127.0.0.1", r));
admin("chaves", "criar");
admin("config", "--contato", "teste", "--base", `http://127.0.0.1:${pages.address().port}`, "--publicar-dir", PUBLICA);
const C = /c_[\w-]+/.exec(admin("cliente", "novo", "--nome", "AB"))[0];
const dia = (d) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const instalacao = (ate) => {
  const s = admin("instalacao", "nova", "--cliente", C);
  const I = /ZELO_LICENCA_INSTALACAO=(\S+)/.exec(s)[1];
  admin("emitir", "--instalacao", I, "--ate", ate);
  return { ZELO_LICENCA_URL: /ZELO_LICENCA_URL=(\S+)/.exec(s)[1], ZELO_LICENCA_INSTALACAO: I };
};
const ativa = instalacao(dia(60));
const pendente = instalacao(dia(-3)); // em tolerância
admin("publicar");
const chave = admin("chaves", "publica").trim();
const LADOS = {
  desligada: {},
  ativa: { ...ativa, ZELO_LICENCA_CHAVE: chave, ZELO_LICENCA_INICIO_S: "0" },
  pendente: { ...pendente, ZELO_LICENCA_CHAVE: chave, ZELO_LICENCA_INICIO_S: "0", ZELO_LICENCA_PENDENTE_S: "15" },
  // ligada, mas a 1ª consulta só depois da medida: separa o custo de "estar ligada" do custo do 1º fetch
  ativa_sem_consulta: { ...ativa, ZELO_LICENCA_CHAVE: chave, ZELO_LICENCA_INICIO_S: "3600" },
};
const ESCOLHA = arg("lados", "desligada,ativa,pendente").split(",");
for (const k of Object.keys(LADOS)) if (!ESCOLHA.includes(k)) delete LADOS[k];

for (let r = 1; r <= RODADAS; r++) {
  // a ordem gira a cada rodada: nenhum lado fica sempre com a máquina "fria" ou "quente"
  const ordem = Object.keys(LADOS);
  for (let k = 0; k < (r - 1) % ordem.length; k++) ordem.push(ordem.shift());
  for (const lado of ordem) {
    const antes = pedidos;
    // assíncrono: o "GitHub Pages" de mentira roda neste processo e precisa responder durante a medida
    const { stdout: saida } = await promisify(execFile)(
      process.execPath,
      [join(AQUI, "gateway-carga.mjs"), "--s", S, "--aquece", AQUECE, "--rotulo", `${lado}-${r}`, "--env", JSON.stringify(LADOS[lado])],
      { encoding: "utf8" },
    );
    const m = JSON.parse(/CARGA (.*)/.exec(saida)[1]);
    console.log(`AB ${JSON.stringify({ lado, rodada: r, consultas_http: pedidos - antes, ...m })}`);
  }
}
pages.close();
