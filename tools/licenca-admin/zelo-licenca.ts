// Ferramenta do DONO do Zelo para as licenças mensais: roda só no PC dele (Windows), nunca no do
// cliente. Guarda a chave privada (cifrada com senha e, no Windows, também pelo cofre do usuário
// — DPAPI), o cadastro (clientes, instalações, pagamentos, licenças) e o histórico numa pasta FORA
// do repositório. Assina com Ed25519 (node:crypto) no mesmo formato que o gateway confere
// (apps/gateway/src/licenca.ts). Passo a passo: tools/licenca-admin/README.md.
//
// Uso: node --experimental-transform-types tools/licenca-admin/zelo-licenca.ts <comando> [opções]
//      (no Windows: tools\licenca-admin\zelo-licenca.cmd <comando> [opções])
import { spawnSync } from "node:child_process";
import { type KeyObject, createPrivateKey, generateKeyPairSync, randomBytes } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  type ArquivoLicenca,
  type DadosLicenca,
  ETAPAS_PADRAO,
  type Etapa,
  POLITICA_PADRAO,
  SUSPENSIVEIS,
  assina,
  avalia,
  chavePublica,
  confere,
} from "../../apps/gateway/src/licenca.ts";

const REPO = resolve(import.meta.dirname, "..", "..");
const DIA = 86_400_000;

// ── argumentos ──
const [cmd = "ajuda", sub, ...resto] = process.argv.slice(2);
const todos = [sub, ...resto].filter((x): x is string => x !== undefined);
function opcao(nome: string): string | undefined {
  const i = todos.indexOf(`--${nome}`);
  return i >= 0 ? todos[i + 1] : undefined;
}
const tem = (nome: string) => todos.includes(`--${nome}`);
function exige(nome: string): string {
  const v = opcao(nome);
  if (!v) falha(`falta --${nome}`);
  return v as string;
}
function falha(m: string): never {
  console.error(`ERRO: ${m}`);
  process.exit(1);
}

// ── pasta de dados (fora do git, sempre) ──
const DIR = resolve(
  opcao("dir") ??
    process.env.ZELO_LICENCA_ADMIN_DIR ??
    (process.platform === "win32" ? join(process.env.APPDATA ?? homedir(), "zelo-licenca") : join(homedir(), ".zelo-licenca")),
);
if ((DIR + "/").startsWith(REPO + "/") || (DIR + "\\").startsWith(REPO + "\\"))
  falha(`a pasta de dados (${DIR}) não pode ficar dentro do repositório: a chave privada iria parar no Git`);
mkdirSync(DIR, { recursive: true, mode: 0o700 });
const ARQ_CADASTRO = join(DIR, "cadastro.json");
const ARQ_PUB = join(DIR, "chave-publica.txt");
const ARQ_PRIV_PEM = join(DIR, "chave-privada.pem"); // PKCS#8 cifrado com a senha
const ARQ_PRIV_DPAPI = join(DIR, "chave-privada.dpapi"); // o mesmo, embrulhado pelo DPAPI (Windows)

interface Cliente {
  id: string;
  nome: string;
  obs?: string;
  criadoEm: string;
}
interface Instalacao {
  id: string;
  cliente: string;
  opaco: string; // nome do arquivo publicado (imprevisível)
  maquina?: string;
  plano: string;
  valor: number;
  recursos: string[];
  suspensao: string[]; // cadastros antigos (antes das etapas): uma etapa no 8º dia
  etapas?: Etapa[];
  criadaEm: string;
}
interface Pagamento {
  instalacao: string;
  valor: number;
  data: string;
  ref?: string;
  registradoEm: string;
}
interface Emitida {
  id: string;
  instalacao: string;
  emitidaEm: string;
  validaAte: string;
  revogada?: boolean;
  arquivo: string;
}
interface Cadastro {
  versao: 1;
  contato: string;
  base: string; // URL pública onde a pasta publicada fica (ex.: GitHub Pages)
  publicarDir: string; // pasta local do repositório publicado
  clientes: Cliente[];
  instalacoes: Instalacao[];
  pagamentos: Pagamento[];
  licencas: Emitida[];
}

