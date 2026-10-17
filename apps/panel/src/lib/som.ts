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
 * - (16/10, 13:46, registro `[som]` do iPhone) Alerta com o painel em segundo plano: o iPhone suspende
 *   o WebAudio e só deixa religar dentro de um toque NA PÁGINA (o toque no push não conta). Reserva: um
 *   elemento <audio>, liberado no 1º toque da sessão — no WebKit o elemento que já tocou dentro de um
 *   toque pode tocar de novo sem toque. Sirene e campainha viram WAV gerado aqui (uma vez, ~130 KB). Com
 *   o WebAudio fora de "running" (ou suspeito), o alerta sai pelo elemento; e o alerta que não tocou
 *   com o painel oculto toca ao voltar para a frente (até 60 s depois: o toque no push traz o painel).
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
function confere(c: AudioContext, oque: string, tipo?: Tipo): void {
  const ct0 = c.currentTime;
  setTimeout(() => {
    const andou = Math.round((c.currentTime - ct0) * 1000);
    conta(`${oque}: ${andou >= 200 ? "tocou" : "RELÓGIO PARADO (mudo?)"} (relógio andou ${andou} ms em 400; ${c.state}${c === ctx ? "" : ", contexto já trocado"})`);
    if (andou >= 200 || c !== ctx) return;
    suspeito = true; // não saiu som: o próximo toque recria
    // 16/10 14:18 (iPhone, volta do segundo plano pelo push): "running" com o relógio parado. O som
    // não saiu: toca já pelo elemento <audio> liberado, sem esperar toque.
    if (tipo && tocando?.tipo === tipo) {
      tocando = null;
      void tocaElemento(tipo);
    }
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
// Fila pela hora de CRIAÇÃO do alerta (17/10), não pela de chegada: campainha criada às 08:00:01 e
// invasão às 08:00:02 tocam nessa ordem mesmo que cheguem trocadas. Quem está esperando o outro som
// acabar entra aqui; ao liberar, vai primeiro o alerta mais ANTIGO.
let esperando: { tipo: Tipo; ts: number }[] = [];
// NÃO há janela de espera antes de tocar. Medido em 17/10: segurar o som 150 ms para ordenar
// atrasava o alerta de zona e quebrava os caminhos do som do iPhone de 16/10 (o 1º toque e a volta
// à frente deixavam de tocar na hora). Pelo WebSocket o gateway já manda os alertas na ordem em que
// foram criados; só o push vem por outro caminho, e aí o 1º som já está saindo e o outro entra na
// fila acima, pela hora de criação.
// Som esperando o áudio ligar (ou voltar de uma interrupção), até `ate`.
let pendente: { tipo: Tipo; ate: number; vez: number; promessa?: Promise<boolean>; resolve?: (ok: boolean) => void } | null =
  null;
// Som que está saindo agora: se o contexto cair antes de `fim`, toca de novo ao voltar.
let tocando: { tipo: Tipo; fim: number; vez: number } | null = null;

function dispara(c: AudioContext, tipo: Tipo, vez: number): void {
  if (tipo === "invasao") sirene(c);
  else campainha(c);
  tocando = { tipo, fim: Date.now() + DURA_MS[tipo], vez };
  naoTocado = null;
  confere(c, `${tipo}${vez ? ` (de novo, ${vez}ª vez)` : ""}`, tipo);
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
      // NUNCA os dois ao mesmo tempo (pedido do dono, 17/10). Aqui o som pendente disparava direto
      // ao religar o áudio, sem olhar se o OUTRO ainda estava saindo — e o elemento <audio> toca
      // independente do estado do WebAudio, então dava para ouvir a sirene por cima da campainha.
      // Com o outro ocupado, volta pela porta de sempre (toca), que espera a vez.
      if (ocupadoAte(p.tipo) > agora) {
        void toca(p.tipo).then((ok) => p.resolve?.(ok));
        return;
      }
      // Voltou de "suspenso" (o iPhone na volta do segundo plano) com o contexto suspeito: o elemento
      // <audio> liberado é o caminho que toca de verdade; o WebAudio pode estar "running" e mudo.
      if (suspeito && elementoLivre && !document.hidden) {
        void tocaElemento(p.tipo).then((ok) => {
          if (!ok) dispara(c, p.tipo, p.vez);
          p.resolve?.(true);
        });
        return;
      }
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
  // Voltou para a frente (o toque no push): o alerta que ficou sem som toca agora, pelo elemento.
  const n = naoTocado;
  naoTocado = null;
  if (n && Date.now() - n.em < NAO_TOCADO_MS) {
    conta(`voltou à frente: toca o alerta que ficou sem som (${n.tipo}, há ${Math.round((Date.now() - n.em) / 1000)} s)`);
    void toca(n.tipo, n.ts); // a mesma porta de todos: fila e sem tocar dobrado
  }
}

// ── Reserva: elemento <audio> (ver o cabeçalho) ───────────────────────────────────────────────
// Um elemento por som: com um só, a campainha cortava a sirene que estava tocando (AbortError, PC, 16/10).
const elementos: Partial<Record<Tipo, HTMLAudioElement>> = {};
const tocandoEl: Partial<Record<Tipo, number>> = {}; // até quando cada elemento está tocando
let elementoLivre = false;
let liberando = false;
const wavs: Partial<Record<Tipo | "silencio", string>> = {};
// Alerta que não conseguiu tocar (painel oculto ou áudio travado): toca ao voltar à frente.
let naoTocado: { tipo: Tipo; em: number; ts: number } | null = null;
const NAO_TOCADO_MS = 60_000;
const TAXA = 22050;

/** PCM mono → WAV de 16 bits (URL de Blob, gerado uma vez por som). */
function wav(nome: Tipo | "silencio"): string {
  const pronto = wavs[nome];
  if (pronto) return pronto;
  const seg = nome === "silencio" ? 0.05 : nome === "invasao" ? 3.05 : 2.7;
  const n = Math.round(seg * TAXA);
  const x = new Float32Array(n);
  if (nome === "invasao") {
    // mesma sirene do WebAudio: dente de serra 650 ↔ 1300 Hz, 4 ciclos de 0,75 s, volume 0,25
    let fase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / TAXA;
      const ciclo = (t % 0.75) / 0.75;
      const f = 650 + 650 * (ciclo < 0.5 ? ciclo * 2 : 2 - ciclo * 2);
      fase = (fase + f / TAXA) % 1;
      const env = Math.min(1, t / 0.05, Math.max(0, (3 - t) / 0.1));
      x[i] = (2 * fase - 1) * 0.25 * env;
    }
  } else if (nome === "campainha") {
    // "dim-dom": 659 Hz e 523 Hz com decaimento, duas vezes (como o WebAudio)
    const tons: [number, number, number][] = [];
    for (const d of [0, 1.4]) tons.push([659, d, 1.0], [523, d + 0.45, 1.2]);
    for (const [f, ini, dur] of tons) {
      const k = Math.log(0.35 / 0.001) / dur;
      for (let i = Math.round(ini * TAXA); i < Math.min(n, Math.round((ini + dur) * TAXA)); i++) {
        const t = i / TAXA - ini;
        x[i] += Math.sin(2 * Math.PI * f * t) * 0.35 * Math.min(1, t / 0.02) * Math.exp(-k * t);
      }
    }
  }
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const txt = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  txt(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, TAXA, true);
  v.setUint32(28, TAXA * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  txt(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 0x7fff, true);
  const url = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  wavs[nome] = url;
  return url;
}

/** Dentro de um toque: o elemento toca um silêncio curto e fica liberado para tocar sem toque. */
function liberaElemento(): void {
  if (elementoLivre || liberando || typeof Audio === "undefined") return;
  try {
    const els = (["invasao", "campainha"] as const).map((t) => (elementos[t] ??= new Audio()));
    liberando = true;
    void Promise.all(
      els.map((e) => {
        e.src = wav("silencio");
        return e.play();
      }),
    ).then(
      () => {
        elementoLivre = true;
        liberando = false;
        conta("elemento de áudio liberado (reserva)");
      },
      () => {
        liberando = false;
      },
    );
  } catch {
    liberando = false;
  }
}

/** Toca o alerta pelo elemento <audio> (reserva do WebAudio). false = não deu. */
function tocaElemento(tipo: Tipo): Promise<boolean> {
  const e = elementos[tipo];
  if (!elementoLivre || !e || document.hidden) return Promise.resolve(false);
  try {
    e.src = wav(tipo);
    tocandoEl[tipo] = Date.now() + DURA_MS[tipo]; // reservado já: o 2º pedido vê que está tocando
    return e.play().then(
      () => {
        naoTocado = null;
        conta(`${tipo}: tocou pelo elemento de áudio`);
        return true;
      },
      (err: { name?: string }) => {
        tocandoEl[tipo] = 0;
        conta(`${tipo}: elemento de áudio recusou (${err?.name ?? "?"})`);
        return false;
      },
    );
  } catch {
    return Promise.resolve(false);
  }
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
  liberaElemento();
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
  // App aberto pelo push com o painel FECHADO: a página nova não pode tocar antes de um toque nela
  // (regra do iPhone; o push já tocou o som do aparelho). O 1º toque em qualquer lugar toca o alerta
  // que ficou sem som — não só o botão "tocar som". Os botões ("testar", "tocar som") tocam eles mesmos.
  const n = naoTocado;
  if (!recria && n && Date.now() - n.em < NAO_TOCADO_MS) {
    naoTocado = null;
    conta(`1º toque: toca o alerta que ficou sem som (${n.tipo}, há ${Math.round((Date.now() - n.em) / 1000)} s)`);
    void toca(n.tipo, n.ts);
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
  naoTocado = null; // o teste toca; o alerta velho não sai junto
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

/** Até quando o OUTRO som (não `tipo`) está tocando, pelo WebAudio ou pelo elemento (0 = livre). */
function ocupadoAte(tipo: Tipo): number {
  const outro: Tipo = tipo === "invasao" ? "campainha" : "invasao";
  return Math.max(tocando && tocando.tipo === outro ? tocando.fim : 0, tocandoEl[outro] ?? 0);
}

/**
 * Toca o som do alerta. false = áudio bloqueado (falta um toque na página).
 * `ts` é a hora em que o ALERTA foi criado (AlertaMsg.ts): é ela que ordena a fila quando dois
 * sons disputam o alto-falante. Sem `ts`, vale a hora de agora (botão "testar", som repetido).
 */
export async function toca(tipo: "invasao" | "campainha", ts: number = Date.now()): Promise<boolean> {
  try {
    // só depois de um toque na página: antes disso o navegador recusa (e reclama no console)
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(VIBRA[tipo]);
  } catch {
    /* sem vibração neste aparelho */
  }
  // O mesmo som já está saindo (o banner e o destravamento do mesmo toque pediram juntos: no iPhone,
  // em 16/10 14:03, a sirene saiu 2 vezes): não começa de novo.
  if ((tocando && tocando.tipo === tipo && Date.now() < tocando.fim) || (tocandoEl[tipo] ?? 0) > Date.now()) return true;
  // Um depois do outro (escolha do usuário, 16/10): com os dois juntos, o iPhone e o PC abaixavam o
  // volume de um para dar espaço ao outro. O som que chega com o OUTRO tocando espera ele acabar.
  const ocupado = ocupadoAte(tipo);
  if (ocupado > Date.now()) {
    conta(`${tipo}: espera o outro som acabar (${Math.round((ocupado - Date.now()) / 100) / 10} s)`);
    const meu = { tipo, ts };
    esperando.push(meu);
    try {
      await new Promise((r) => setTimeout(r, ocupado - Date.now() + 150));
      // Liberou: vai primeiro quem tem o alerta mais ANTIGO. Quem não é o primeiro cochila e tenta
      // de novo — aí o vencedor já está tocando e este cai no caminho normal de espera.
      const primeiro = esperando.reduce((a, b) => (b.ts < a.ts ? b : a), meu);
      if (primeiro !== meu) await new Promise((r) => setTimeout(r, 60));
    } finally {
      esperando = esperando.filter((e) => e !== meu);
    }
    return toca(tipo, ts);
  }
  const c = contexto();
  if (!c) return false;
  const suspeitoAgora = precisaRecriar(c);
  if (!testeLocal || testeLocal.tipo !== tipo || Date.now() > testeLocal.ate) conta(`alerta ${tipo}: ${estado()}`);
  if ((c.state as string) === "running" && !suspeitoAgora) {
    dispara(c, tipo, 0);
    return true;
  }
  // WebAudio suspenso ou suspeito de mudo: o elemento <audio> liberado toca sem esperar um toque.
  if (elementoLivre && !document.hidden && (await tocaElemento(tipo))) return true;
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
    if (pendente === meu) {
      pendente = null;
      naoTocado = { tipo, em: Date.now(), ts }; // toca ao voltar para a frente (religaSom)
    }
    resolve(false); // já resolvida com true se o som saiu: aí isto não faz nada
  }, paciencia);
  // Suspeito de mudo sem um toque para recriar: suspend() + resume() (o contorno mais leve citado no
  // WebKit 283419); o som sai quando ele voltar a "running" (aoMudar).
  if ((c.state as string) === "running") void c.suspend().catch(() => religa(c));
  else religa(c);
  return promessa;
}
