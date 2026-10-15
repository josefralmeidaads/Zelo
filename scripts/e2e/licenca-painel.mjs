// Licença no painel de verdade (build de produção, Chromium pelo Playwright), sem tocar na produção:
// ferramenta do dono numa pasta temporária, "GitHub Pages" de mentira, gateway de teste (porta 4812)
// com o detector falso. Confere:
//   - licença suspensa: faixa vermelha no PC; o PC vê as câmeras
//   - celular (outro nome de host, como pelo tailscale serve): aviso de vídeo suspenso e sem quadros
//   - Ajustes > Licença: "Já paguei: verificar agora" depois de renovar e publicar → "renovada"
//   - o celular volta a ter vídeo sem recarregar
// Uso: node scripts/e2e/licenca-painel.mjs [--fotos PASTA]   (precisa dos builds do painel e do gateway)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const RAIZ = join(import.meta.dirname, "..", "..");
const PORTA = 4812;
const i = process.argv.indexOf("--fotos");
const FOTOS = i > 0 ? process.argv[i + 1] : mkdtempSync(join(tmpdir(), "zelo-fotos-"));
mkdirSync(FOTOS, { recursive: true });
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
const confere = (ok, oQue) => {
  console.log(`${ok ? "ok  " : "FALHA"} ${oQue}`);
  if (!ok) falhas.push(oQue);
};

const ADMIN = mkdtempSync(join(tmpdir(), "zelo-admin-"));
const PUBLICA = mkdtempSync(join(tmpdir(), "zelo-pages-"));
const admin = (...a) =>
  execFileSync(process.execPath, ["--experimental-transform-types", "--no-warnings", join(RAIZ, "tools/licenca-admin/zelo-licenca.ts"), ...a], {
    env: { ...process.env, ZELO_LICENCA_ADMIN_DIR: ADMIN, ZELO_LICENCA_SENHA: "senha-so-deste-teste" },
    encoding: "utf8",
  });