function carrega(): Cadastro {
  if (!existsSync(ARQ_CADASTRO))
    return { versao: 1, contato: "", base: "", publicarDir: "", clientes: [], instalacoes: [], pagamentos: [], licencas: [] };
  return JSON.parse(readFileSync(ARQ_CADASTRO, "utf8")) as Cadastro;
}
function salva(c: Cadastro): void {
  if (existsSync(ARQ_CADASTRO)) copyFileSync(ARQ_CADASTRO, `${ARQ_CADASTRO}.anterior`); // desfazer 1 passo
  const tmp = `${ARQ_CADASTRO}.tmp`;
  writeFileSync(tmp, JSON.stringify(c, null, 1), { mode: 0o600 });
  renameSync(tmp, ARQ_CADASTRO);
}
/** Histórico sem segredo nenhum (nem senha, nem chave, nem endereço da licença). */
function historico(m: string): void {
  appendFileSync(join(DIR, "historico.log"), `${new Date().toISOString()} ${m}\n`);
}
const novoId = (p: string, bytes = 6) => `${p}_${randomBytes(bytes).toString("base64url")}`;
const hoje = () => new Date().toISOString().slice(0, 10);
/** "AAAA-MM-DD" = até o fim desse dia em Brasília. */
function fimDoDia(d: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) falha(`data "${d}" fora do formato AAAA-MM-DD`);
  const t = Date.parse(`${d}T23:59:59-03:00`);
  if (!Number.isFinite(t)) falha(`data inválida: ${d}`);
  return new Date(t).toISOString();
}
const dataBr = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
function somaMeses(iso: string, meses: number): string {
  const d = new Date(Date.parse(iso) - 3 * 3600_000); // dia no fuso de Brasília
  const alvo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d.getUTCDate(), ultimo));
  return fimDoDia(alvo.toISOString().slice(0, 10));
}

// ── senha e cofre ──
async function pedeSenha(p: string): Promise<string> {
  if (process.env.ZELO_LICENCA_SENHA) return process.env.ZELO_LICENCA_SENHA;
  if (!process.stdin.isTTY) falha("sem terminal para digitar a senha (ou defina ZELO_LICENCA_SENHA só nesta janela)");
  process.stdout.write(p);
  return new Promise((res) => {
    const stdin = process.stdin;
    let s = "";
    stdin.setRawMode(true);
    stdin.resume();
    const on = (b: Buffer) => {
      for (const c of b.toString("utf8")) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", on);
          process.stdout.write("\n");
          res(s);
          return;
        }
        if (c === "\u0003") process.exit(130);
        if (c === "\u007f" || c === "\b") s = s.slice(0, -1);
        else s += c;
      }
    };
    stdin.on("data", on);
  });
}

const PS_DPAPI = (acao: "Protect" | "Unprotect") =>
  `Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); ` +
  `[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${acao}($b,$null,'CurrentUser'))`;
function dpapi(acao: "Protect" | "Unprotect", dados: Buffer): Buffer | null {
  if (process.platform !== "win32") return null;
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", PS_DPAPI(acao)], {
    input: dados.toString("base64"),
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0 || !r.stdout.trim()) return null;
  return Buffer.from(r.stdout.trim(), "base64");
}

async function chavePrivada(): Promise<KeyObject> {
  let pem: Buffer;
  if (existsSync(ARQ_PRIV_DPAPI)) {
    const aberto = dpapi("Unprotect", readFileSync(ARQ_PRIV_DPAPI));
    if (!aberto) falha("o cofre do Windows (DPAPI) não abriu a chave: só o mesmo usuário do Windows, neste PC, consegue");
    pem = aberto;
  } else if (existsSync(ARQ_PRIV_PEM)) {
    pem = readFileSync(ARQ_PRIV_PEM);
  } else falha(`sem chave privada em ${DIR}: rode "chaves criar" (ou restaure o backup da chave)`);
  const senha = await pedeSenha("Senha da chave de licenças: ");
  try {
    return createPrivateKey({ key: pem, format: "pem", passphrase: senha });
  } catch {
    falha("senha errada (ou arquivo da chave danificado)");
  }
}

