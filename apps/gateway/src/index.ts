import {
  createReadStream,
  copyFileSync,
  rmSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { basename, extname, join, normalize, resolve } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ClientMsg,
  encodeFrameBin,
  type HelloMsg,
  type AgendaItem,
  type AvisosMsg,
  type GruposAviso,
  PERFIL_PADRAO,
  type PerfilAvisos,
  type Ponto,
  type TipoZona,
  type ZonaEventoMsg,
  type ZonasCamera,
  type ZonasMsg,
  type GruposCanal,
  type ModoModelo,
  type ServerMsg,
  type SnapshotMsg,
  FPS_VIVO_MAX,
  FPS_VIVO_MIN,
  type FpsVivo,
  type IgnoradoMsg,
  type TetoEstado,
  type TetoModo,
  type TetoMsg,
  type RedeLentaMsg,
  type ModoRede,
  type RedeEstado,
  MODOS_REDE,
  type FpsMsg,
  type AlvoEcon,
  type ModoRecursos,
  type PresetEcon,
  type RecursosMsg,
  PRESETS_ECON,
  type ResVivo,
  type LicencaMsg,
} from "@zelo/protocol";
import { WebSocketServer, type WebSocket } from "ws";
import { config } from "./config.js";
import { Agenda, validaItens } from "./agenda.js";
import { alarmeDoAmbiente } from "./alarme.js";
import { Vigia } from "./vigia.js";
import { Avisos, ID_VISITA } from "./avisos.js";
import { Locais } from "./locais.js";
import { Push } from "./push.js";
import { type CabecalhoQuadro, Detector } from "./detector.js";
import { ALVO_H264_MS, Fluxo } from "./fluxo.js";
import { AlvoPainel, type Decisao } from "./alvo.js";
import { achaEstado, gravaAtomico, guardaQuebrado, ondeProcurar } from "./estado.js";
import { Espia } from "./espia.js";
import * as rota from "./rota.js";
import { Caminho, type Dica, LONGE_MS, PERTO_MS } from "./caminho.js";
import { Licenca, chavePublica } from "./licenca.js";
import { CHAVE_PUBLICA_LICENCA } from "./licenca-chave.js";

const here = dirname(fileURLToPath(import.meta.url));
// ZELO_PAINEL_DIR: outro build do painel, só para A/B na pilha de teste (scripts/e2e/painel-cpu.mjs)
// sem trocar o que a produção serve.
const panelDir = process.env.ZELO_PAINEL_DIR?.trim() ? resolve(process.env.ZELO_PAINEL_DIR) : resolve(here, "../../panel/dist");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

// /assets/* tem hash no nome (nunca muda): cache de 1 ano, o celular não baixa de
// novo. Página, manifest e sw.js: sempre revalidar, para pegar a versão nova.
function cacheControl(urlPath: string): string {
  return urlPath.startsWith("/assets/") || urlPath.startsWith("/icons/")
    ? "public, max-age=31536000, immutable"
    : "no-cache";
}

// ── Servidor HTTP: serve o painel buildado (SPA fallback para index.html) ──
// Fotos dos avisos (abrem ao tocar na notificação). Fora do git: imagens do cliente.
// Pasta dos dados (estado, fotos, avisos). ZELO_DADOS aponta outra pasta para uma segunda
// pilha de teste (ex.: teste de carga em outra porta) não mexer nos dados de produção.
const dadosDir = process.env.ZELO_DADOS?.trim() ? resolve(process.env.ZELO_DADOS) : resolve(here, "../../..");
const eventosDir = join(dadosDir, ".zelo-eventos");
// Saúde (13/10): GET /saude responde em JSON o que está de pé, sem custo quando ninguém pergunta.
// Guardado aqui: a última fase de cada conexão de câmera e quando o detector falou por último.
const subiuEm = Date.now();
const fases = new Map<string, { fase: string; desde: number }>();
let detectorFalouEm = 0;

const http = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
  if (urlPath === "/saude") {
    const agora = Date.now();
    const cameras = Object.fromEntries(
      [...fases].map(([k, v]) => [k, { fase: v.fase, ha_s: Math.round((agora - v.desde) / 1000) }]),
    );
    // inclui o sinal de vida (a cada 5 s), que não vira mensagem: só o cão de guarda o vê
    const falou = Math.max(detectorFalouEm, detector.ouvidoEm ?? 0);
    const quedas = [...fases.values()].filter((v) => v.fase !== "streaming" && v.fase !== "parado").length;
    const corpo = {
      ok: agora - falou < 30_000 && quedas === 0,
      ligado_ha_min: Math.round((agora - subiuEm) / 60_000),
      detector_falou_ha_s: falou ? Math.round((agora - falou) / 1000) : null,
      conexoes_com_problema: quedas,
      cameras,
      teto: tetoAgora,
      // Rede das câmeras: o modo e, por câmera, onde ela respondeu e por qual caminho. É daqui
      // que a fumaça e o diagnóstico sabem se o Zelo está indo pelo Tailscale à toa.
      rede: {
        modo: estado.rede ?? "automatico",
        desvios: (redeAgora?.cameras ?? []).filter((c) => c.desvio).map((c) => c.channel),
        cameras: Object.fromEntries((redeAgora?.cameras ?? []).map((c) => [c.channel, `${c.host} (${c.caminho})`])),
      },
      painéis: clients.size,
      aparelhos_push: push.aparelhos,
      ...(locais.configurado ? { locais: locais.resumo() } : {}),
      memoria_gateway_mb: Math.round(process.memoryUsage().rss / 1048576),
      // O que o gateway REALMENTE carregou de zonas, agendamentos e avisos. Está aqui para a
      // fumaça comparar com o arquivo: em 19/10 o estado falhava em silêncio na partida e o
      // primeiro ajuste no painel gravava o vazio por cima, apagando as zonas do dono.
      estado: {
        zonas: Object.keys(estado.zonas).length,
        agenda: estado.agenda.length,
        avisos: Object.keys(estado.avisos).length,
      },
      licenca: licenca ? { estado: licenca.estado, suspensos: licenca.msg().suspensos, sem_conexao: licenca.msg().semConexao } : "desligada",
    };
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(corpo, null, 1));
    return;
  }
  const evento = /^\/eventos\/([^/]+)\.jpg$/.exec(urlPath);
  if (evento) {
    const arq = join(eventosDir, `${evento[1]}.jpg`);
    if (!ID_VISITA.test(evento[1]) || !existsSync(arq)) {
      res.writeHead(404).end();
      return;
    }
    // Licença (etapa "fotos e histórico no celular"): foto de aviso de pessoa/veículo/cachorro não
    // sai para fora desta máquina. Foto de ZONA (…-i-…, …-c-…) sai sempre: é do alerta de invasão.
    if (/^\d+-[pva]-/.test(evento[1]) && !ehLocal(req) && licenca && !licenca.permite("fotos_remotas")) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }).end("suspenso pela licença");
      return;
    }
    // no-cache: a foto do aviso é trocada pela melhor da visita quando o objeto sai
    res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "no-cache" });
    createReadStream(arq).pipe(res);
    return;
  }
  let filePath = normalize(join(panelDir, urlPath));
  if (!filePath.startsWith(panelDir)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(panelDir, "index.html");
  }
  if (!existsSync(filePath)) {
    res.writeHead(404).end("painel não buildado: rode `pnpm build`");
    return;
  }
  const tipo = MIME[extname(filePath)] ?? "application/octet-stream";
  // .br gerado no build do painel: comprimido uma vez, servido pronto (sem CPU aqui).
  const br = `${filePath}.br`;
  const usaBr = /br/.test(String(req.headers["accept-encoding"] ?? "")) && existsSync(br);
  res.writeHead(200, {
    "content-type": tipo,
    "cache-control": cacheControl(urlPath),
    vary: "accept-encoding",
    ...(usaBr ? { "content-encoding": "br" } : {}),
  });
  createReadStream(usaBr ? br : filePath).pipe(res);
});

// ── Estado salvo: câmeras com detecção, Pessoas/Veículos e modo do modelo ──
// Na raiz do repo, fora do git. Vale com o painel fechado e sobrevive a reinício.
const estadoPath = join(dadosDir, ".zelo-estado.json");

interface EstadoSalvo {
  detectar: number[];
  modo: ModoModelo;
  grupos: Record<number, GruposCanal>;
  agenda: AgendaItem[];
  avisos: Record<number, GruposAviso>; // o que cada câmera avisa no celular (alarme armado)
  zonas: Record<number, ZonasCamera>; // zonas de invasão/campainha desenhadas por câmera
  zonasDesligadas: Record<number, TipoZona[]>; // desenhadas mas desligadas (não alertam)
  perfil: PerfilAvisos; // quantidade de avisos de pessoa/veículo
  fps?: FpsVivo; // teto do ao vivo normal: "auto" ou 11..15 (ausente = "auto")
  res?: ResVivo; // resolução do vídeo normal (ausente = "auto")
  teto?: TetoModo; // quantas câmeras detectam ao mesmo tempo (ausente = "auto")
  recursos?: ModoRecursos; // modo de recursos (ausente = "hibrido"); ver detector/recursos.py
  rede?: ModoRede; // onde procurar as câmeras (ausente = "automatico"); ver detector/rede.py
  buscaAuto?: boolean; // procurar sozinho a câmera que sumiu (ausente = sim); ver detector/busca.py
  preset?: PresetEcon; // preset de referência do econômico (ausente = "veryfast")
  alvo?: AlvoEcon; // vídeo parado que o econômico tolera (ausente = ZELO_ALVO_H264_MS); ver alvo.ts
  ignorar: Record<number, number[][]>; // "isto não é pessoa": caixas marcadas pela tela
}

function validaGrupos(g: unknown): Record<number, GruposCanal> {
  const out: Record<number, GruposCanal> = {};
  const src = (g && typeof g === "object" ? g : {}) as Record<string, Partial<GruposCanal>>;
  for (let ch = 1; ch <= config.channels; ch++) {
    const v = src[ch] ?? {};
    out[ch] = {
      pessoas: v.pessoas !== false,
      veiculos: v.veiculos !== false,
      animais: v.animais === true && config.animais.includes(ch),
    };
  }
  return out;
}

function validaDetectar(lista: unknown[]): number[] {
  const ok = lista.filter(
    (c): c is number => Number.isInteger(c) && (c as number) >= 1 && (c as number) <= config.channels,
  );
  // Ordem = ordem em que a detecção foi ligada (a mais antiga primeiro): é ela que
  // sai quando o cliente liga uma câmera além do teto.
  return [...new Set(ok)].slice(0, config.maxDeteccoes);
}

