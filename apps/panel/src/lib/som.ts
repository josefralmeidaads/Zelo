/**
 * Sirene (invasão) e campainha, sintetizadas com WebAudio: nenhum arquivo para baixar, e
 * nada roda até tocar.
 *
 * Celular (medido em 11/10: o som só saía no PC):
 * - iPhone: o áudio da web entra na categoria "ambiente" e a chave de silencioso o cala.
 *   `navigator.audioSession.type = "playback"` (Safari 16.4+) põe na categoria de mídia, que
 *   toca mesmo no silencioso.
 * - iPhone e Android: o navegador só libera áudio dentro de um toque, e o iOS volta a
 *   suspender o contexto quando o app sai da frente. Por isso TODO toque religa o contexto
 *   (não só o primeiro) e o primeiro toca um quadro de silêncio, que é o que destrava o iOS.
 * Sem toque nenhum ainda, `toca` devolve false e o painel mostra "tocar som".
 * - (12/10) O som às vezes não saía com o painel aberto. Duas causas no código: `toca`
 *   desistia em 0,4 s com o áudio ainda ligando (o 1º toque da sessão, ou a volta do app
 *   para a frente, leva mais que isso no iPhone), e nada retomava o som quando o contexto
 *   caía no meio — no iPhone o som da própria notificação interrompe o do painel. Agora o
 *   som fica pendente e sai quando o áudio liga; interrompido, toca de novo ao voltar.
 *
 * - (15/10) Trocar a chave de silencioso, ou o som de uma notificação, pode deixar o contexto
 *   preso em "interrupted" (estado do WebKit que `resume()` sozinho não desfaz: bugs 217606,
 *   276016 e 283419). Agora todo toque e a volta do app para a frente fazem `suspend()` +
 *   `resume()` nesse caso; se o contexto ainda não ligou num toque seguinte, ele é recriado ali
 *   (dentro do toque o iPhone deixa). A categoria "playback" é reafirmada a cada toque.
 * - (15/10) O botão "testar" toca o som na hora, dentro do próprio toque (`tocaTeste`): antes
 *   esperava o alerta voltar do servidor, fora do toque, e com o áudio preso não tocava nada.
 *
 * - (16/10) "Running" e mudo: depois que outro áudio toca (o som de uma notificação, inclusive a do
 *   próprio Zelo), o iPhone pode deixar o contexto em "running" sem sair som nenhum até recarregar
 *   a página (WebKit 283419; recriar o contexto ao voltar o foco é o conserto citado em 276016; em
 *   276687 o currentTime para de andar). O painel caía nisso e só voltava fechando e abrindo.
 *   Agora o contexto vira "suspeito" quando a página sai da frente, quando ele muda de estado, quando
 *   o push saiu com som com o painel aberto, ou quando o relógio dele andou bem menos que o real.
 *   Suspeito: o próximo toque em qualquer lugar o recria; "testar" e "tocar som" recriam SEMPRE (é
 *   um toque de propósito; recriar custa poucos ms); alerta sem toque tenta suspend() + resume(); e
 *   o painel responde ao service worker que NÃO garante o som — o push sai com o som do aparelho.
 *
 * - (16/10, tarde) No iPhone ainda falhava "a 1ª vez": tocar no push RECARREGAVA o painel (sw.js fazia
 *   navigate) e o áudio destravado se perdia; e um mesmo toque recriava o contexto duas vezes
 *   (pointerdown e depois o click do "testar"), fechando o que acabara de destravar. Agora o push só
 *   traz a janela para a frente (sw.js "abrir"), um toque recria no máximo uma vez, o "testar" esvazia
 *   a fila (o som velho não sai junto: "tocou 2 vezes") e cada passo vai ao registro do gateway como
 *   `[som]` para achar no aparelho o que ainda falhar.
 *
 * Com o app fechado, quem soa é a notificação do sistema (som padrão do aparelho):
 * a web não permite som personalizado em push. Com o painel visível, o service worker mostra o
 * alerta de zona sem som (`silent`), para não cortar a sirene daqui.
 */