// ── comandos ──
async function chaves(): Promise<void> {
  if (sub === "criar") {
    if (existsSync(ARQ_PRIV_PEM) || existsSync(ARQ_PRIV_DPAPI))
      falha("já existe uma chave. Trocar a chave invalida TODAS as licenças emitidas; se for mesmo isso, mova a pasta antiga para outro lugar antes.");
    const senha = await pedeSenha("Nova senha da chave (mín. 12 caracteres): ");
    if (senha.length < 12) falha("senha curta demais");
    if (!process.env.ZELO_LICENCA_SENHA && (await pedeSenha("Repita a senha: ")) !== senha) falha("as senhas não conferem");
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const pem = Buffer.from(privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: senha }) as string);
    const pub = publicKey.export({ type: "spki", format: "der" }).toString("base64");
    let onde = ARQ_PRIV_PEM;
    if (process.platform === "win32" && !tem("sem-dpapi")) {
      const emb = dpapi("Protect", pem);
      const volta = emb && dpapi("Unprotect", emb);
      if (emb && volta?.equals(pem)) {
        writeFileSync(ARQ_PRIV_DPAPI, emb, { mode: 0o600 });
        onde = ARQ_PRIV_DPAPI;
      } else console.warn("AVISO: o cofre do Windows (DPAPI) não respondeu; a chave fica só cifrada com a senha.");
    }
    if (onde === ARQ_PRIV_PEM) writeFileSync(ARQ_PRIV_PEM, pem, { mode: 0o600 });
    writeFileSync(ARQ_PUB, `${pub}\n`);
    historico(`chaves criadas (${onde === ARQ_PRIV_DPAPI ? "senha + DPAPI" : "senha"})`);
    console.log(`Chave criada em ${onde}`);
    console.log(`Chave pública: ${pub}`);
    console.log(`\nFaça AGORA um backup de ${onde} e da senha em lugar seguro (pendrive guardado,`);
    console.log("cofre de senhas). Sem eles não há como renovar nenhuma licença. Nunca ponha a chave no Git,");
    console.log("no instalador nem no computador do cliente.");
    if (onde === ARQ_PRIV_DPAPI)
      console.log("Atenção: o arquivo .dpapi só abre neste usuário do Windows. Para o backup, exporte também a versão só com senha: chaves exportar");
    return;
  }
  if (sub === "exportar") {
    // backup portátil (só a senha protege): para guardar fora deste PC
    // destino conferido antes das senhas: errar a pasta não obriga a digitá-las de novo
    const destino = resolve(exige("para"));
    if ((destino + "/").startsWith(REPO + "/") || (destino + "\\").startsWith(REPO + "\\")) falha("o backup não pode ir para dentro do repositório");
    if (!existsSync(dirname(destino))) falha(`a pasta ${dirname(destino)} não existe (o pendrive está ligado? crie a pasta antes)`);
    if (existsSync(destino)) falha(`${destino} já existe: escolha outro nome para não apagar um backup`);
    const k = await chavePrivada();
    const senha = await pedeSenha("Senha para o backup (pode ser a mesma): ");
    writeFileSync(destino, k.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: senha }) as string, { mode: 0o600 });
    historico("backup da chave exportado");
    console.log(`Backup gravado em ${destino}. Guarde fora deste computador.`);
    return;
  }
  if (sub === "publica") {
    console.log(readFileSync(ARQ_PUB, "utf8").trim());
    return;
  }
  if (sub === "gravar-no-gateway") {
    const pub = readFileSync(ARQ_PUB, "utf8").trim();
    chavePublica(pub); // confere que é uma chave Ed25519 válida
    const repo = resolve(opcao("repo") ?? REPO);
    const alvo = join(repo, "apps/gateway/src/licenca-chave.ts");
    const atual = readFileSync(alvo, "utf8");
    writeFileSync(alvo, atual.replace(/export const CHAVE_PUBLICA_LICENCA = ".*";/, `export const CHAVE_PUBLICA_LICENCA = "${pub}";`));
    historico("chave pública gravada no gateway");
    console.log(`Chave pública gravada em ${alvo}. Faça o build e reinicie a produção.`);
    return;
  }
  falha("use: chaves criar | exportar --para ARQ | publica | gravar-no-gateway [--repo PASTA]");
}

