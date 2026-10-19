// Custo de CPU de uma consulta de licença (fetch + conferência) contra um servidor HTTP local, e de
// permite() no caminho dos avisos. Não é teste de aprovação: só mede.
// Rodar: node --experimental-transform-types --no-warnings test/licenca-custo.ts
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Licenca, POLITICA_PADRAO, assina, buscaHttp, chavePublica } from "../src/licenca.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const agora = Date.now();
const texto = JSON.stringify(
  assina(
    {
      formato: 1,
      id: "l_1",
      instalacao: "i_1",
      cliente: "c_1",
      emitidaEm: new Date(agora).toISOString(),
      validaAte: new Date(agora + 30 * 86_400_000).toISOString(),
      plano: "mensal",
      recursos: [],
      politica: { ...POLITICA_PADRAO },
      suspensao: ["video_remoto"],
      contato: "x",
    },
    privateKey,
  ),
);
let etag = true;
const srv = createServer((req, res) => {
  if (etag && req.headers["if-none-match"] === '"1"') return res.writeHead(304).end();
  res.writeHead(200, { etag: '"1"' }).end(texto);
});
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/l.json`;
const l = new Licenca({
  url,
  instalacao: "i_1",
  chave: chavePublica(publicKey.export({ format: "der", type: "spki" }).toString("base64")),
  dir: mkdtempSync(join(tmpdir(), "zelo-custo-")),
  log: () => {},
  aoMudar: () => {},
  busca: buscaHttp,
});
await l.consulta(); // aquece (carrega o fetch)

async function mede(nome: string, n: number): Promise<void> {
  const c0 = process.cpuUsage();
  const t0 = performance.now();
  for (let i = 0; i < n; i++) await l.consulta();
  const c = process.cpuUsage(c0);
  console.log(`${nome}: ${(((c.user + c.system) / n) / 1000).toFixed(2)} ms de CPU e ${((performance.now() - t0) / n).toFixed(2)} ms de relógio por consulta (n=${n})`);
}
etag = false;
await mede("200 com licença (baixa e confere)", 200);
etag = true;
await mede("304 sem mudança (ETag)", 200);
l.parar();
srv.close();