function validaAvisos(v: unknown): Record<number, GruposAviso> {
  const out: Record<number, GruposAviso> = {};
  // Formato antigo (lista de câmeras, só pessoas) vira o novo.
  const entradas: [unknown, unknown][] = Array.isArray(v)
    ? v.map((c) => [c, { pessoas: true, veiculos: false }])
    : typeof v === "object" && v !== null
      ? Object.entries(v)
      : [];
  for (const [k, g] of entradas) {
    const ch = Number(k);
    if (!Number.isInteger(ch) || ch < 1 || ch > config.channels || typeof g !== "object" || !g) continue;
    const { pessoas, veiculos, sempre, zonas } = g as Partial<GruposAviso>;
    // cachorro: só nas câmeras que têm essa detecção
    const animais = (g as Partial<GruposAviso>).animais === true && config.animais.includes(ch);
    // "zonas" só é guardado quando desligado (o padrão é avisar).
    if (pessoas || veiculos || animais || sempre || zonas === false) {
      out[ch] = {
        pessoas: pessoas === true,
        veiculos: veiculos === true,
        ...(animais ? { animais: true } : {}),
        sempre: sempre === true,
        ...(zonas === false ? { zonas: false } : {}),
      };
    }
  }
  return out;
}

function validaPontos(v: unknown): Ponto[] | null {
  if (!Array.isArray(v) || v.length < 3 || v.length > 24) return null;
  const pts: Ponto[] = [];
  for (const p of v) {
    if (!Array.isArray(p) || p.length !== 2) return null;
    const [x, y] = p.map(Number);
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
    pts.push([Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]);
  }
  return pts;
}

function validaZonas(v: unknown): Record<number, ZonasCamera> {
  const out: Record<number, ZonasCamera> = {};
  if (typeof v !== "object" || v === null) return out;
  for (const [k, z] of Object.entries(v)) {
    const ch = Number(k);
    if (!Number.isInteger(ch) || ch < 1 || ch > config.channels || typeof z !== "object" || !z) continue;
    const zc: ZonasCamera = {};
    for (const tipo of ["invasao", "campainha"] as const) {
      const pts = validaPontos((z as ZonasCamera)[tipo]);
      if (pts) zc[tipo] = pts;
    }
    if (zc.invasao || zc.campainha) out[ch] = zc;
  }
  return out;
}

function validaPerfil(v: unknown): PerfilAvisos {
  const p = (v && typeof v === "object" ? v : {}) as Partial<PerfilAvisos>;
  const intervalo = Number(p.intervalo);
  return {
    intervalo: intervalo >= 0 && intervalo <= 600 ? Math.round(intervalo) : PERFIL_PADRAO.intervalo,
    saida: p.saida === "som" || p.saida === "nenhuma" ? p.saida : "silenciosa",
    alarme: p.alarme !== false,
    locais: p.locais !== false,
  };
}

const MAX_IGNORADAS = 12; // por câmera; cada uma custa uma comparação por caixa detectada

// [x, y, w, h] = ninguém é detectado ali (sobreposição de 50%); com um 5º número a caixa vale
// só para um grupo (1 = pessoas, 2 = veículos, 3 = cachorros; marcada a partir de um aviso, mais tolerante
// com o tamanho — ver detector/camera.py:_no_lugar).
function validaCaixa(c: unknown): number[] | null {
  if (!Array.isArray(c) || (c.length !== 4 && c.length !== 5)) return null;
  const [x, y, w, h, g] = c.map(Number);
  if (!(x >= 0 && y >= 0 && w > 0.005 && h > 0.005 && x + w <= 1.001 && y + h <= 1.001)) return null;
  const caixa = [x, y, w, h].map((n) => Math.round(n * 1e4) / 1e4);
  if (c.length === 4) return caixa;
  return g === 1 || g === 2 || g === 3 ? [...caixa, g] : null;
}

function validaIgnorar(v: unknown): Record<number, number[][]> {
  const out: Record<number, number[][]> = {};
  if (typeof v !== "object" || v === null) return out;
  for (const [k, lista] of Object.entries(v)) {
    const ch = Number(k);
    if (!Number.isInteger(ch) || ch < 1 || ch > config.channels || !Array.isArray(lista)) continue;
    const caixas = lista.map(validaCaixa).filter((c): c is number[] => c !== null).slice(0, MAX_IGNORADAS);
    if (caixas.length) out[ch] = caixas;
  }
  return out;
}

const TIPOS_ZONA = ["invasao", "campainha"] as const;

/** Só vale desligar zona que existe: apagar a zona apaga a marca junto. */
function validaDesligadas(v: unknown, zonas: Record<number, ZonasCamera>): Record<number, TipoZona[]> {
  const out: Record<number, TipoZona[]> = {};
  if (typeof v !== "object" || v === null) return out;
  for (const [k, lista] of Object.entries(v)) {
    const ch = Number(k);
    if (!zonas[ch] || !Array.isArray(lista)) continue;
    const tipos = TIPOS_ZONA.filter((t) => lista.includes(t) && zonas[ch][t]);
    if (tipos.length) out[ch] = tipos;
  }
  return out;
}

// Sem modelo da noite no .env só existe o 26n.
function modoValido(m: unknown): m is ModoModelo {
  return m === "n" || ((m === "hibrido" || m === "s" || m === "auto") && Boolean(config.modelNoite));
}

function fpsValido(m: unknown): m is FpsVivo {
  return m === "auto" || (Number.isInteger(m) && (m as number) >= FPS_VIVO_MIN && (m as number) <= FPS_VIVO_MAX);
}

function resValida(r: unknown): r is ResVivo {
  return r === "auto" || r === "inteira" || r === "menor";
}

function carregaEstado(): EstadoSalvo {
  const padrao: EstadoSalvo = {
    detectar: validaDetectar(Array.from({ length: config.channels }, (_, i) => i + 1)),
    modo: config.modelNoite ? "hibrido" : "n",
    grupos: validaGrupos({}),
    agenda: [],
    avisos: {},
    zonas: {},
    zonasDesligadas: {},
    perfil: { ...PERFIL_PADRAO },
    ignorar: {},
  };
  // Procura no arquivo de sempre, na cópia de antes da última gravação e nos backups diários
  // (ver estado.ts). Antes havia só o primeiro, e qualquer problema nele virava "começa do zero"
  // em silêncio — com o primeiro ajuste no painel gravando esse zero por cima.
  const achado = achaEstado(ondeProcurar(estadoPath, join(dadosDir, ".zelo-backup")), (texto) =>
    tentaLerEstado(texto, padrao),
  );
  if (!achado) {
    console.error("[gateway] ⚠ nenhum estado pôde ser lido; começando do padrão");
    guardaQuebrado(estadoPath);
    return padrao;
  }
  if (achado.foiReserva) {
    const guardado = guardaQuebrado(estadoPath);
    console.error(
      `[gateway] ⚠ ${estadoPath} não serviu; estado recuperado de ${achado.de}` +
        (guardado ? ` (o que não deu para ler ficou em ${guardado})` : ""),
    );
  }
  return achado.valor;
}

function tentaLerEstado(texto: string, padrao: EstadoSalvo): EstadoSalvo | null {
  try {
    const s = JSON.parse(texto) as Partial<EstadoSalvo>;
    return {
      detectar: Array.isArray(s.detectar) ? validaDetectar(s.detectar) : padrao.detectar,
      modo: modoValido(s.modo) ? s.modo : padrao.modo,
      grupos: validaGrupos(s.grupos),
      agenda: validaItens(s.agenda),
      avisos: validaAvisos(s.avisos),
      zonas: validaZonas(s.zonas),
      zonasDesligadas: validaDesligadas(s.zonasDesligadas, validaZonas(s.zonas)),
      perfil: validaPerfil(s.perfil),
      ignorar: validaIgnorar(s.ignorar),
      fps: fpsValido(s.fps) ? s.fps : "auto",
      res: resValida(s.res) ? s.res : "auto",
      recursos: modoRecursosValido(s.recursos) ? s.recursos : "hibrido",
      rede: modoRedeValido(s.rede) ? s.rede : "automatico",
      buscaAuto: s.buscaAuto !== false,
      preset: presetValido(s.preset) ? s.preset : "veryfast",
      ...(alvoValido(s.alvo) ? { alvo: s.alvo } : {}),
    };
  } catch (err) {
    // Dizer POR QUE não deu. O `catch` mudo é a origem desta classe de bug: o estado sumia e
    // ninguém ficava sabendo até as zonas terem ido embora.
    console.error(`[gateway] estado ilegível: ${(err as Error).message}`);
    return null;
  }
}

const estado = carregaEstado();
// Teto do ao vivo normal em vigor agora (o detector avisa quando muda; ver detector/fps.py).
let fpsAtual = FPS_VIVO_MAX;
let videoAgora = { menor: false, economia: false };
// Teto de detecção em vigor (o detector avisa; ver detector/teto.py).
let tetoAgora: TetoEstado = { modo: "auto", ativas: 6, pausadas: [] };
const semH264 = new Set<number>(); // câmeras sem ao vivo econômico (HEVC): ver detector/camera.py
// `function` e não `const`, de propósito: `carregaEstado()` roda ANTES desta linha (linha 402) e
// um `const` ainda não existe lá — a leitura do estado estourava, o `catch` mudo devolvia o
// padrão vazio e o primeiro ajuste no painel gravava esse vazio por cima. Foi assim que as zonas
// e os avisos do dono sumiram entre 18 e 19/10. Declaração de função sobe para o topo do módulo.
function modoRecursosValido(v: unknown): v is ModoRecursos {
  return v === "manual" || v === "hibrido" || v === "automatico";
}
// `function`, nunca `const`: validador usado na carga do estado não pode cair em zona morta
// temporal (a lição de 19/10 — as zonas do dono sumiram por isso).
function modoRedeValido(v: unknown): v is ModoRede {
  return MODOS_REDE.includes(v as ModoRede);
}
function presetValido(v: unknown): v is PresetEcon {
  return PRESETS_ECON.includes(v as PresetEcon);
}
function alvoValido(v: unknown): v is AlvoEcon {
  return v === 1500 || v === 800;
}
/** Escolha do dono para o alvo do econômico; sem escolha, o que veio do .env. */
const alvoEscolhido = (): AlvoEcon => estado.alvo ?? (ALVO_H264_MS >= 1500 ? 1500 : 800);
// Quem decide o alvo de cada painel (alvo.ts) e o que está valendo nele agora.
const alvosPainel = new WeakMap<WebSocket, AlvoPainel>();
const alvoAgora = new WeakMap<WebSocket, Decisao>();
// Onde cada câmera está sendo encontrada agora (o detector avisa a cada sonda; detector/rede.py).
// Só o retrato: a ESCOLHA do modo mora no estado salvo, como a de recursos.
let redeAgora: RedeEstado | undefined;

// Preset em vigor agora (o detector avisa quando o modo de recursos troca; detector/recursos.py).
let recursosAgora: { preset: PresetEcon; motivo?: string } = { preset: "veryfast" };
const msgRecursos = (ws?: WebSocket): RecursosMsg => {
  // O alvo é POR PAINEL (o celular no 4G e o PC no cabo não vivem a mesma rede), então esta
  // mensagem sai para cada um com o dele; sem painel, vale a escolha do dono.
  const d = ws ? alvoAgora.get(ws) : undefined;
  return {
    type: "recursos",
    modo: estado.recursos ?? "hibrido",
    escolha: estado.preset ?? "veryfast",
    preset: recursosAgora.preset,
    ...(recursosAgora.motivo ? { motivo: recursosAgora.motivo } : {}),
    alvo: d?.alvo ?? alvoEscolhido(),
    alvoEscolha: alvoEscolhido(),
    alvoMotivo: d?.motivo ?? "escolha do dono",
  };
};
/** Manda a cada painel o estado de recursos COM o alvo dele. */
function espalhaRecursos(): void {
  for (const [ws] of clients) if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msgRecursos(ws)));
}
const tetoValido = (v: unknown): v is TetoModo => v === 4 || v === 5 || v === 6 || v === "auto";
const msgVideo = (): FpsMsg => ({
  type: "fps",
  modo: estado.fps ?? "auto",
  res: estado.res ?? "auto",
  atual: fpsAtual,
  ...videoAgora,
});