function config(): void {
  const c = carrega();
  if (opcao("contato")) c.contato = opcao("contato") as string;
  if (opcao("base")) c.base = (opcao("base") as string).replace(/\/+$/, "");
  if (opcao("publicar-dir")) c.publicarDir = resolve(opcao("publicar-dir") as string);
  salva(c);
  console.log(`contato: ${c.contato || "(vazio)"}\nbase: ${c.base || "(vazio)"}\npasta publicada: ${c.publicarDir || "(vazio)"}\ndados: ${DIR}`);
}

function cliente(c: Cadastro): void {
  if (sub !== "novo") falha('use: cliente novo --nome "Nome" [--obs "..."]');
  const cl: Cliente = { id: novoId("c"), nome: exige("nome"), criadoEm: new Date().toISOString(), ...(opcao("obs") ? { obs: opcao("obs") } : {}) };
  c.clientes.push(cl);
  salva(c);
  historico(`cliente ${cl.id} cadastrado`);
  console.log(`Cliente ${cl.id} (${cl.nome}). Na licença vai só o ${cl.id}; o nome fica neste PC.`);
}

function confereRecursos(lista: string[]): string[] {
  for (const r of lista)
    if (!(SUSPENSIVEIS as readonly string[]).includes(r)) falha(`"${r}" não pode ser suspenso. Suspensíveis: ${SUSPENSIVEIS.join(", ")}`);
  return lista;
}
/** "7:video_remoto;15:avisos_objeto,fotos_remotas;30:ajustes" (dias depois do vencimento). */
function etapasDe(texto: string | undefined, suspensao: string | undefined): Etapa[] {
  let etapas: Etapa[];
  if (texto) {
    etapas = texto.split(";").filter(Boolean).map((t) => {
      const [d, rs = ""] = t.split(":");
      const dias = Number(d);
      if (!Number.isInteger(dias) || dias < 0 || dias > 365) falha(`etapa "${t}": dias de 0 a 365`);
      return { dias, suspende: confereRecursos(rs.split(",").map((x) => x.trim()).filter(Boolean)) };
    });
  } else if (suspensao) {
    etapas = [{ dias: 7, suspende: confereRecursos(suspensao.split(",").map((x) => x.trim()).filter(Boolean)) }];
  } else etapas = ETAPAS_PADRAO.map((e) => ({ ...e, suspende: [...e.suspende] }));
  etapas.sort((a, b) => a.dias - b.dias);
  if (!etapas.length || etapas.length > 6) falha("de 1 a 6 etapas");
  if (etapas.some((e) => e.suspende.includes("avisos_objeto")))
    console.warn("AVISO: suspender os avisos de pessoa/veículo exige cláusula clara no contrato (ver docs/licenciamento.md).");
  return etapas;
}
const etapasDaInstalacao = (i: Instalacao): Etapa[] => i.etapas ?? [{ dias: 7, suspende: i.suspensao }];
const textoEtapas = (es: Etapa[]) => es.map((e) => `dia ${e.dias + 1}: ${e.suspende.join(", ")}`).join(" · ");

function instalacao(c: Cadastro): void {
  if (sub === "etapas") {
    // muda o cronograma de uma instalação; vale a partir da próxima licença emitida
    const inst = c.instalacoes.find((x) => x.id === exige("instalacao")) ?? falha("instalação não cadastrada");
    inst.etapas = etapasDe(exige("etapas"), undefined);
    inst.suspensao = [...new Set(inst.etapas.flatMap((e) => e.suspende))];
    salva(c);
    historico(`etapas de ${inst.id}: ${textoEtapas(inst.etapas)}`);
    console.log(`Etapas de ${inst.id}: ${textoEtapas(inst.etapas)}. Valem na próxima licença: emitir/renovar e publicar.`);
    return;
  }
  if (sub !== "nova")
    falha('use: instalacao nova --cliente c_xxx [--maquina NOME-DO-PC] [--plano mensal] [--valor 50] [--etapas "7:video_remoto;15:avisos_objeto,fotos_remotas;30:ajustes"]');
  const cl = c.clientes.find((x) => x.id === exige("cliente")) ?? falha("cliente não cadastrado");
  if (!c.base) falha('configure antes: config --base https://SEU-USUARIO.github.io/zelo-licencas --contato "WhatsApp ..."');
  const i: Instalacao = {
    id: novoId("i"),
    cliente: cl.id,
    opaco: randomBytes(18).toString("base64url"), // 144 bits: não dá para adivinhar
    plano: opcao("plano") ?? "mensal",
    valor: Number(opcao("valor") ?? 50),
    recursos: ["deteccao", "zonas", "alarme", "video_local", "video_remoto", "avisos_objeto", "fotos_remotas", "ajustes"],
    suspensao: [],
    etapas: etapasDe(opcao("etapas"), opcao("suspensao")),
    criadaEm: new Date().toISOString(),
    ...(opcao("maquina") ? { maquina: opcao("maquina") } : {}),
  };
  c.instalacoes.push(i);
  salva(c);
  i.suspensao = [...new Set(etapasDaInstalacao(i).flatMap((e) => e.suspende))];
  historico(`instalação ${i.id} do cliente ${cl.id} (${i.plano}, R$ ${i.valor}; ${textoEtapas(etapasDaInstalacao(i))})`);
  console.log(`Suspensão por atraso: ${textoEtapas(etapasDaInstalacao(i))} (depois do vencimento).`);
  console.log(`Instalação ${i.id}. No .env do computador do cliente (conta de administrador):\n`);
  console.log(`ZELO_LICENCA_URL=${c.base}/l/${i.opaco}.json`);
  console.log(`ZELO_LICENCA_INSTALACAO=${i.id}`);
  console.log(`\nDepois: emitir --instalacao ${i.id} --ate AAAA-MM-DD  e  publicar --git`);
}