let ctx: AudioContext | null = null;
let destravado = false;
// Desde quando o contexto está fora de "running" mesmo depois de pedirmos para religar: num toque
// depois de ESPERA_RECRIA_MS assim, ele é trocado por um novo.
let parado: number | null = null;
const ESPERA_RECRIA_MS = 600;
// O contexto pode estar "running" e mudo (WebKit 283419): ver o cabeçalho. Só um contexto novo, criado
// dentro de um toque, tira essa dúvida.
let suspeito = false;
// Última amostra do relógio do áudio com o contexto ligado: running com o relógio parado = mudo.
let amostra: { ct: number; t: number } | null = null;
// Último contexto criado num toque: o mesmo toque (pointerdown e o click logo depois) não recria de novo.
let recriadoEm = 0;
const MESMO_TOQUE_MS = 1000;

// Registro no gateway (`[som]` no logs/servico.log): só em toque, alerta e mudança do áudio.
let diz: ((texto: string) => void) | null = null;
export function defineDiagSom(f: (texto: string) => void): void {
  diz = f;
}
function conta(texto: string): void {
  try {
    diz?.(texto);
  } catch {
    /* sem conexão: segue sem registro */
  }
}
function estado(): string {
  const c = ctx;
  if (!c) return "sem contexto";
  return `${c.state}${suspeito ? ", suspeito" : ""}${destravado ? "" : ", travado"}`;
}
/** Depois de disparar: o relógio do áudio andou? (parado = o som não saiu) */
function confere(c: AudioContext, oque: string): void {
  const ct0 = c.currentTime;
  setTimeout(() => {
    const andou = Math.round((c.currentTime - ct0) * 1000);
    if (andou < 200 && c === ctx) suspeito = true; // não saiu som: o próximo toque recria
    conta(`${oque}: ${andou >= 200 ? "tocou" : "RELÓGIO PARADO (mudo?)"} (relógio andou ${andou} ms em 400; ${c.state}${c === ctx ? "" : ", contexto já trocado"})`);
  }, 400);
}

/** Categoria de mídia (iPhone: toca mesmo no silencioso). Reafirmada a cada toque. Só no Safari. */
function categoriaMidia(): void {
  const sessao = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  try {
    if (sessao && sessao.type !== "playback") sessao.type = "playback";
  } catch {
    /* navegador sem a API: segue como está */
  }
}

function contexto(): AudioContext | null {
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    categoriaMidia(); // antes de criar o contexto
    ctx = new C();
    ctx.addEventListener("statechange", aoMudar);
    destravado = false;
    parado = null;
    suspeito = false;
    amostra = null;
  }
  return ctx;
}

/** Running com o relógio parado (WebKit 276687): andou menos da metade do tempo real desde a última
 *  amostra. Também guarda a amostra de agora. */
function relogioParado(c: AudioContext): boolean {
  if ((c.state as string) !== "running") return false;
  const agora = performance.now();
  const a = amostra;
  amostra = { ct: c.currentTime, t: agora };
  if (!a) return false;
  const passou = (agora - a.t) / 1000;
  return passou > 0.5 && c.currentTime - a.ct < passou / 2;
}

function precisaRecriar(c: AudioContext): boolean {
  if (relogioParado(c)) suspeito = true;
  return suspeito;
}

/** A página saiu da frente: no iPhone o áudio pode voltar mudo. */
export function saiuDaFrente(): void {
  suspeito = true;
}

/** Religa o contexto. "interrupted" (só no WebKit) não volta com resume(): suspend() antes. */
function religa(c: AudioContext): void {
  if ((c.state as string) === "running") return;
  parado ??= Date.now();
  const r = () => c.resume().catch(() => {});
  if ((c.state as string) === "interrupted") void c.suspend().then(r, r);
  else void r();
}

type Tipo = "invasao" | "campainha";
const DURA_MS: Record<Tipo, number> = { invasao: 3050, campainha: 2700 };
// Som esperando o áudio ligar (ou voltar de uma interrupção), até `ate`.
let pendente: { tipo: Tipo; ate: number; vez: number; promessa?: Promise<boolean>; resolve?: (ok: boolean) => void } | null =
  null;
// Som que está saindo agora: se o contexto cair antes de `fim`, toca de novo ao voltar.
let tocando: { tipo: Tipo; fim: number; vez: number } | null = null;

function dispara(c: AudioContext, tipo: Tipo, vez: number): void {
  if (tipo === "invasao") sirene(c);
  else campainha(c);
  tocando = { tipo, fim: Date.now() + DURA_MS[tipo], vez };
  confere(c, `${tipo}${vez ? ` (de novo, ${vez}ª vez)` : ""}`);
}