// Backup diário (13/10): cópia do estado e das caixas dos avisos em .zelo-backup/AAAA-MM-DD/,
// guardando 14 dias. Roda na partida e a cada 24 h; custo: copiar dois arquivos pequenos.
function fazBackup(): void {
  try {
    const raiz = join(dadosDir, ".zelo-backup");
    const dia = new Date().toISOString().slice(0, 10);
    const pasta = join(raiz, dia);
    mkdirSync(pasta, { recursive: true });
    for (const arq of [estadoPath, join(eventosDir, "caixas.json")]) {
      if (existsSync(arq)) copyFileSync(arq, join(pasta, basename(arq)));
    }
    for (const velho of readdirSync(raiz).sort().slice(0, -14)) rmSync(join(raiz, velho), { recursive: true, force: true });
  } catch (err) {
    console.error(`[gateway] backup falhou: ${(err as Error).message}`);
  }
}
setTimeout(fazBackup, 60_000).unref();
setInterval(fazBackup, 24 * 3600_000).unref();

/**
 * Grava o estado SEM poder deixá-lo pela metade (19/10).
 *
 * Antes era um `writeFileSync` direto no arquivo final: ele trunca e depois escreve. O gateway é
 * morto a cada reinício (atalho, tarefa do Windows, `reinicia-producao.ps1`), e morrer nessa
 * fresta deixava um JSON cortado. Na partida seguinte o `carregaEstado()` não conseguia ler,
 * voltava ao padrão **em silêncio**, e o primeiro toque no painel gravava esse padrão por cima:
 * zonas, agendamentos e avisos apagados para sempre. Foi o que o dono viu em 19/10 — 5 zonas e
 * 5 avisos perdidos entre o backup do dia 18 e o do dia 19.
 *
 * Agora: escreve num arquivo ao lado, guarda a cópia do que estava valendo e só então TROCA o
 * nome. Trocar nome é atômico no mesmo disco — ou vale o arquivo velho inteiro, ou o novo
 * inteiro, nunca um pedaço. Custo: um arquivo pequeno a mais por gravação, e gravação só
 * acontece quando alguém mexe num ajuste, não por quadro.
 */
function salvaEstado(): void {
  try {
    gravaAtomico(estadoPath, JSON.stringify(estado));
  } catch (err) {
    console.error(`[gateway] não salvou ${estadoPath}: ${(err as Error).message}`);
  }
}

// ── Hub WebSocket ──────────────────────────────────────────────────────
const wss = new WebSocketServer({ server: http, path: "/ws" });
// Cada painel conectado -> câmeras que ele está vendo ao vivo.
const clients = new Map<WebSocket, Set<number>>();
// Controle de atraso do vídeo e formato (JPEG ou H.264) de cada painel: ver fluxo.ts.
const fluxos = new WeakMap<WebSocket, Fluxo>();

// Espião do ao vivo (só com ZELO_FLUXO_DEBUG=1, nunca na produção): ver `espia.ts`. Pergunta a
// cada painel econômico quais câmeras estão no escuro esperando quadro-chave; desligado, é `null`.
const espia = Espia.liga(() => {
  const m = new Map<number, boolean>();
  for (const [ws, vendo] of clients) {
    const f = fluxos.get(ws);
    if (!f || !f.h264) continue;
    for (const ch of vendo) if (!m.get(ch)) m.set(ch, f.aguardaChave(ch));
  }
  return m;
});
// O ao vivo econômico repassa o H.264 do stream de exibição: só existe quando esse stream
// é o substream do DVR (fonte "hibrido" ou "substream"; o principal é H.265).
const h264Disponivel = config.fonte !== "principal";
// Último quadro de cada câmera (tirado ao fechar o ao vivo): quem abre o painel vê na
// hora. Em disco fica a mensagem completa (PNG + JPEG) para sobreviver a reinício sem
// abrir conexão com o DVR; aos painéis vai só o JPEG (~4× menor; pesa no celular).
const fotosDir = join(dadosDir, ".zelo-fotos");
const fotos = new Map<number, string>();

/** Versão enviada aos painéis: sem o PNG quando há JPEG (fotos antigas só têm PNG). */
function fotoLeve(msg: SnapshotMsg): string {
  if (!msg.jpeg) return JSON.stringify(msg);
  const { png: _png, ...leve } = msg;
  return JSON.stringify(leve);
}

try {
  for (const nome of readdirSync(fotosDir)) {
    const ch = Number(/^canal-(\d+)\.json$/.exec(nome)?.[1]);
    if (ch >= 1 && ch <= config.channels) {
      fotos.set(ch, fotoLeve(JSON.parse(readFileSync(join(fotosDir, nome), "utf8")) as SnapshotMsg));
    }
  }
} catch {
  /* primeira vez: sem fotos ainda */
}

function salvaFoto(ch: number, data: string): void {
  try {
    mkdirSync(fotosDir, { recursive: true });
    writeFileSync(join(fotosDir, `canal-${ch}.json`), data);
  } catch (err) {
    console.error(`[gateway] não salvou a foto do canal ${ch}: ${(err as Error).message}`);
  }
}

const hello = (): HelloMsg => ({
  type: "hello",
  channels: config.channels,
  model: config.modelNoite ? `${config.model} / noite ${config.modelNoite}` : config.model,
  device: config.device,
  fonte: config.fonte,
  modo: estado.modo,
  hibridoDisponivel: Boolean(config.modelNoite),
  detectar: estado.detectar,
  maxDeteccoes: config.maxDeteccoes,
  teto: { ...tetoAgora, modo: estado.teto ?? "auto" },
  grupos: estado.grupos,
  alarme: alarme !== undefined,
  nomes: config.nomes,
  h264: h264Disponivel,
  busca: config.busca,
  buscaFaixa: config.buscaFaixa,
  buscaAuto: estado.buscaAuto !== false,
  animais: config.animais,
  // Modo de rede: a escolha é do estado salvo (vale para a máquina que lê as câmeras); o
  // retrato de onde cada câmera está vem do detector e pode ainda não ter chegado.
  rede: { modo: estado.rede ?? "automatico", cameras: redeAgora?.cameras ?? [], ...(redeAgora?.quando ? { quando: redeAgora.quando } : {}) },
  recursos: {
    modo: estado.recursos ?? "hibrido",
    escolha: estado.preset ?? "veryfast",
    // O `hello` é o mesmo para todos, então aqui vai a escolha do dono; o alvo DESTE painel chega
    // na 1ª mensagem `recursos` dele (msgRecursos(ws)), no máximo um pulso depois.
    alvo: alvoEscolhido(),
    alvoEscolha: alvoEscolhido(),
    alvoMotivo: "escolha do dono",
    preset: recursosAgora.preset,
    ...(recursosAgora.motivo ? { motivo: recursosAgora.motivo } : {}),
  },
  fps: {
    modo: estado.fps ?? "auto",
    atual: fpsAtual,
    min: FPS_VIVO_MIN,
    max: FPS_VIVO_MAX,
    res: estado.res ?? "auto",
    ...videoAgora,
  },
});

// "Último frame vence" também na saída: cliente que não está lendo (janela
// minimizada congela a página no Edge, rede lenta) perde frames em vez de
// acumulá-los na memória do gateway. ~1 MB ≈ 1 s de vídeo dos 4 canais.
const MAX_BUFFERED = 1_000_000;

function envia(ws: WebSocket, data: string | Uint8Array, descartavel: boolean): void {
  if (ws.readyState !== ws.OPEN) return;
  if (descartavel && ws.bufferedAmount > MAX_BUFFERED) return;
  ws.send(data);
}

function broadcast(msg: ServerMsg): void {
  const data = JSON.stringify(msg);
  for (const ws of clients.keys()) envia(ws, data, false);
}

const detector = new Detector();

// Alarme: o gateway guarda o último estado e o envia a todos os painéis (PC e celular).
// Lê quando um painel pede (ver/atualizar), depois de cada comando e pela vigia (abaixo).
const nuvemDeTeste = /^([\w.-]+):(\d+)$/.exec(config.alarme.nuvem ?? "");
if (nuvemDeTeste) console.log(`[alarme] TESTE: central de mentira em ${nuvemDeTeste[0]}`);
const alarme = alarmeDoAmbiente(
  config.alarme.mac,
  config.alarme.senha,
  (e) => {
    broadcast({ type: "alarme", ...e });
    avisos.alarmeLido(e, estado.perfil.alarme); // push quando muda entre armado e desarmado
  },
  (m) => console.log(`[${new Date().toLocaleTimeString("pt-BR")}] ${m}`),
  nuvemDeTeste ? { host: nuvemDeTeste[1], porta: Number(nuvemDeTeste[2]) } : undefined,
);

// Agenda do alarme: usa a mesma rotina do botão; "ok" = a central confirmou o estado pedido.
// ZELO_ALARME_SIMULAR=1 troca a central por uma de mentira (testar sem armar o real).
const simular = process.env.ZELO_ALARME_SIMULAR === "1";
const agenda = alarme
  ? new Agenda(
      async (acao) => {
        if (simular) {
          console.log(`[agenda] SIMULADO: ${acao}`);
          return { ok: true, falha: null };
        }
        await alarme.executar(acao);
        const e = alarme.estado;
        const quer = acao === "armar" ? "armado" : "desarmado";
        return { ok: e.situacao === quer && !e.falha, falha: e.falha ?? (e.situacao === quer ? null : "central não confirmou") };
      },
      (m) => broadcast(m),
      (m) => console.log(`[${new Date().toLocaleTimeString("pt-BR")}] ${m}`),
    )
  : undefined;
agenda?.definir(estado.agenda);

// Avisos no celular (Web Push). Chaves VAPID e aparelhos em .zelo-push.json (fora do git).
const logHora = (m: string) => console.log(`[${new Date().toLocaleTimeString("pt-BR")}] ${m}`);
const push = new Push(
  join(dadosDir, ".zelo-push.json"),
  process.env.ZELO_PUSH_CONTATO?.trim() || "mailto:zelo@example.com",
  logHora,
);
const avisos = new Avisos(
  push,
  eventosDir,
  (ch) => config.nomes[ch] ?? `Canal ${ch}`,
  async () => {
    if (process.env.ZELO_AVISOS_SEMPRE === "1") return true; // só para teste
    if (!alarme) return false;
    // Lê a central só quando há visita numa câmera marcada (cache de 60 s): sem timer.
    await alarme.atualizar(60_000);
    return alarme.estado.situacao === "armado";
  },
  (ch) => estado.avisos[ch]?.sempre === true,
  logHora,
  (ch) => estado.avisos[ch]?.zonas !== false,
  () => estado.perfil.saida,
  () => licenca?.permite("avisos_objeto") ?? true,
);
// Local inteiro sem câmera (escritório, chácara): avisa depois de 5 min e na volta. Só reage às
// fases que o detector já manda; timer só enquanto um local está caindo ou voltando.
const locais = new Locais(
  config.locais,
  (m) => avisos.local(m, estado.perfil.locais !== false),
  logHora,
  config.localForaS * 1000,
  config.localVoltaS * 1000,
);
if (locais.configurado)
  logHora(`[local] vigiando ${Object.entries(config.locais).map(([n, c]) => `${n} (${c.join(",")})`).join(", ")}; aviso depois de ${config.localForaS} s fora`);