function pagamento(c: Cadastro): void {
  const inst = c.instalacoes.find((x) => x.id === exige("instalacao")) ?? falha("instalação não cadastrada");
  const p: Pagamento = {
    instalacao: inst.id,
    valor: Number(opcao("valor") ?? inst.valor),
    data: opcao("data") ?? hoje(),
    registradoEm: new Date().toISOString(),
    ...(opcao("ref") ? { ref: opcao("ref") } : {}),
  };
  c.pagamentos.push(p);
  salva(c);
  historico(`pagamento de R$ ${p.valor} da instalação ${inst.id} em ${p.data}`);
  console.log(`Pagamento registrado: R$ ${p.valor} em ${p.data}. Agora: renovar --instalacao ${inst.id}`);
}

async function emiteComo(c: Cadastro, inst: Instalacao, validaAte: string, extra: Partial<DadosLicenca> = {}): Promise<Emitida> {
  const k = await chavePrivada();
  const cl = c.clientes.find((x) => x.id === inst.cliente);
  const d: DadosLicenca = {
    formato: 1,
    id: novoId("l", 9),
    instalacao: inst.id,
    cliente: cl?.id ?? inst.cliente,
    emitidaEm: new Date().toISOString(),
    validaAte,
    plano: inst.plano,
    recursos: inst.recursos,
    // tolerância = dias até a 1ª etapa (o gateway usa as etapas; o campo fica coerente)
    politica: { ...POLITICA_PADRAO, toleranciaDias: etapasDaInstalacao(inst)[0]?.dias ?? POLITICA_PADRAO.toleranciaDias },
    suspensao: [...new Set(etapasDaInstalacao(inst).flatMap((e) => e.suspende))],
    etapas: etapasDaInstalacao(inst),
    contato: c.contato || "o responsável pelo Zelo",
    ...(inst.maquina ? { maquina: inst.maquina } : {}),
    ...extra,
  };
  const arquivo = JSON.stringify(assina(d, k));
  // confere com a pública guardada antes de aceitar (chave trocada por engano não passa)
  const ok = confere(arquivo, chavePublica(readFileSync(ARQ_PUB, "utf8").trim()), inst.id, inst.maquina);
  if (!ok.ok) falha(`a licença emitida não confere com a chave pública (${ok.motivo})`);
  const e: Emitida = { id: d.id, instalacao: inst.id, emitidaEm: d.emitidaEm, validaAte, arquivo, ...(d.revogada ? { revogada: true } : {}) };
  c.licencas.push(e);
  salva(c);
  return e;
}

const ultima = (c: Cadastro, inst: string) => c.licencas.filter((l) => l.instalacao === inst).at(-1);