/** O contexto de áudio mudou de estado (ligou, foi suspenso ou interrompido). Só evento: nada roda parado. */
function aoMudar(): void {
  const c = ctx;
  if (!c) return;
  const agora = Date.now();
  if ((c.state as string) === "running") {
    parado = null;
    amostra = { ct: c.currentTime, t: performance.now() };
    const p = pendente;
    pendente = null;
    if (p && agora < p.ate) {
      dispara(c, p.tipo, p.vez);
      p.resolve?.(true);
    } else p?.resolve?.(false);
    return;
  }
  suspeito = true; // saiu de "running": pode voltar mudo
  conta(`áudio → ${c.state}${document.hidden ? " (página oculta)" : ""}`);
  amostra = null;
  // Caiu no meio do som: fica pendente para tocar de novo (no máximo 2 retomadas por alerta).
  if (tocando && agora < tocando.fim && tocando.vez < 2 && !pendente) {
    pendente = { tipo: tocando.tipo, ate: agora + 8000, vez: tocando.vez + 1 };
  }
  tocando = null;
  if (pendente || !document.hidden) religa(c);
}

/** O app voltou para a frente: tenta religar o áudio sem esperar o próximo toque. */
export function religaSom(): void {
  if (ctx) religa(ctx);
}

/**
 * Chamar dentro de um toque/clique: religa o áudio para os alertas seguintes. Barato (uma
 * comparação quando já está ligado), então fica em todos os toques da página. `recria`: troca o
 * contexto mesmo ligado (botões "testar" e "tocar som": o usuário quer ouvir agora).
 */
export function destravaSom(recria = false): void {
  categoriaMidia();
  let c = contexto();
  if (!c) return;
  const preso = (c.state as string) !== "running" && parado !== null && Date.now() - parado > ESPERA_RECRIA_MS;
  const agora = Date.now();
  if (ctx && agora - recriadoEm > MESMO_TOQUE_MS && (preso || (destravado && (recria || precisaRecriar(c))))) {
    conta(`toque: recria o áudio (${preso ? "preso" : recria ? "pedido" : "suspeito"}; estava ${estado()})`);
    recriadoEm = agora;
    // Preso, suspeito de mudo, ou pedido: dentro do toque, um contexto novo liga.
    const velho = c;
    velho.removeEventListener("statechange", aoMudar);
    void velho.close().catch(() => {});
    ctx = null;
    c = contexto();
    if (!c) return;
  }
  if ((c.state as string) !== "running") religa(c);
  if (!destravado) {
    // iOS: o contexto só passa a tocar depois de um som iniciado dentro do toque.
    destravado = true;
    recriadoEm = Date.now(); // o click deste mesmo toque não troca o contexto recém-destravado
    const fonte = c.createBufferSource();
    fonte.buffer = c.createBuffer(1, 1, 22050);
    fonte.connect(c.destination);
    fonte.start(0);
  }
}

export const somLiberado = () => ctx?.state === "running";

/** O painel consegue tocar a sirene agora? (visível, áudio liberado por um toque e ligado). O
 *  service worker pergunta antes de mandar o push de zona mudo: sem "sim", o push sai com o som
 *  do aparelho (16/10: no celular o push saía mudo e a página não tocava — nenhum som). */
export function somPronto(): boolean {
  const c = ctx;
  const ok = !document.hidden && destravado && c !== null && (c.state as string) === "running" && !precisaRecriar(c);
  // "Não": o push vai sair com o som do aparelho, que no iPhone pode emudecer este contexto.
  if (!ok) suspeito = true;
  return ok;
}

function tom(c: AudioContext, freq: number, ini: number, dur: number, vol: number, tipo: OscillatorType) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(freq, ini);
  g.gain.setValueAtTime(0, ini);
  g.gain.linearRampToValueAtTime(vol, ini + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, ini + dur);
  o.connect(g).connect(c.destination);
  o.start(ini);
  o.stop(ini + dur + 0.05);
}