// Uma pergunta só, na partida: existe a tarefa de rotas locais? Sem ela, o Zelo nunca mexe em
// rota nem volta a perguntar (ver rota.ts e scripts/instala-rede-local.ps1).
rota.procuraTarefa(logHora);
// Vigia do alarme: o estado chega sozinho (sem "atualizar"). Lê a central a cada vigiaS com
// algum painel visível; sem painel, a cada vigiaFundoS se há aparelho inscrito que quer o
// aviso de armado/desarmado OU se alguma câmera avisa só com o alarme armado; sem nada disso,
// não há timer. O segundo caso (12/10) é para o aviso sair na hora: sem a vigia, o primeiro
// aviso depois de 60 s parado esperava a leitura da central (~250 ms; segundos se ela demora).
const olhando = new Set<WebSocket>();
const vigia = alarme
  ? new Vigia(
      () => alarme.espiar(),
      () => alarme.estado.lidaEm,
      logHora,
    )
  : undefined;
function avisaComAlarme(): boolean {
  return Object.values(estado.avisos).some((g) => (g.pessoas || g.veiculos || g.animais) && !g.sempre);
}
function ajustaVigia(): void {
  if (!vigia) return;
  const s = olhando.size
    ? config.alarme.vigiaS
    : push.aparelhos && (estado.perfil.alarme || avisaComAlarme())
      ? config.alarme.vigiaFundoS
      : 0;
  if (s * 1000 === vigia.intervalo) return;
  vigia.define(s * 1000);
  logHora(`[alarme] vigia: ${s ? `lê a central a cada ${s} s` : "parada"}`);
}
ajustaVigia();

// Zonas: o detector só recebe as ligadas (zona desligada não custa nem um teste de ponto);
// os painéis recebem todas, com as desligadas marcadas, para desenhar e religar.
function zonasAtivas(): Record<number, ZonasCamera> {
  const out: Record<number, ZonasCamera> = {};
  for (const [ch, z] of Object.entries(estado.zonas)) {
    const fora = estado.zonasDesligadas[Number(ch)] ?? [];
    const zc: ZonasCamera = {};
    for (const t of TIPOS_ZONA) if (z[t] && !fora.includes(t)) zc[t] = z[t];
    if (zc.invasao || zc.campainha) out[Number(ch)] = zc;
  }
  return out;
}
const msgZonas = (): ZonasMsg => ({
  type: "zonas",
  cameras: estado.zonas,
  desligadas: estado.zonasDesligadas,
});
function aplicaZonas(): void {
  estado.zonasDesligadas = validaDesligadas(estado.zonasDesligadas, estado.zonas);
  salvaEstado();
  detector.send({ type: "zonas", canais: zonasAtivas() });
  broadcast(msgZonas());
}

// Alerta de zona: push + painéis abertos tocam sirene/campainha na hora.
const alertaZona = (m: ZonaEventoMsg) => {
  if (!m.teste) zonaAlertouEm(m.channel);
  void avisos.zona(m).then((a) => a && broadcast(a));
};

// Teste de alerta (botão do painel): pede ao detector a foto de agora, recortada na zona.
// Sem stream aberto nessa câmera (DVR fora do ar, câmera fechada) o detector não responde:
// em 4 s o teste sai com a última foto guardada. Só existe timer enquanto há teste pendente.
const testeEm = new Map<string, number>();
const testeEspera = new Map<string, ReturnType<typeof setTimeout>>();
function testaZona(ch: number, zona: TipoZona): void {
  const chave = `${ch}-${zona}`;
  if (Date.now() - (testeEm.get(chave) ?? 0) < 3000) return; // toque duplo não vira dois avisos
  testeEm.set(chave, Date.now());
  detector.send({ type: "zonaTeste", channel: ch, zona, pontos: estado.zonas[ch]?.[zona] ?? null });
  testeEspera.set(
    chave,
    setTimeout(() => {
      testeEspera.delete(chave);
      let jpeg: string | undefined;
      try {
        jpeg = (JSON.parse(fotos.get(ch) ?? "{}") as Partial<SnapshotMsg>).jpeg;
      } catch {
        /* sem foto guardada: o teste sai sem imagem */
      }
      const ts = Date.now();
      alertaZona({ type: "zona", channel: ch, zona, visita: `${ch}-${zona[0]}-${ts}`, ts, jpeg, teste: true });
    }, 4000),
  );
}

const msgAvisos = (): AvisosMsg => ({
  type: "avisos",
  cameras: estado.avisos,
  chave: push.chavePublica,
  aparelhos: push.aparelhos,
  perfil: estado.perfil,
  ...(locais.configurado ? { locais: locais.nomes } : {}),
});
const mandaAvisar = () =>
  detector.send({ type: "avisar", canais: estado.avisos, intervalo: estado.perfil.intervalo });
const msgIgnorar = () => ({ type: "ignorar" as const, cameras: estado.ignorar });

// Dica do detector: apareceu alguém numa câmera que pode avisar. Abre a conexão com o serviço
// de push (e relê a central, se o aviso depender do alarme) enquanto a trilha se confirma:
// quando o aviso chega, o caminho já está pronto. Só roda com aparelho inscrito.
function aquece(ch: number): void {
  if (!push.aparelhos) return;
  push.aquece();
  const g = estado.avisos[ch];
  if (alarme && (g?.pessoas || g?.veiculos || g?.animais) && !g.sempre) void alarme.atualizar(60_000);
}

// ── Licença de uso (licenca.ts; política em docs/licenciamento.md) ──
// Fora do caminho crítico: um timer de 24 h (60 s com renovação pendente) e, no caminho do vídeo
// e dos avisos, só `permite()` (uma lista em memória). Com a licença suspensa e o contrato
// suspendendo o vídeo remoto, o painel DE FORA (celular) não recebe ao vivo — salvo da câmera que
// teve alerta de zona nos últimos 10 min (quem recebe uma invasão precisa ver). Nesta máquina,
// nada muda nunca.
const pedidos = new WeakMap<WebSocket, Set<number>>(); // câmeras que cada painel pediu
const deFora = new WeakSet<WebSocket>();
const alertaEm = new Map<number, number>();
const ALERTA_LIBERA_MS = 10 * 60_000;
const licenca = criaLicenca();

function criaLicenca(): Licenca | undefined {
  const c = config.licenca;
  const chave = c.chave || CHAVE_PUBLICA_LICENCA;
  if (!c.ligada) return undefined;
  if (!chave) {
    logHora("[licença] endereço configurado, mas esta versão não tem chave pública: licenciamento desligado");
    return undefined;
  }
  try {
    const l = new Licenca({
      url: c.url,
      instalacao: c.instalacao,
      maquina: c.maquina,
      chave: chavePublica(chave),
      dir: join(dadosDir, ".zelo-licenca"),
      log: logHora,
      aoMudar: () => reaplicaLicenca(),
      aoAvisar: (titulo, corpo) => {
        if (push.aparelhos) void push.envia({ titulo, corpo, tag: "licenca", url: "/?aba=ajustes" });
      },
      consultaS: c.consultaS,
      pendenteS: c.pendenteS,
      inicioS: c.inicioS,
    });
    l.inicia();
    return l;
  } catch (e) {
    // licença nunca impede o Zelo de subir
    logHora(`[licença] não iniciou (${(e as Error).message}): licenciamento desligado`);
    return undefined;
  }
}

function remotoBloqueado(ws: WebSocket): boolean {
  return Boolean(licenca && deFora.has(ws) && !licenca.permite("video_remoto"));
}
/** Etapa "fotos e histórico no celular": painel de fora sem as fotos das câmeras (salvo a do alerta
 *  de zona dos últimos 10 min). As fotos continuam guardadas e voltam ao renovar. */
function fotoLiberada(ws: WebSocket, ch: number): boolean {
  if (!licenca || !deFora.has(ws) || licenca.permite("fotos_remotas")) return true;
  return Date.now() - (alertaEm.get(ch) ?? -Infinity) < ALERTA_LIBERA_MS;
}
// Etapa "ajustes": o que já está configurado continua valendo; só não muda. Alarme, ligar uma zona
// (só acrescenta proteção), inscrever aparelho, testes e "verificar agora" continuam sempre.
const AJUSTES = new Set<string>([
  "toggle",
  "modo",
  "detectar",
  "agenda",
  "avisosCameras",
  "avisosPerfil",
  "ignorarCaixa",
  "ignorarEvento",
  "zonaSalvar",
  "zonaLigar",
  "fpsVivo",
  "tetoDeteccao",
  "buscarCamera",
  "buscaAuto",
]);
let ajusteRecusadoEm = 0;
function ajusteBloqueado(msg: ClientMsg): boolean {
  if (!licenca || licenca.permite("ajustes") || !AJUSTES.has(msg.type)) return false;
  return !(msg.type === "zonaLigar" && msg.ligada === true);
}
/** Ajuste recusado: devolve o estado de verdade (o painel já tinha mudado a chave na tela). */
function recusaAjuste(ws: WebSocket, tipo: string): void {
  for (const m of [hello(), msgEstado(), msgAvisos(), msgZonas(), msgIgnorar(), msgVideo(), msgLicenca(ws)])
    envia(ws, JSON.stringify(m), false);
  if (agenda) envia(ws, JSON.stringify(agenda.msg()), false);
  if (Date.now() - ajusteRecusadoEm > 60_000) logHora(`[licença] ajuste "${tipo}" recusado: ajustes suspensos pela licença`);
  ajusteRecusadoEm = Date.now();
}
function liberadas(ws: WebSocket, pedido: Set<number>): Set<number> {
  if (!remotoBloqueado(ws)) return pedido;
  const agora = Date.now();
  return new Set([...pedido].filter((ch) => agora - (alertaEm.get(ch) ?? -Infinity) < ALERTA_LIBERA_MS));
}
function msgLicenca(ws: WebSocket): LicencaMsg {
  if (!licenca) return { type: "licenca", estado: "desligada", mensagem: "", suspensos: [], semConexao: false };
  return { ...licenca.msg(), ...(remotoBloqueado(ws) ? { videoRemotoBloqueado: true } : {}) };
}
/** Estado da licença mudou (ou houve alerta de zona): refaz o que cada painel de fora recebe. */
function reaplicaLicenca(): void {
  for (const ws of clients.keys()) {
    envia(ws, JSON.stringify(msgLicenca(ws)), false);
    if (deFora.has(ws)) mandaFotos(ws, false); // fotos liberadas de novo (renovou, ou alerta de zona)
    const pedido = pedidos.get(ws);
    if (!deFora.has(ws) || !pedido) continue;
    const vendo = liberadas(ws, pedido);
    if ([...vendo].join() === [...(clients.get(ws) ?? [])].join()) continue;
    clients.set(ws, vendo);
    const f = fluxos.get(ws);
    const entraram = f?.assiste(vendo, f.h264) ?? [];
    if (f?.h264) for (const ch of entraram) detector.send({ type: "chave", channel: ch });
  }
  atualizaAssistir();
}
function zonaAlertouEm(ch: number): void {
  alertaEm.set(ch, Date.now());
  if (licenca && (!licenca.permite("video_remoto") || !licenca.permite("fotos_remotas"))) {
    reaplicaLicenca();
    setTimeout(reaplicaLicenca, ALERTA_LIBERA_MS + 1000).unref();
  }
}