const pages = createServer((req, res) => {
  try {
    res.writeHead(200, { "content-type": "application/json" }).end(readFileSync(join(PUBLICA, req.url.split("?")[0])));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => pages.listen(0, "127.0.0.1", r));
admin("chaves", "criar");
admin("config", "--contato", "WhatsApp (11) 90000-0000", "--base", `http://127.0.0.1:${pages.address().port}`, "--publicar-dir", PUBLICA);
const C = /c_[\w-]+/.exec(admin("cliente", "novo", "--nome", "Teste"))[0];
const inst = admin("instalacao", "nova", "--cliente", C);
const I = /ZELO_LICENCA_INSTALACAO=(\S+)/.exec(inst)[1];
admin("emitir", "--instalacao", I, "--ate", new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10));
admin("publicar");

const gw = spawn(process.execPath, [join(RAIZ, "apps/gateway/dist/index.js")], {
  env: {
    ...process.env,
    ZELO_PORT: String(PORTA),
    ZELO_DADOS: mkdtempSync(join(tmpdir(), "zelo-gw-")),
    DVR_CHANNELS: "8",
    DVR_HOST: "falso",
    ZELO_VIDEO_FONTE: "hibrido",
    ALARME_MAC: "",
    ZELO_DETECTOR_CMD: JSON.stringify(["node", join(RAIZ, "scripts/bateria/detector-falso.mjs")]),
    ZELO_LICENCA_URL: /ZELO_LICENCA_URL=(\S+)/.exec(inst)[1],
    ZELO_LICENCA_INSTALACAO: I,
    ZELO_LICENCA_CHAVE: admin("chaves", "publica").trim(),
    ZELO_LICENCA_INICIO_S: "0",
  },
  stdio: "ignore",
});
await dorme(1500);

// O "celular" chega por outro nome (como pelo tailscale serve, *.ts.net): para o gateway não é
// esta máquina. O Chromium não põe cabeçalho extra no WebSocket, então o nome é que conta.
const nav = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome",
  args: ["--host-resolver-rules=MAP zelo.tail.ts.net 127.0.0.1", "--no-proxy-server"],
});
try {
  const pc = await (await nav.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await pc.goto(`http://127.0.0.1:${PORTA}/`);
  await pc.getByText("Suspenso por falta de pagamento").first().waitFor({ timeout: 10_000 });
  confere(true, "PC: faixa da licença suspensa");
  await pc.getByText("Ao vivo", { exact: true }).first().click();
  await dorme(2000);
  await pc.screenshot({ path: join(FOTOS, "1-pc-suspensa.png") });
  confere((await pc.getByText(/fora do computador do Zelo está suspenso/).count()) === 0, "PC: sem aviso de vídeo suspenso (vídeo local nunca é suspenso)");

  const cel = await (
    await nav.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
  ).newPage();
  let quadrosCel = 0;
  cel.on("websocket", (ws) => ws.on("framereceived", (f) => typeof f.payload !== "string" && quadrosCel++));
  await cel.goto(`http://zelo.tail.ts.net:${PORTA}/`);
  await cel.getByText("Ao vivo", { exact: true }).first().click();
  await cel.getByText(/fora do computador do Zelo está suspenso/).waitFor({ timeout: 10_000 });
  await dorme(2000);
  await cel.screenshot({ path: join(FOTOS, "2-celular-suspensa.png") });
  confere(quadrosCel === 0, `celular: aviso de vídeo suspenso e ${quadrosCel} quadros`);

  // Ajustes > Licença: o que já saiu (20 dias de atraso) e o que sai a seguir
  await pc.getByRole("button", { name: "Detalhes" }).click();
  await pc.getByText("Suspenso agora: fotos e histórico no celular").waitFor({ timeout: 10_000 });
  const lista = await pc.locator("#licenca-titulo ~ ul").innerText();
  confere(/ao vivo no celular/.test(lista) && /avisos de pessoa/.test(lista) && /mudanças de ajustes/.test(lista), `seção Licença lista o suspenso e a próxima etapa: ${lista.replaceAll("\n", " | ")}`);
  await pc.screenshot({ path: join(FOTOS, "2b-pc-etapas.png"), fullPage: true });

  // renova, publica e o cliente toca "verificar agora"
  admin("pagamento", "--instalacao", I);
  admin("renovar", "--instalacao", I);
  admin("publicar");
  await pc.getByRole("button", { name: /verificar agora/ }).click();
  await pc.getByText("Licença renovada").first().waitFor({ timeout: 10_000 });
  await pc.screenshot({ path: join(FOTOS, "3-pc-renovada.png"), fullPage: true });
  confere(true, "PC: \"verificar agora\" reconhece a renovação e mostra \"Licença renovada\"");
  // regressão (15/10): a seção mostrava a data no fuso do aparelho (16/11) e a mensagem no de Brasília (15/11)
  const validaAte = (await pc.locator("dt:has-text('Válida até') + dd").innerText()).trim();
  const msg = await pc.locator("#licenca-titulo ~ p").first().innerText();
  confere(msg.includes(validaAte), `mesma data na seção (${validaAte}) e na mensagem ("${msg}")`);
  await cel.getByText(/fora do computador do Zelo está suspenso/).waitFor({ state: "detached", timeout: 10_000 });
  const q0 = quadrosCel;
  await dorme(2000);
  await cel.screenshot({ path: join(FOTOS, "4-celular-renovada.png") });
  confere(quadrosCel > q0, `celular voltou a receber vídeo sem recarregar (${quadrosCel - q0} quadros em 2 s)`);
} catch (e) {
  confere(false, `erro: ${e.message.split("\n")[0]}`);
  for (const [n, p] of nav.contexts().flatMap((c, k) => c.pages().map((pg) => [k, pg]))) await p.screenshot({ path: join(FOTOS, `erro-${n}.png`) }).catch(() => {});
} finally {
  await nav.close();
  gw.kill();
  pages.close();
}
console.log(`fotos em ${FOTOS}`);
console.log(falhas.length ? `${falhas.length} FALHA(S)` : "TUDO OK");
process.exit(falhas.length ? 1 : 0);