function sirene(c: AudioContext) {
  // Sobe e desce 650 ↔ 1300 Hz, 4 ciclos (~3 s): reconhecível de longe.
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sawtooth";
  const t0 = c.currentTime;
  for (let i = 0; i < 4; i++) {
    o.frequency.setValueAtTime(650, t0 + i * 0.75);
    o.frequency.linearRampToValueAtTime(1300, t0 + i * 0.75 + 0.375);
    o.frequency.linearRampToValueAtTime(650, t0 + i * 0.75 + 0.75);
  }
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.25, t0 + 0.05);
  g.gain.setValueAtTime(0.25, t0 + 2.9);
  g.gain.linearRampToValueAtTime(0.0001, t0 + 3);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + 3.05);
}

function campainha(c: AudioContext) {
  // "Dim-dom": 659 Hz e 523 Hz com decaimento, duas vezes.
  const t0 = c.currentTime;
  for (const d of [0, 1.4]) {
    tom(c, 659, t0 + d, 1.0, 0.35, "sine");
    tom(c, 523, t0 + d + 0.45, 1.2, 0.35, "sine");
  }
}

// Vibração junto com o som (Android; o iPhone não tem a API). Mesmo desenho do aviso.
const VIBRA = { invasao: [600, 200, 600, 200, 600, 200, 600], campainha: [200, 120, 400] };

// Teste tocado na hora pelo botão: o alerta de teste que volta do servidor logo depois não toca
// de novo (só o banner aparece).
let testeLocal: { tipo: Tipo; ate: number } | null = null;

/**
 * Botão "testar": chamar DENTRO do toque. Religa (ou recria) o áudio e toca já — não depende
 * do alerta voltar do servidor, que chega fora do toque.
 */
export function tocaTeste(tipo: Tipo): Promise<boolean> {
  destravaSom(true);
  // O que ficou na fila (alerta que não conseguiu tocar) não sai junto com o teste.
  pendente?.resolve?.(false);
  pendente = null;
  tocando = null;
  conta(`testar ${tipo}: ${estado()}, ativação ${navigator.userActivation?.hasBeenActive ?? "?"}`);
  testeLocal = { tipo, ate: Date.now() + 8000 };
  return toca(tipo);
}

/** O alerta de teste deste tipo já tocou aqui pelo botão? (consome a marca) */
export function jaTocouTeste(tipo: Tipo): boolean {
  const t = testeLocal;
  if (!t || t.tipo !== tipo || Date.now() > t.ate) return false;
  testeLocal = null;
  return true;
}

/** Toca o som do alerta. false = áudio bloqueado (falta um toque na página). */
export async function toca(tipo: "invasao" | "campainha"): Promise<boolean> {
  try {
    // só depois de um toque na página: antes disso o navegador recusa (e reclama no console)
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(VIBRA[tipo]);
  } catch {
    /* sem vibração neste aparelho */
  }
  const c = contexto();
  if (!c) return false;
  const suspeitoAgora = precisaRecriar(c);
  if (!testeLocal || testeLocal.tipo !== tipo || Date.now() > testeLocal.ate) conta(`alerta ${tipo}: ${estado()}`);
  if ((c.state as string) === "running" && !suspeitoAgora) {
    dispara(c, tipo, 0);
    return true;
  }
  // Áudio desligado (nenhum toque ainda, ainda ligando depois do 1º toque, ou o celular o
  // suspendeu): o som fica pendente e sai assim que o contexto ligar (aoMudar). Quem já
  // tocou na página espera até 4 s; sem toque nenhum o navegador não liga sozinho, então
  // desiste em 0,4 s. O painel mostra "tocar som" enquanto isso.
  if (pendente?.tipo === tipo && pendente.promessa) return pendente.promessa; // o mesmo pedido
  pendente?.resolve?.(false);
  const paciencia = navigator.userActivation?.hasBeenActive === false ? 400 : 4000;
  let resolve!: (ok: boolean) => void;
  const promessa = new Promise<boolean>((r) => (resolve = r));
  const meu = { tipo, ate: Date.now() + paciencia, vez: 0, promessa, resolve };
  pendente = meu;
  setTimeout(() => {
    if (pendente === meu) pendente = null;
    resolve(false); // já resolvida com true se o som saiu: aí isto não faz nada
  }, paciencia);
  // Suspeito de mudo sem um toque para recriar: suspend() + resume() (o contorno mais leve citado no
  // WebKit 283419); o som sai quando ele voltar a "running" (aoMudar).
  if ((c.state as string) === "running") void c.suspend().catch(() => religa(c));
  else religa(c);
  return promessa;
}