// Junta o que todos os painéis estão vendo e só avisa o detector quando muda:
// ele abre/fecha os streams de vídeo de acordo.
let assistindoEnviado = "";
function atualizaAssistir(forcar = false): void {
  // Dois pedidos ao detector: câmeras que alguém vê em JPEG e câmeras que alguém vê em
  // H.264 (painel econômico). Só o que tem espectador é produzido.
  const jpeg = new Set<number>();
  const h264 = new Set<number>();
  for (const [ws, vendo] of clients) {
    const eco = fluxos.get(ws)?.h264 === true;
    const so = jpegSo.get(ws);
    for (const ch of vendo) (eco && !so?.has(ch) ? h264 : jpeg).add(ch);
  }
  const lista = [...jpeg].sort((x, y) => x - y);
  const economico = [...h264].sort((x, y) => x - y);
  for (const ch of ultimaChave.keys()) if (!h264.has(ch)) ultimaChave.delete(ch);
  const chave = `${lista.join(",")}|${economico.join(",")}`;
  if (!forcar && chave === assistindoEnviado) return;
  assistindoEnviado = chave;
  detector.send({ type: "assistir", channels: lista, h264: economico });
}

// Último quadro-chave H.264 de cada câmera (10–32 KB). Quem entra no ao vivo econômico o
// recebe na hora e já tem imagem, em vez de esperar até 2 s pelo próximo; o vídeo corrido
// começa no quadro-chave seguinte. Só existe enquanto alguém assiste aquela câmera em H.264.
// ZELO_CHAVE_GUARDADA=0 desliga (quem entra espera o próximo quadro-chave, como antes).
const CHAVE_GUARDADA = process.env.ZELO_CHAVE_GUARDADA !== "0";
const CHAVE_VALE_MS = 2_500;
const ultimaChave = new Map<number, { bin: Buffer; em: number }>();

// Quadro ao vivo: já chega do detector no formato binário do painel; só repassa, a quem
// está vendo esta câmera, no formato que o painel pediu, e só se ele não está atrasado.
// Rede dos painéis, para o teto automático do ao vivo (detector/fps.py): a fração dos quadros
// JPEG que o painel MAIS BEM ligado não recebeu. Se alguém recebe tudo, gerar todos os quadros
// vale a pena (um celular em 4G não baixa os quadros de quem está no computador); só quando
// nenhum painel dá conta é que gerar menos economiza sem tirar nada de ninguém. Calculada na
// passagem dos quadros, a cada REDE_CADA_MS: sem vídeo correndo não há conta nenhuma. Só avisa
// o detector quando muda de verdade.
const REDE_CADA_MS = 5_000;
let redeEm = 0;
const redeAnt = new WeakMap<WebSocket, { enviados: number; descartados: number }>();
let redeDita = 0;
// Caminho de cada painel (caminho.ts): quem perde vídeo normal (metade numa medida de 2,5 s, ou
// 30% em duas) ou responde de longe (≥ 45 ms) recebe "redeLenta" e, em "Automático", passa ao
// econômico; quem volta à rede local (< 12 ms) recebe o contrário. Medido em 13/10 com 7 câmeras
// num 4G de 8 Mbps: 5,3 quadros/s em JPEG contra 14–15 em H.264. ZELO_REDE_LENTA=0 e
// ZELO_LONGE_MS=0 desligam cada sinal.
const REDE_LENTA = Number(process.env.ZELO_REDE_LENTA ?? 0.3); // 0 = a perda nunca avisa
const LONGE = Number(process.env.ZELO_LONGE_MS ?? LONGE_MS); // 0 = a distância nunca avisa
const caminhos = new WeakMap<WebSocket, Caminho>();
const PERDA_CADA_MS = 2_500;
let perdaEm = 0;
const perdaAnt = new WeakMap<WebSocket, { enviados: number; descartados: number }>();
function dizCaminho(ws: WebSocket, dica: Dica | null, detalhe: string): void {
  if (!dica || !h264Disponivel) return;
  const lenta = dica !== "perto";
  envia(ws, JSON.stringify({ type: "redeLenta", lenta, ...(lenta ? { motivo: dica } : {}) } satisfies RedeLentaMsg), false);
  logHora(`[rede] ${quem.get(ws) ?? "painel"}: ${detalhe}: ${lenta ? "sugerido o econômico" : "devolvido o vídeo normal"}`);
}
/** Ida e volta de um painel (ping do WebSocket ou confirmação de quadro); `limpa` = medida
 *  sem vídeo deste painel no caminho (só essas dizem que ele está longe: ver caminho.ts). */
function medeCaminho(ws: WebSocket, ms: number, limpa: boolean): void {
  const c = caminhos.get(ws);
  if (!c) return;
  const antes = c.dita;
  const dica = c.amostra(ms, limpa);
  if (dica === "perto" && antes === undefined) {
    // 1ª medida de um painel na rede local: só o recado (ele pode ter aberto no econômico por
    // lembrar da rede lenta de minutos atrás); nada no registro.
    if (h264Disponivel) envia(ws, JSON.stringify({ type: "redeLenta", lenta: false } satisfies RedeLentaMsg), false);
    return;
  }
  dizCaminho(ws, dica, dica === "perto" ? `rede local (${Math.round(c.idaEVolta)} ms)` : `caminho de fora (${Math.round(c.idaEVolta)} ms de ida e volta)`);
}
/** Perda do vídeo normal por painel, a cada 2,5 s enquanto corre JPEG. */
function medePerda(agora: number): void {
  if (agora - perdaEm < PERDA_CADA_MS) return;
  perdaEm = agora;
  for (const ws of clients.keys()) {
    const f = fluxos.get(ws);
    if (!f || f.h264) continue;
    const ant = perdaAnt.get(ws) ?? { enviados: 0, descartados: 0 };
    const dEnv = f.enviados - ant.enviados;
    const dDesc = f.descartados - ant.descartados;
    perdaAnt.set(ws, { enviados: f.enviados, descartados: f.descartados });
    if (dEnv + dDesc < 20) continue; // painel que mal assistiu neste intervalo não opina
    const perda = dDesc / (dEnv + dDesc);
    dizCaminho(ws, caminhos.get(ws)?.perdeu(perda) ?? null, `perdendo ${Math.round(perda * 100)}% do vídeo normal`);
  }
}
function medeRede(agora: number): void {
  medePerda(agora);
  if (agora - redeEm < REDE_CADA_MS) return;
  redeEm = agora;
  let melhor = Infinity;
  for (const ws of clients.keys()) {
    const f = fluxos.get(ws);
    if (!f || f.h264) continue;
    const ant = redeAnt.get(ws) ?? { enviados: 0, descartados: 0 };
    const dEnv = f.enviados - ant.enviados;
    const dDesc = f.descartados - ant.descartados;
    redeAnt.set(ws, { enviados: f.enviados, descartados: f.descartados });
    if (dEnv + dDesc < 20) continue; // painel que mal assistiu neste intervalo não opina
    melhor = Math.min(melhor, dDesc / (dEnv + dDesc));
  }
  if (melhor === Infinity) return;
  const descarte = Math.round(melhor * 20) / 20;
  if (Math.abs(descarte - redeDita) >= 0.1 || (descarte === 0) !== (redeDita === 0)) {
    redeDita = descarte;
    detector.send({ type: "rede", descarte });
  }
}

detector.on("quadro", (cab: CabecalhoQuadro, bin: Buffer) => {
  const video = cab.type === "video";
  const agora = performance.now();
  if (!video) medeRede(agora);
  if (video && cab.key && CHAVE_GUARDADA) ultimaChave.set(cab.channel, { bin, em: agora });
  for (const [ws, vendo] of clients) {
    if (!vendo.has(cab.channel) || ws.readyState !== ws.OPEN) continue;
    const f = fluxos.get(ws);
    if (!f) continue;
    // painel normal: só JPEG; econômico: só H.264, salvo câmera que não tem H.264 e câmera
    // em que o decodificador deste painel falhou (jpegSo)
    const querVideo = f.h264 && !semH264.has(cab.channel) && !jpegSo.get(ws)?.has(cab.channel);
    // Ponte (14/10, camera.py): enquanto o ao vivo da câmera abre, o detector manda JPEG tirado
    // do stream de detecção; o painel econômico o recebe até o 1º quadro-chave H.264 dele
    // (4G: o canal do DVR mostrava imagem em ~0,8 s; com a ponte, no 1º quadro da detecção).
    const ponte = cab.ponte === true && querVideo && !video && f.aguardaChave(cab.channel);
    if (video !== querVideo && !ponte) continue;
    const filaCheia = ws.bufferedAmount > MAX_BUFFERED;
    const passou = f.passa(cab.channel, video, cab.key === true, bin.length, filaCheia, agora);
    if (video) espia?.quadro(cab.channel, cab.key === true, passou);
    if (passou) ws.send(bin);
    else if (video) pedeChaveNaPerda(cab.channel, agora);
  }
});

// Pacote H.264 descartado (rede apertada): este painel só volta a ver a câmera no próximo
// quadro-chave. Nas câmeras recodificadas no detector (HEVC: Garagem, Recanto, Casa da Roça) ele
// sai na hora a pedido; nas outras o detector ignora o pedido (o quadro-chave é o da câmera).
// No máximo um pedido por câmera a cada CHAVE_PERDA_MS. ZELO_CHAVE_NA_PERDA=0 desliga (14/10).
const CHAVE_NA_PERDA = process.env.ZELO_CHAVE_NA_PERDA !== "0";
const CHAVE_PERDA_MS = 1000;
const chavePedidaEm = new Map<number, number>();
function pedeChaveNaPerda(ch: number, agora: number): void {
  if (!CHAVE_NA_PERDA || agora - (chavePedidaEm.get(ch) ?? -Infinity) < CHAVE_PERDA_MS) return;
  chavePedidaEm.set(ch, agora);
  detector.send({ type: "chave", channel: ch });
}