async function emitir(c: Cadastro): Promise<void> {
  const inst = c.instalacoes.find((x) => x.id === exige("instalacao")) ?? falha("instalação não cadastrada");
  const e = await emiteComo(c, inst, fimDoDia(exige("ate")));
  historico(`licença ${e.id} emitida para ${inst.id} até ${dataBr(e.validaAte)}`);
  console.log(`Licença ${e.id} até ${dataBr(e.validaAte)}. Falta publicar: publicar --git`);
}

async function renovar(c: Cadastro): Promise<void> {
  const inst = c.instalacoes.find((x) => x.id === exige("instalacao")) ?? falha("instalação não cadastrada");
  const u = ultima(c, inst.id);
  const pago = c.pagamentos.filter((p) => p.instalacao === inst.id).at(-1);
  if (!tem("sem-pagamento") && (!pago || (u && pago.registradoEm < u.emitidaEm)))
    falha(`nenhum pagamento registrado desde a última licença. Registre: pagamento --instalacao ${inst.id} (ou use --sem-pagamento)`);
  const meses = Number(opcao("meses") ?? 1);
  // Renova a partir do vencimento (quem paga adiantado não perde dias); vencida há tempo: de hoje.
  const base = u && !u.revogada && Date.parse(u.validaAte) > Date.now() - 7 * DIA ? u.validaAte : new Date().toISOString();
  const e = await emiteComo(c, inst, somaMeses(base, meses));
  historico(`licença ${e.id} renovada para ${inst.id} até ${dataBr(e.validaAte)} (+${meses} mês)`);
  console.log(`Renovada até ${dataBr(e.validaAte)} (licença ${e.id}). Falta publicar: publicar --git`);
}

async function revogar(c: Cadastro): Promise<void> {
  const inst = c.instalacoes.find((x) => x.id === exige("instalacao")) ?? falha("instalação não cadastrada");
  const motivo = exige("motivo");
  const u = ultima(c, inst.id);
  const e = await emiteComo(c, inst, u?.validaAte ?? new Date().toISOString(), { revogada: true, motivo });
  historico(`licença da instalação ${inst.id} REVOGADA (${e.id}): ${motivo}`);
  console.log(`Revogada (${e.id}). Suspende de uma vez: ${[...new Set(etapasDaInstalacao(inst).flatMap((x) => x.suspende))].join(", ")}. Falta publicar: publicar --git`);
}

function publicar(c: Cadastro): void {
  if (!c.publicarDir) falha("configure antes: config --publicar-dir C:\\caminho\\do\\clone\\zelo-licencas");
  const pasta = join(c.publicarDir, "l");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(c.publicarDir, ".nojekyll"), "");
  if (!existsSync(join(c.publicarDir, "index.html"))) writeFileSync(join(c.publicarDir, "index.html"), "<!doctype html><title>.</title>\n");
  let n = 0;
  for (const inst of c.instalacoes) {
    const u = ultima(c, inst.id);
    if (!u) continue;
    const alvo = join(pasta, `${inst.opaco}.json`);
    const tmp = `${alvo}.tmp`;
    writeFileSync(tmp, u.arquivo);
    renameSync(tmp, alvo); // troca atômica: quem baixa no meio vê a velha ou a nova inteira
    n++;
  }
  historico(`${n} licença(s) publicada(s) na pasta`);
  console.log(`${n} licença(s) escritas em ${pasta}.`);
  if (tem("git")) {
    const git = (...a: string[]) => spawnSync("git", ["-C", c.publicarDir, ...a], { stdio: "inherit" });
    git("add", "-A");
    git("commit", "-m", `licenças ${hoje()}`);
    const p = git("push");
    if (p.status !== 0) falha("o push não foi; a pasta está pronta, tente de novo quando a internet voltar");
    historico("publicação enviada (git push)");
    console.log("Publicado. O Zelo do cliente reconhece em até ~1 min se havia renovação pendente (24 h se estava ativa).");
  } else console.log("Para ir ao ar: publicar --git (ou faça commit e push dessa pasta).");
}

function situacao(c: Cadastro, inst: Instalacao): { estado: string; ate?: string } {
  const u = ultima(c, inst.id);
  if (!u) return { estado: "sem licença" };
  const lic = JSON.parse(Buffer.from((JSON.parse(u.arquivo) as ArquivoLicenca).dados, "base64url").toString()) as DadosLicenca;
  return { estado: avalia(lic, Date.now(), Date.parse(inst.criadaEm), false).estado, ate: u.validaAte };
}

function listar(c: Cadastro, dias?: number): void {
  const linhas = c.instalacoes
    .map((i) => {
      const s = situacao(c, i);
      const cl = c.clientes.find((x) => x.id === i.cliente);
      const pago = c.pagamentos.filter((p) => p.instalacao === i.id).at(-1);
      return { i, s, cl, pago, falta: s.ate ? Math.floor((Date.parse(s.ate) - Date.now()) / DIA) : -Infinity };
    })
    .filter((l) => dias === undefined || l.falta <= dias)
    .sort((a, b) => a.falta - b.falta);
  if (!linhas.length) return console.log(dias === undefined ? "Nenhuma instalação." : `Nada vence nos próximos ${dias} dias.`);
  for (const l of linhas)
    console.log(
      `${l.i.id}  ${(l.cl?.nome ?? l.i.cliente).padEnd(22).slice(0, 22)}  ${l.s.estado.padEnd(11)}  ${l.s.ate ? `até ${dataBr(l.s.ate)} (${l.falta} d)` : ""}  último pagamento: ${l.pago ? `${l.pago.data} R$ ${l.pago.valor}` : "-"}`,
    );
}

async function conferir(): Promise<void> {
  const fonte = sub ?? falha("use: conferir <arquivo ou URL> --instalacao i_xxx");
  const texto = /^https?:\/\//.test(fonte) ? await (await fetch(fonte)).text() : readFileSync(fonte, "utf8");
  const r = confere(texto, chavePublica(readFileSync(ARQ_PUB, "utf8").trim()), exige("instalacao"));
  if (!r.ok) falha(r.motivo);
  console.log(`OK: ${r.lic.id}, ${r.lic.plano}, até ${dataBr(r.lic.validaAte)}${r.lic.revogada ? ", REVOGADA" : ""}; atraso: ${r.lic.etapas ? textoEtapas(r.lic.etapas) : r.lic.suspensao.join(", ") || "nada"}`);
}

const AJUDA = `Zelo — licenças (rode no SEU computador, nunca no do cliente). Dados em ${DIR}

  chaves criar                         cria a chave (senha + cofre do Windows). Uma vez só.
  chaves exportar --para ARQ           backup portátil da chave (só com senha)
  chaves publica | gravar-no-gateway   mostra a chave pública | grava no código do gateway
  config --contato "WhatsApp ..." --base https://USUARIO.github.io/zelo-licencas --publicar-dir PASTA
  cliente novo --nome "Nome"           cadastra (o nome não vai na licença)
  instalacao nova --cliente c_x [--maquina NOME-PC] [--valor 50] [--etapas "7:video_remoto;15:avisos_objeto,fotos_remotas;30:ajustes"]
  pagamento --instalacao i_x [--valor 50] [--data AAAA-MM-DD] [--ref "pix ..."]
  emitir --instalacao i_x --ate AAAA-MM-DD
  renovar --instalacao i_x [--meses 1]   (exige pagamento registrado; --sem-pagamento para cortesia)
  instalacao etapas --instalacao i_x --etapas "7:video_remoto;15:avisos_objeto,fotos_remotas;30:ajustes"
  revogar --instalacao i_x --motivo "..."
  publicar [--git]                     escreve as licenças na pasta publicada (e faz push)
  listar | vencimentos [--dias 10] | historico
  conferir <arquivo|URL> --instalacao i_x
`;

async function main(): Promise<void> {
  if (cmd === "chaves") return chaves();
  if (cmd === "config") return config();
  if (cmd === "conferir") return conferir();
  const c = carrega();
  switch (cmd) {
    case "cliente":
      return cliente(c);
    case "instalacao":
      return instalacao(c);
    case "pagamento":
      return pagamento(c);
    case "emitir":
      return emitir(c);
    case "renovar":
      return renovar(c);
    case "revogar":
      return revogar(c);
    case "publicar":
      return publicar(c);
    case "listar":
      return listar(c);
    case "vencimentos":
      return listar(c, Number(opcao("dias") ?? 10));
    case "historico":
      return console.log(existsSync(join(DIR, "historico.log")) ? readFileSync(join(DIR, "historico.log"), "utf8") : "(vazio)");
    default:
      console.log(AJUDA);
  }
}
void main();