detector.on("message", (msg: ServerMsg) => {
  detectorFalouEm = Date.now();
  if (msg.type === "phase") {
    fases.set(`${msg.channel}/${msg.stream ?? "video"}`, { fase: msg.phase, desde: Date.now() });
    locais.fase(msg.channel, msg.stream ?? "video", msg.phase);
  }
  if (msg.type === "frame") {
    // Compatibilidade: quadro em JSON (detector antigo) vira binário aqui.
    let bin: Uint8Array | undefined;
    for (const [ws, vendo] of clients) {
      if (!vendo.has(msg.channel)) continue;
      if (!bin) {
        const { jpeg, ...header } = msg;
        bin = encodeFrameBin(header, Buffer.from(jpeg, "base64"));
      }
      envia(ws, bin, true);
    }
    return;
  }
  if (msg.type === "zona") {
    if (msg.teste) {
      // Resposta ao botão de teste; atrasada (o teste já saiu com a foto guardada) = descarta.
      const chave = `${msg.channel}-${msg.zona}`;
      const espera = testeEspera.get(chave);
      if (!espera) return;
      clearTimeout(espera);
      testeEspera.delete(chave);
    }
    alertaZona(msg);
    return;
  }
  if (msg.type === "aquece") {
    aquece(msg.channel);
    return;
  }
  if (msg.type === "visita") {
    void avisos.recebe(msg); // não vai aos painéis: vira notificação (ou nada)
    return;
  }
  if (msg.type === "semH264") {
    // câmera cujo ao vivo não é H.264 (HEVC): os painéis econômicos recebem o JPEG dela
    if (msg.sem) semH264.add(Number(msg.channel));
    else semH264.delete(Number(msg.channel));
    return;
  }
  if (msg.type === "teto") {
    const antes = tetoAgora.pausadas.join(",");
    tetoAgora = { modo: estado.teto ?? "auto", ativas: Number(msg.ativas) || 6, pausadas: Array.isArray(msg.pausadas) ? msg.pausadas : [] };
    broadcast({ type: "teto", ...tetoAgora } satisfies TetoMsg);
    if (tetoAgora.pausadas.join(",") !== antes)
      logHora(`[teto] detecção: ${tetoAgora.ativas} câmeras (${tetoAgora.modo})${tetoAgora.pausadas.length ? `, pausadas ${tetoAgora.pausadas.join(",")}` : ""}`);
    return;
  }
  if (msg.type === "fps") {
    // o detector só diz o teto de agora; a escolha (auto ou fixo) é do estado salvo
    fpsAtual = msg.atual;
    videoAgora = { menor: msg.menor === true, economia: msg.economia === true };
    broadcast(msgVideo());
    logHora(
      `[fps] vídeo normal: ${fpsAtual} quadros/s (${estado.fps ?? "auto"}), resolução ${videoAgora.menor ? "menor" : "inteira"} (${estado.res ?? "auto"})${videoAgora.economia ? ", JPEG mais comprimido" : ""}`,
    );
    return;
  }
  if (msg.type === "recursos") {
    // o detector diz o preset em vigor; a escolha (modo e preset de referência) é do estado salvo
    recursosAgora = { preset: msg.preset, ...(msg.motivo ? { motivo: msg.motivo } : {}) };
    espalhaRecursos();
    logHora(`[recursos] econômico no preset ${msg.preset} (${estado.recursos ?? "hibrido"}: ${msg.motivo ?? "-"})`);
    return;
  }
  if (msg.type === "rede") {
    // O detector sondou: guarda o retrato para o próximo painel que conectar e registra o que
    // mudou de endereço ou de caminho (é o que explica câmera que some dentro da rede local).
    const antes = new Map((redeAgora?.cameras ?? []).map((c) => [c.channel, c]));
    redeAgora = { modo: msg.modo, cameras: msg.cameras, ...(msg.quando ? { quando: msg.quando } : {}) };
    for (const c of msg.cameras) {
      const a = antes.get(c.channel);
      if (a && a.host === c.host && a.caminho === c.caminho && a.desvio === c.desvio) continue;
      const desvio = c.desvio ? " (responde direto; está indo pelo Tailscale à toa)" : "";
      logHora(`[rede] câmera ${c.channel}: ${c.host} por ${c.caminho}${desvio}`);
    }
    // Com a tarefa de rotas instalada (opcional), peça para reavaliar quando houver o que
    // consertar: câmera sem resposta (a rota pode ter ficado velha) ou dando a volta pelo
    // túnel com caminho direto disponível. Sem a tarefa, isto não faz nada. Ver rota.ts.
    const sem = msg.cameras.filter((c) => c.caminho === "sem").map((c) => c.channel);
    const voltas = msg.cameras.filter((c) => c.desvio).map((c) => c.channel);
    if (sem.length || voltas.length) {
      rota.pede(sem.length ? `câmera ${sem.join(",")} sem resposta` : `câmera ${voltas.join(",")} dando a volta`, logHora);
    }
  }
  if (msg.type === "busca") {
    const onde = msg.endereco ? ` em ${msg.endereco}` : "";
    logHora(`[busca] câmera ${msg.channel}: ${msg.estado}${onde}${msg.manual ? " (pelo painel)" : ""}`);
  }
  let data: string;
  if (msg.type === "snapshot") {
    salvaFoto(msg.channel, JSON.stringify(msg));
    data = fotoLeve(msg);
    fotos.set(msg.channel, data);
  } else {
    data = JSON.stringify(msg);
  }
  for (const ws of clients.keys()) {
    if (msg.type === "snapshot" && !fotoLiberada(ws, msg.channel)) continue;
    envia(ws, data, false);
    if (msg.type === "snapshot") fotoMandada.get(ws)?.add(msg.channel);
  }
});

// O detector sobe com o padrão; reaplica o estado salvo e o que está sendo visto.
detector.on("spawn", () => {
  detector.send({ type: "modo", modo: estado.modo });
  detector.send({ type: "fps", modo: estado.fps ?? "auto", res: estado.res ?? "auto" });
  detector.send({ type: "recursos", modo: estado.recursos ?? "hibrido", preset: estado.preset ?? "veryfast" });
  detector.send({ type: "redeModo", modo: estado.rede ?? "automatico" });
  detector.send({ type: "teto", modo: estado.teto ?? "auto" });
  // O detector começa com a busca sozinha ligada: só precisa saber quando o dono desligou.
  if (estado.buscaAuto === false) detector.send({ type: "buscaAuto", ligado: false });
  detector.send({ type: "detectar", channels: estado.detectar });
  mandaAvisar();
  detector.send({ type: "ignorar", canais: estado.ignorar });
  detector.send({ type: "zonas", canais: zonasAtivas() });
  for (const [ch, g] of Object.entries(estado.grupos)) {
    detector.send({ type: "toggle", group: "pessoas", enabled: g.pessoas, channel: Number(ch) });
    detector.send({ type: "toggle", group: "veiculos", enabled: g.veiculos, channel: Number(ch) });
    detector.send({ type: "toggle", group: "animais", enabled: g.animais === true, channel: Number(ch) });
  }
  atualizaAssistir(true);
});

const msgEstado = () => ({ type: "estado" as const, detectar: estado.detectar, grupos: estado.grupos });

// Diagnóstico de rede lenta (desligado por padrão): ZELO_FLUXO_LOG=1 imprime a cada 2 s o
// controle de atraso de cada painel que está recebendo vídeo.
if (process.env.ZELO_FLUXO_LOG === "1") {
  setInterval(() => {
    for (const [ws, vendo] of clients) {
      const f = fluxos.get(ws);
      if (f && vendo.size) logHora(`[fluxo] ${quem.get(ws) ?? "?"} ${vendo.size} câm · ${f.resumo()} · fila do Node ${Math.round(ws.bufferedAmount / 1000)}KB`);
    }
  }, 2000).unref();
}

// Fotos já mandadas a cada painel. `todas`: inclusive as das câmeras que ele vê ao vivo.
const fotoMandada = new WeakMap<WebSocket, Set<number>>();
function mandaFotos(ws: WebSocket, todas: boolean): void {
  const ja = fotoMandada.get(ws);
  if (!ja || ws.readyState !== ws.OPEN) return;
  const vendo = clients.get(ws);
  for (const [ch, foto] of fotos) {
    if (ja.has(ch) || (!todas && vendo?.has(ch)) || !fotoLiberada(ws, ch)) continue;
    ja.add(ch);
    ws.send(foto);
  }
}

// Pulso: painel que sumiu sem fechar a conexão (celular sem bateria, rede que caiu) sai em
// até ~90 s — sem isso continuaria contando como "olhando" (vídeo aberto, vigia no ritmo
// rápido). O navegador responde ao ping sozinho, mesmo com a página oculta.
const PULSO_MS = 30_000;
const semResposta = new WeakMap<WebSocket, number>();
const caminhoEm = new WeakMap<WebSocket, number>();
// Câmeras que um painel econômico pediu em JPEG (o decodificador H.264 dele falhou só nelas).
const jpegSo = new WeakMap<WebSocket, Set<number>>();
const jaDisse = new WeakSet<WebSocket>(); // já foi ao registro em que modo este painel assiste
// Que aparelho é cada conexão (pelo navegador), só para o registro dizer quem saiu.
const quem = new WeakMap<WebSocket, string>();
const diagSomConta = new WeakMap<WebSocket, { desde: number; n: number }>(); // linhas [som] por minuto
const aparelho = (ua = ""): string =>
  /iPhone|iPad/.test(ua)
    ? "iPhone"
    : /Android/.test(ua)
      ? "Android"
      : /Edg\//.test(ua)
        ? "Edge"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "outro cliente";
setInterval(() => {
  for (const ws of clients.keys()) {
    const faltas = semResposta.get(ws) ?? 0;
    if (faltas >= 2) {
      logHora(`[painel] ${quem.get(ws) ?? "cliente"} sem resposta ao pulso: conexão encerrada`);
      ws.terminate();
      continue;
    }
    semResposta.set(ws, faltas + 1);
    pinga(ws);
  }
}, PULSO_MS).unref();
// O ping leva a hora da saída (e se havia vídeo deste painel no caminho): o pong devolve os
// mesmos bytes e dá a ida e volta do caminho inteiro (tailscale serve + rede do aparelho) sem
// depender do JavaScript do painel.
function pinga(ws: WebSocket): void {
  if (ws.readyState !== ws.OPEN) return;
  const limpo = (fluxos.get(ws)?.emVoo ?? 0) === 0;
  ws.ping(`${performance.now()}|${limpo ? 1 : 0}`);
}

// Alvo do econômico, por painel: decide pelo ritmo que o caminho está aguentando (ver alvo.ts).
// Só olha painel no econômico — no normal (JPEG) o alvo nem é usado. Custo: uma conta a cada 5 s
// por painel aberto.
const ALVO_PULSO_MS = 5_000;
setInterval(() => {
  for (const [ws, vendo] of clients) {
    const f = fluxos.get(ws);
    const decisor = alvosPainel.get(ws);
    if (!f || !decisor || ws.readyState !== ws.OPEN) continue;
    if (!f.h264 || vendo.size === 0) continue;
    const agora = performance.now();
    const d = decisor.decide(estado.recursos ?? "hibrido", alvoEscolhido(), f.taxa(agora) / vendo.size, agora);
    const antes = alvoAgora.get(ws);
    if (antes?.alvo === d.alvo && antes.motivo === d.motivo) continue;
    alvoAgora.set(ws, d);
    f.alvoH264 = d.alvo;
    ws.send(JSON.stringify(msgRecursos(ws)));
    if (antes?.alvo !== d.alvo) {
      logHora(`[recursos] ${quem.get(ws) ?? "painel"}: econômico tolera ${d.alvo} ms de vídeo parado (${d.motivo})`);
    }
  }
}, ALVO_PULSO_MS).unref();

// Painel aberto nesta máquina (o do PC: Host localhost e sem X-Forwarded-For; o celular chega pelo
// `tailscale serve`, com o nome .ts.net e X-Forwarded-For — conferido em 15/10). Ele nunca está
// "longe" nem perde vídeo pela rede: em 15/10 a 1ª medida do PC, com a máquina ocupada abrindo o
// Edge, deu 287 ms e o painel foi mandado ao econômico, voltou ao normal 2 s depois e foi de novo
// ao econômico — cada troca reabre o vídeo de todas as câmeras ("Parado" na 1ª abertura).
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const ehLocal = (req: { headers: Record<string, string | string[] | undefined> }): boolean =>
  LOCAL_HOST.test(String(req.headers.host ?? "")) && !req.headers["x-forwarded-for"];

wss.on("connection", (ws, req) => {
  clients.set(ws, new Set());
  fluxos.set(ws, new Fluxo());
  alvosPainel.set(ws, new AlvoPainel(performance.now()));
  const local = ehLocal(req);
  if (!local) deFora.add(ws);
  quem.set(ws, `${aparelho(req.headers["user-agent"])}${local ? " (nesta máquina)" : ""}`);
  // sem Caminho: nenhum recado de rede lenta para o painel local (ver ehLocal)
  if (!local) caminhos.set(ws, new Caminho(LONGE, PERTO_MS, REDE_LENTA));
  ws.on("pong", (dados) => {
    semResposta.set(ws, 0);
    const [saiu, limpo] = dados.toString().split("|");
    const t = Number(saiu);
    if (t > 0) medeCaminho(ws, performance.now() - t, limpo === "1" && (fluxos.get(ws)?.emVoo ?? 0) === 0);
  });
  // Três pings logo ao conectar, antes de qualquer vídeo (num caminho de fora o pedido de vídeo
  // nem chegou ainda): a distância é conhecida antes de o vídeo começar e o celular fora de
  // casa já abre no econômico. Mais alguns no 1º minuto: o Tailscale começa pelo relay e passa
  // ao caminho direto em 1–2 s, e na rede local isso desfaz a 1ª impressão.
  for (const ms of [0, 15, 30, 1_500, 3_000, 6_000, 12_000]) setTimeout(() => pinga(ws), ms).unref();
  ws.send(JSON.stringify(hello()));
  // Painel local: desfaz uma "rede lenta" que ele lembre de outra abertura (localStorage).
  if (local && h264Disponivel) ws.send(JSON.stringify({ type: "redeLenta", lenta: false } satisfies RedeLentaMsg));
  // Em que fase está cada conexão de câmera agora: sem isso o painel novo não sabia de nada até
  // o 1º quadro e mostrava "Parado" em câmera que estava transmitindo.
  for (const [k, v] of fases) {
    const [ch, stream] = k.split("/");
    ws.send(JSON.stringify({ type: "phase", channel: Number(ch), phase: v.fase, stream } as ServerMsg));
  }
  // As fotos (~21 KB por câmera) esperam o primeiro "assistir", que o painel manda ao
  // conectar: quem abre direto no ao vivo (toque na notificação, reconexão no meio do vídeo)
  // não precisa das fotos das câmeras que vai ver, e em rede móvel elas chegavam na frente
  // do vídeo. Painel que não mandar nada em 1 s recebe todas, como antes.
  fotoMandada.set(ws, new Set());
  setTimeout(() => mandaFotos(ws, true), 1000).unref();
  if (alarme) ws.send(JSON.stringify({ type: "alarme", ...alarme.estado }));
  if (agenda) ws.send(JSON.stringify(agenda.msg()));
  ws.send(JSON.stringify(msgAvisos()));
  ws.send(JSON.stringify(msgZonas()));
  ws.send(JSON.stringify(msgIgnorar()));
  if (licenca) ws.send(JSON.stringify(msgLicenca(ws)));

  ws.on("message", (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString()) as ClientMsg;
    } catch {
      return; // ignora lixo
    }
    if (ajusteBloqueado(msg)) {
      recusaAjuste(ws, msg.type);
      return;
    }
    switch (msg.type) {
      case "toggle": {
        if (msg.group !== "pessoas" && msg.group !== "veiculos" && msg.group !== "animais") break;
        // cachorro: só por câmera, e só nas que têm a opção
        if (msg.group === "animais" && !(msg.channel && config.animais.includes(msg.channel))) break;
        const alvo = msg.channel ? [msg.channel] : Object.keys(estado.grupos).map(Number);
        for (const ch of alvo) {
          const g = estado.grupos[ch];
          if (g) g[msg.group] = Boolean(msg.enabled);
        }
        salvaEstado();
        detector.send(msg); // repassa ao Python
        broadcast(msgEstado()); // PC e celular mostram a mesma chave
        break;
      }
      case "modo":
        if (modoValido(msg.modo)) {
          estado.modo = msg.modo;
          salvaEstado();
          detector.send({ type: "modo", modo: estado.modo });
          broadcast({ type: "modo", modo: estado.modo }); // todos os painéis mostram a troca
          console.log(`[painel] modo -> ${estado.modo}`);
        }
        break;
      case "detectar": {
        const sem = estado.detectar.filter((c) => c !== msg.channel);
        // Ligar além do teto desliga a detecção ligada há mais tempo: continua no
        // máximo MAX_DETECCOES (orçamento da GPU) sem o cliente ter de desligar outra antes.
        const nova = validaDetectar(msg.enabled ? [...sem, msg.channel].slice(-config.maxDeteccoes) : sem);
        if (nova.join() === estado.detectar.join()) {
          ws.send(JSON.stringify(msgEstado()));
          break;
        }
        estado.detectar = nova;
        salvaEstado();
        detector.send({ type: "detectar", channels: estado.detectar });
        broadcast(msgEstado());
        // logHora, não console.log: sem a hora não dá para saber QUANDO a lista mudou (17/10,
        // o canal 4 passou a detectar e só o conteúdo do arquivo denunciava, sem o horário).
        logHora(`[painel] detecção -> câmeras ${estado.detectar.join(",") || "nenhuma"}`);
        break;
      }
      case "alarme":
        if (!alarme) break;
        if (msg.pedido === "armar" || msg.pedido === "desarmar") void alarme.executar(msg.pedido);
        else if (msg.pedido === "sai") {
          olhando.delete(ws);
          ajustaVigia();
        } else {
          if (msg.pedido === "ver") olhando.add(ws);
          void alarme.atualizar(msg.pedido === "atualizar" ? 3_000 : undefined).then(ajustaVigia);
        }
        break;
      case "agenda":
        if (!agenda) break;
        estado.agenda = validaItens(msg.itens);
        salvaEstado();
        agenda.definir(estado.agenda); // reagenda e avisa todos os painéis
        break;
      case "avisosCameras":
        estado.avisos = validaAvisos(msg.cameras);
        salvaEstado();
        mandaAvisar();
        broadcast(msgAvisos());
        ajustaVigia(); // câmera que avisa com o alarme armado mantém o estado dele fresco
        break;
      case "avisosPerfil":
        estado.perfil = validaPerfil(msg.perfil);
        salvaEstado();
        mandaAvisar();
        broadcast(msgAvisos());
        ajustaVigia();
        logHora(
          `[painel] avisos: 1 a cada ${estado.perfil.intervalo} s, saída ${estado.perfil.saida}, alarme ${estado.perfil.alarme ? "avisa" : "não avisa"}, locais ${estado.perfil.locais !== false ? "avisam" : "não avisam"}`,
        );
        break;
      case "ignorarCaixa": {
        const ch = msg.channel;
        if (!Number.isInteger(ch) || ch < 1 || ch > config.channels) break;
        const lista = [...(estado.ignorar[ch] ?? [])];
        const nova = msg.caixa === undefined ? null : validaCaixa(msg.caixa);
        if (nova && lista.length < MAX_IGNORADAS) lista.push(nova);
        else if (Number.isInteger(msg.indice)) lista.splice(msg.indice as number, 1);
        else break;
        if (lista.length) estado.ignorar[ch] = lista;
        else delete estado.ignorar[ch];
        salvaEstado();
        detector.send({ type: "ignorar", canais: estado.ignorar });
        broadcast(msgIgnorar());
        logHora(`[painel] câmera ${ch}: ${lista.length} caixa(s) ignorada(s) pela tela`);
        break;
      }
      case "ignorarEvento": {
        // "Não é pessoa" / "Não é veículo" no cartão de um aviso: ignora a caixa daquele aviso
        // naquele lugar, só para aquele tipo.
        const achado = typeof msg.evento === "string" ? avisos.caixasDe(msg.evento) : null;
        const lista = achado ? [...(estado.ignorar[achado.channel] ?? [])] : [];
        let entrou = 0;
        if (achado && achado.channel <= config.channels) {
          const g = { pessoas: 1, veiculos: 2, animais: 3 }[achado.grupo];
          for (const c of achado.caixas) {
            const nova = validaCaixa([...c.slice(0, 4), g]);
            const repetida = nova && lista.some((l) => l.length === 5 && l.every((v, i) => Math.abs(v - (nova[i] as number)) < 0.01));
            if (nova && !repetida && lista.length < MAX_IGNORADAS) {
              lista.push(nova);
              entrou++;
            }
          }
        }
        if (achado && entrou) {
          estado.ignorar[achado.channel] = lista;
          salvaEstado();
          detector.send({ type: "ignorar", canais: estado.ignorar });
          broadcast(msgIgnorar());
          logHora(`[painel] câmera ${achado.channel}: aviso ${msg.evento} marcado como "não é ${{ pessoas: "pessoa", veiculos: "veículo", animais: "cachorro" }[achado.grupo]}" (${entrou} caixa(s))`);
        }
        envia(ws, JSON.stringify({ type: "ignorado", evento: String(msg.evento), ok: Boolean(achado) } satisfies IgnoradoMsg), false);
        break;
      }
      case "zonaSalvar": {
        const ch = msg.channel;
        if (!Number.isInteger(ch) || ch < 1 || ch > config.channels) break;
        if (msg.zona !== "invasao" && msg.zona !== "campainha") break;
        const atual: ZonasCamera = { ...(estado.zonas[ch] ?? {}) };
        const pts = msg.pontos === null ? null : validaPontos(msg.pontos);
        if (pts) atual[msg.zona] = pts;
        else delete atual[msg.zona];
        if (atual.invasao || atual.campainha) estado.zonas[ch] = atual;
        else delete estado.zonas[ch];
        aplicaZonas();
        break;
      }
      case "zonaLigar": {
        const ch = msg.channel;
        if (!TIPOS_ZONA.includes(msg.zona) || !estado.zonas[ch]?.[msg.zona]) break;
        const fora = (estado.zonasDesligadas[ch] ?? []).filter((t) => t !== msg.zona);
        estado.zonasDesligadas[ch] = msg.ligada ? fora : [...fora, msg.zona];
        aplicaZonas();
        logHora(`[painel] zona ${msg.zona} da câmera ${ch} -> ${msg.ligada ? "ligada" : "desligada"}`);
        break;
      }
      case "fpsVivo":
        if (fpsValido(msg.modo) || resValida(msg.res)) {
          if (fpsValido(msg.modo)) estado.fps = msg.modo;
          if (resValida(msg.res)) estado.res = msg.res;
          salvaEstado();
          detector.send({ type: "fps", modo: estado.fps ?? "auto", res: estado.res ?? "auto" });
  detector.send({ type: "recursos", modo: estado.recursos ?? "hibrido", preset: estado.preset ?? "veryfast" });
          logHora(`[painel] vídeo normal -> ${estado.fps ?? "auto"} quadros/s, resolução ${estado.res ?? "auto"}`);
        }
        break;
      case "redeModo":
        // Vale para ESTA máquina (a que lê as câmeras), não para o aparelho que está vendo: o
        // celular pode estar em outra rede e continua chegando pelo gateway. Por isso o modo
        // fica no estado da máquina, e não por painel como o alvo do econômico.
        if (modoRedeValido(msg.modo) && msg.modo !== estado.rede) {
          estado.rede = msg.modo;
          salvaEstado();
          logHora(`[painel] rede -> ${estado.rede} (${quem.get(ws) ?? "painel"})`);
        }
        if (modoRedeValido(msg.modo) || msg.sondar) {
          detector.send({ type: "redeModo", modo: estado.rede ?? "automatico", ...(msg.sondar ? { sondar: true } : {}) });
        }
        break;
      case "recursosModo":
        if (alvoValido(msg.alvo)) {
          estado.alvo = msg.alvo;
          salvaEstado();
          // A escolha do dono vale JÁ em todo painel aberto; o decisor volta a mandar no próximo pulso.
          for (const [outro] of clients) {
            const f = fluxos.get(outro);
            if (f) f.alvoH264 = msg.alvo;
            alvoAgora.set(outro, { alvo: msg.alvo, motivo: "escolha do dono" });
          }
          espalhaRecursos();
          logHora(`[painel] econômico tolera ${msg.alvo} ms de vídeo parado (escolha do dono)`);
        }
        if (modoRecursosValido(msg.modo) || presetValido(msg.preset)) {
          if (modoRecursosValido(msg.modo)) estado.recursos = msg.modo;
          if (presetValido(msg.preset)) estado.preset = msg.preset;
          salvaEstado();
          detector.send({ type: "recursos", modo: estado.recursos ?? "hibrido", preset: estado.preset ?? "veryfast" });
          logHora(`[painel] recursos -> ${estado.recursos ?? "hibrido"}, preset ${estado.preset ?? "veryfast"}`);
        }
        break;
      case "tetoDeteccao":
        if (tetoValido(msg.modo)) {
          estado.teto = msg.modo;
          salvaEstado();
          detector.send({ type: "teto", modo: msg.modo });
          logHora(`[painel] detecção ao mesmo tempo -> ${msg.modo}`);
        }
        break;
      case "buscarCamera":
        // Canal 0 = varrer todas de uma vez (botão "Procurar todas" e o terminal).
        if (msg.channel === 0 && config.busca.length) detector.send({ type: "buscar", channel: 0 });
        else if (config.busca.includes(msg.channel)) detector.send({ type: "buscar", channel: msg.channel });
        break;
      case "buscaAuto": {
        const ligado = msg.ligado !== false;
        if (ligado !== (estado.buscaAuto !== false)) {
          estado.buscaAuto = ligado;
          salvaEstado();
          detector.send({ type: "buscaAuto", ligado });
          broadcast({ type: "buscaAuto", ligado });
          logHora(`[painel] procurar câmera sozinho -> ${ligado ? "ligado" : "desligado"}`);
        }
        break;
      }
      case "zonaTestar":
        if (!Number.isInteger(msg.channel) || msg.channel < 1 || msg.channel > config.channels) break;
        if (TIPOS_ZONA.includes(msg.zona)) testaZona(msg.channel, msg.zona);
        break;
      case "avisoAparelho": {
        const i = msg.inscricao;
        if (typeof i?.endpoint !== "string") break;
        if (msg.acao === "inscrever" && i.keys) push.inscreve({ endpoint: i.endpoint, keys: i.keys });
        else if (msg.acao === "remover") push.remove(i.endpoint);
        else if (msg.acao === "testar" && push.tem(i.endpoint)) void avisos.teste(i.endpoint);
        broadcast(msgAvisos());
        ajustaVigia();
        break;
      }
      case "assistir": {
        const pedido = new Set(msg.channels.filter((c) => Number.isInteger(c) && c >= 1 && c <= config.channels));
        pedidos.set(ws, pedido);
        const vendo = liberadas(ws, pedido);
        clients.set(ws, vendo);
        mandaFotos(ws, false); // as das câmeras que ele não está vendo (e as que deixou de ver)
        const f = fluxos.get(ws);
        const eraH264 = f?.h264;
        const so = new Set(Array.isArray(msg.jpeg) ? msg.jpeg.filter((c) => Number.isInteger(c) && vendo.has(c)) : []);
        const antesSo = jpegSo.get(ws)?.size ?? 0;
        jpegSo.set(ws, so);
        if (so.size > antesSo) logHora(`[painel] ${quem.get(ws) ?? "cliente"}: sem decodificar o H.264 da câmera ${[...so].join(", ")}: JPEG só nela`);
        const entraram = f?.assiste(vendo, h264Disponivel && msg.h264 === true, msg.confirma === true) ?? [];
        if (f && vendo.size && (f.h264 !== eraH264 || !jaDisse.has(ws))) {
          // No registro: em que modo cada aparelho assiste e por quê (13/10: o celular ficou
          // no normal em 4G e não havia como saber se era escolha dele ou falta de H.264).
          jaDisse.add(ws);
          const cli = msg.cli ? `, ajuste "${String(msg.cli.modo).slice(0, 12)}"${msg.cli.dec ? "" : ", não decodifica H.264"}` : "";
          logHora(`[painel] ${quem.get(ws) ?? "cliente"} assiste em ${f.h264 ? "econômico (H.264)" : "normal (JPEG)"}${cli}`);
        }
        if (f?.h264) {
          const agora = performance.now();
          // Câmera recodificada no detector (HEVC): quadro-chave já para quem entrou.
          for (const ch of entraram) detector.send({ type: "chave", channel: ch });
          for (const ch of entraram) {
            const k = ultimaChave.get(ch);
            if (k && agora - k.em <= CHAVE_VALE_MS && f.avulso(k.bin.length, ws.bufferedAmount > MAX_BUFFERED, agora)) {
              ws.send(k.bin);
            }
          }
        }
        atualizaAssistir();
        break;
      }
      case "diag": {
        // Painel com câmera ao vivo sem pintar (panel/src/lib/diag.ts): só registro, para achar a
        // causa do "parado na 1ª abertura" na máquina real.
        const ch = Number(msg.channel);
        if (!Number.isInteger(ch) || ch < 1 || ch > config.channels) break;
        const fase = fases.get(`${ch}/video`)?.fase ?? "?";
        const det = fases.get(`${ch}/deteccao`)?.fase ?? "-";
        const chegou = msg.chegouHaMs === null ? "nenhum quadro chegou" : `último quadro chegou há ${(Number(msg.chegouHaMs) / 1000).toFixed(1)} s`;
        logHora(
          `[diag] ${quem.get(ws) ?? "painel"}: câmera ${ch} ${msg.pintouAlguma ? "parou de pintar" : "não pintou nada"} há ${(Number(msg.semPintarMs) / 1000).toFixed(1)} s; ${chegou}; fase ao vivo ${fase}, detecção ${det}, ${fluxos.get(ws)?.h264 ? "econômico" : "normal"}`,
        );
        break;
      }
      case "diagSom": {
        // Som do alerta no aparelho (panel/src/lib/som.ts): só registro, no máximo 30 linhas por
        // minuto por painel (o painel só escreve em toque, alerta e mudança do áudio).
        const agora = Date.now();
        const c = diagSomConta.get(ws);
        const conta = c && agora - c.desde < 60_000 ? c : { desde: agora, n: 0 };
        diagSomConta.set(ws, conta);
        if (++conta.n > 30) break;
        logHora(`[som] ${quem.get(ws) ?? "painel"}: ${String(msg.texto).slice(0, 240)}`);
        break;
      }
      case "licencaVerificar":
        // "Já paguei": consulta agora (limitada a 1 a cada 10 s) e responde a quem pediu
        if (licenca) void licenca.verificar().then(() => envia(ws, JSON.stringify(msgLicenca(ws)), false));
        break;
      case "recebi": {
        const agora = performance.now();
        const f = fluxos.get(ws);
        f?.recebeu(msg.n, agora);
        // Com vídeo correndo, a ida e volta das confirmações também diz onde o painel está
        // (uma amostra por segundo): é por ela que o celular que chegou em casa volta ao normal.
        const ms = f?.idaEVoltaAgora;
        if (ms != null && agora - (caminhoEm.get(ws) ?? 0) >= 1_000) {
          caminhoEm.set(ws, agora);
          medeCaminho(ws, ms, false);
        }
        break;
      }
    }
  });
  ws.on("close", () => {
    clients.delete(ws);
    olhando.delete(ws);
    ajustaVigia();
    atualizaAssistir(); // painel fechado não segura vídeo aberto
  });
});

detector.start();
http.listen(config.port, config.host, () => {
  console.log(`Zelo gateway em http://${config.host}:${config.port}`);
  console.log(`  canais=${config.channels} modelo=${hello().model} device=${config.device}`);
  // O alvo do econômico é escolha do dono (ZELO_ALVO_H264_MS) e muda o ao vivo no celular:
  // sem sair no registro, não havia como conferir depois de um reinício qual estava valendo.
  console.log(`  ao vivo econômico: até ${ALVO_H264_MS} ms de vídeo parado no caminho`);
  if (!config.dvr.host) console.warn("  ⚠ DVR_HOST vazio no .env — detector não terá o que conectar");
});

// POR QUE O ZELO SAIU (30/10). Até aqui o registro não dizia nada quando a produção caía: o
// cmd.exe da tarefa morria junto com a janela do console e o laço do servico.cmd nem chegava a
// escrever "gateway saiu com codigo" (83 partidas, nenhuma linha dessas). No Windows o Node
// recebe SIGHUP QUANDO A JANELA DO CONSOLE É FECHADA (documentado; o Windows mata o processo
// ~10 s depois), e SIGBREAK no Ctrl+Break — então esta linha é a prova de quem derrubou o Zelo.
// Custo: zero enquanto roda, uma linha na saída.
const motivoSaida = {
  SIGINT: "Ctrl+C no console",
  SIGTERM: "pedido de encerramento",
  SIGHUP: "a janela do console foi fechada ou a sessão do Windows terminou",
  SIGBREAK: "Ctrl+Break no console",
} as const;
for (const [sig, motivo] of Object.entries(motivoSaida)) {
  process.on(sig, () => {
    logHora(`[saida] ${sig}: ${motivo}`);
    detector.stop();
    licenca?.parar();
    http.close();
    process.exit(0);
  });
}
