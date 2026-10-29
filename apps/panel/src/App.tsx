import type { AlertaMsg, DetectGroup, ModoModelo, Ponto, TipoZona } from "@zelo/protocol";
import {
  ArrowLeft,
  Bell,
  Cctv,
  Check,
  Columns2,
  type LucideIcon,
  Rows2,
  Shield,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { AlarmeControle } from "@/components/AlarmeControle";
import { AlertaBanner } from "@/components/AlertaBanner";
import { CameraTile } from "@/components/CameraTile";
import { SnapshotCard } from "@/components/SnapshotCard";
import { ZonasBarra } from "@/components/ZonasBarra";
import { destravaSom, religaSom, saiuDaFrente } from "@/lib/som";
import { useZeloSocket } from "@/lib/useZeloSocket";
import { alterna, canaisAoVivo, escolhidasSalvas, guardaEscolhidas, type Vista } from "@/lib/vista";
import {
  emDadosMoveis,
  h264Falhou,
  lerModoVideo,
  marcaH264Falhou,
  type ModoVideo,
  salvarModoVideo,
  suportaH264,
  usaEconomico,
} from "@/lib/video";

/**
 * Seções do painel. No celular ficam numa barra embaixo, ao alcance do polegar; no PC, no
 * cabeçalho. Câmeras é a tela do dia a dia; o resto se abre só quando se precisa.
 */
type Aba = "cameras" | "alarme" | "avisos" | "ajustes";

/**
 * Dentro de Câmeras:
 * inicio    = câmeras fechadas, cada uma com o último quadro: zero vídeo ao vivo.
 * camera    = uma câmera ao vivo por vez.
 * escolhidas= só as câmeras marcadas ao vivo; as outras ficam na foto, na mesma grade.
 * todas     = todas ao vivo (a detecção continua só nas escolhidas).
 * A conta de quais câmeras vão no `assistir` está em lib/vista.ts (pura, com teste).
 */

// Abrir direto numa tela pelo endereço (atalhos, medições e o toque na notificação):
// ?vista=todas  |  ?vista=escolhidas  |  ?vista=camera&cam=2  |  ?aba=alarme
const params = new URLSearchParams(location.search);
const vistaInicial: Vista =
  params.get("vista") === "todas"
    ? "todas"
    : params.get("vista") === "escolhidas"
      ? "escolhidas"
      : params.get("vista") === "camera"
        ? "camera"
        : "inicio";
const camInicial = Math.max(1, Number(params.get("cam")) || 1);
const abaInicial: Aba = (["alarme", "avisos", "ajustes"] as const).find((a) => a === params.get("aba")) ?? "cameras";
// Aberto por um aviso: ?vista=camera&cam=1&evento=<câmera>-<tipo>-<epoch ms> mostra a foto dele.
const eventoInicial = /^\d{1,2}-[pvaic]-\d{10,14}$/.test(params.get("evento") ?? "") ? params.get("evento") : null;
// Aberto por um push de ZONA (app fechado ou em segundo plano): o alerta já passou e não chega de novo
// pelo WebSocket. Até ALERTA_ABERTO_MS depois do evento ele vira o alerta da tela (banner + som; com o
// app recém-aberto o iPhone exige um toque, e o 1º toque em qualquer lugar toca — AlertaBanner).
const ALERTA_ABERTO_MS = 120_000;
function alertaDoEvento(e: string | null): AlertaMsg | null {
  const m = e ? /^(\d{1,2})-([ic])-(\d{10,14})$/.exec(e) : null;
  if (!m || Date.now() - Number(m[3]) > ALERTA_ABERTO_MS) return null;
  return {
    type: "alerta",
    channel: Number(m[1]),
    zona: m[2] === "i" ? "invasao" : "campainha",
    visita: e as string,
    ts: Number(m[3]),
    foto: `/eventos/${e}.jpg`,
  };
}
const NOME_EVENTO: Record<string, string> = { p: "Pessoa", v: "Veículo", a: "Cachorro", i: "Invasão", c: "Campainha" };
// o que o botão do cartão do aviso desfaz: "Não é pessoa / veículo / cachorro"
const NAO_E: Record<string, string> = { p: "pessoa", v: "veículo", a: "cachorro" };

// Grade das câmeras no celular: 1 coluna (imagem grande) ou 2 (todas de uma vez). Escolha
// guardada por aparelho; sem escolha, 2 colunas só quando há mais de 4 câmeras.
const CHAVE_GRADE = "zelo.grade";
// Tempo que a página precisa ficar visível para voltar a pedir vídeo (ver o efeito abaixo).
const VISIVEL_MS = 250;
function gradeSalva(): "1" | "2" | null {
  try {
    const v = localStorage.getItem(CHAVE_GRADE);
    return v === "1" || v === "2" ? v : null;
  } catch {
    return null; // sem armazenamento (aba privada): usa o padrão
  }
}


/** Botões lado a lado, um ativo. Alvo de toque de 44 px no celular. */
function Segmentado<T extends string>({
  opcoes,
  valor,
  onChange,
  rotulo,
}: {
  opcoes: readonly { valor: T; texto: string; dica?: string }[];
  valor: T;
  onChange: (v: T) => void;
  rotulo: string;
}) {
  return (
    <div className="flex items-center rounded-lg border p-0.5 text-sm" role="radiogroup" aria-label={rotulo}>
      {opcoes.map((o) => {
        const ativo = valor === o.valor;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={ativo}
            onClick={() => !ativo && onChange(o.valor)}
            title={o.dica}
            className={`min-h-10 rounded-md px-3.5 md:min-h-8 md:px-3 md:text-xs ${
              ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {o.texto}
          </button>
        );
      })}
    </div>
  );
}

// Abas que não são a das câmeras carregam sob demanda: a tela que abre primeiro (câmeras)
// fica com menos código para baixar e executar no celular (13/10).
const LicencaPainel = lazy(() => import("@/components/LicencaPainel").then((m) => ({ default: m.LicencaPainel })));
const LicencaFaixa = lazy(() => import("@/components/LicencaPainel").then((m) => ({ default: m.LicencaFaixa })));
const Ajustes = lazy(() => import("@/components/Ajustes").then((m) => ({ default: m.Ajustes })));
const AvisosControle = lazy(() => import("@/components/AvisosControle").then((m) => ({ default: m.AvisosControle })));

export function App() {
  const { state, send, assinarQuadros } = useZeloSocket();
  const [aba, setAba] = useState<Aba>(abaInicial);
  const [vista, setVista] = useState<Vista>(vistaInicial);
  const [escolhidas, setEscolhidas] = useState<number[]>(escolhidasSalvas);
  const [camSel, setCamSel] = useState(camInicial);
  const [evento, setEvento] = useState(eventoInicial);
  const [alertaAberto, setAlertaAberto] = useState<AlertaMsg | null>(() => alertaDoEvento(eventoInicial));
  const [grade, setGrade] = useState(gradeSalva);
  // Desenho de zona em andamento (na tela de uma câmera).
  const [editor, setEditor] = useState<{ ch: number; tipo: TipoZona; pontos: Ponto[] } | null>(null);
  // Modo "isto não é pessoa" (na tela de uma câmera): tocar numa caixa passa a ignorá-la.
  const [ignorando, setIgnorando] = useState(false);
  const [visivel, setVisivel] = useState(!document.hidden);
  // Ao vivo econômico (H.264 do DVR, ~10× menos dados): no celular por padrão; no PC, JPEG.
  const [modoVideo, setModoVideo] = useState<ModoVideo>(lerModoVideo);
  const [decodifica, setDecodifica] = useState(false);
  const [semH264, setSemH264] = useState(h264Falhou);
  useEffect(() => void suportaH264().then(setDecodifica), []);
  // Câmeras em que o decodificador H.264 deste aparelho falhou: só elas voltam ao JPEG (o
  // gateway manda o JPEG delas e o H.264 das outras). Até 13/10 uma câmera que falhasse levava
  // o painel inteiro ao normal por 5 min — no 4G, de volta ao vídeo travado. Falhando em 3
  // câmeras, aí sim é o aparelho que não decodifica: o painel todo vai ao normal, como antes.
  const [jpegSo, setJpegSo] = useState<number[]>([]);
  const semH264Em = (ch: number) =>
    setJpegSo((so) => {
      if (so.includes(ch)) return so;
      if (so.length >= 2) {
        marcaH264Falhou(); // JPEG por alguns minutos; depois o econômico é tentado de novo
        setSemH264(true);
        return [];
      }
      return [...so, ch];
    });
  // "Normal" escolhido de novo depois de a rede ter mandado para o econômico: a pessoa insiste.
  const [insiste, setInsiste] = useState(false);
  const pode = state.h264Disponivel && decodifica && !semH264;
  const economico = usaEconomico({ modo: modoVideo, pode, movel: emDadosMoveis(), rede: state.redeLenta, insiste });
  // O "Normal" deste aparelho cedeu ao econômico porque a rede perdia o vídeo normal.
  const porRede = economico && modoVideo === "normal";
  const trocaModoVideo = (m: ModoVideo) => {
    salvarModoVideo(m);
    setModoVideo(m);
    setSemH264(false);
    setJpegSo([]);
    setInsiste(m === "normal" && state.redeLenta === "perda");
  };
  const zonaSalva = (ch: number, tipo: TipoZona) => state.zonas[ch]?.[tipo] ?? [];
  const editaZona = (ch: number, tipo: TipoZona) => setEditor({ ch, tipo, pontos: [...zonaSalva(ch, tipo)] });

  // O navegador só libera som dentro de um toque, e o celular volta a suspender o áudio
  // quando o app sai da frente: todo toque religa (uma comparação quando já está ligado).
  // Sem toque nenhum, o alerta mostra "tocar som".
  // touchend/click/keydown (16/10): são os eventos que dão ativação ao navegador; pointerdown de toque
  // NÃO dá (especificação HTML), e o iPhone recusava o áudio criado nele.
  useEffect(() => {
    const libera = () => destravaSom();
    const eventos = ["touchend", "click", "keydown"] as const;
    for (const t of eventos) window.addEventListener(t, libera, { passive: true });
    return () => {
      for (const t of eventos) window.removeEventListener(t, libera);
    };
  }, []);

  // Janela minimizada/oculta: não pede vídeo nenhum (o navegador congela a página e o
  // vídeo seria só custo de rede e CPU sem ninguém olhando).
  // Voltar a ficar visível só vale depois de VISIVEL_MS: página oculta dentro de outro
  // programa pode "piscar" visível por 20–40 ms a cada 2 s (visto em 12/10), e cada piscada
  // pedia e cancelava o ao vivo de todas as câmeras — o DVR passou a recusar conexão.
  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | undefined;
    const onVis = () => {
      clearTimeout(espera);
      if (document.hidden) {
        saiuDaFrente(); // no iPhone o áudio pode voltar "running" e mudo (lib/som.ts)
        return setVisivel(false);
      }
      religaSom(); // o celular suspende o áudio de quem sai da frente
      espera = setTimeout(() => {
        if (document.hidden) return;
        setVisivel(true);
        setSemH264(h264Falhou()); // passou o prazo: o econômico volta a ser tentado
        setJpegSo([]); // e as câmeras que tinham ficado no JPEG também
      }, VISIVEL_MS);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(espera);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const channels = useMemo(() => Array.from({ length: state.channels }, (_, i) => i + 1), [state.channels]);
  const detectar = useMemo(() => new Set(state.detectar), [state.detectar]);
  // Quantas detectam de fato agora: as escolhidas menos as pausadas pelo teto (15/10: com teto 5
  // e 6 escolhidas o topo dizia "6/6").
  const detectamAgora = state.detectar.filter((c) => !state.teto?.pausadas.includes(c)).length;
  // No teto, ligar mais uma desliga a que está ligada há mais tempo (o gateway decide).
  const vaiSair = detectar.size >= state.maxDeteccoes ? state.detectar[0] : undefined;

  // Diz ao gateway quais câmeras este painel vê ao vivo: só na aba Câmeras e com a janela
  // visível. Em Alarme/Avisos/Ajustes não corre vídeo nenhum. Reenvia ao reconectar.
  useEffect(() => {
    if (!state.connected) return;
    const lista = canaisAoVivo({
      vendo: visivel && aba === "cameras",
      vista,
      camSel,
      canais: channels,
      escolhidas,
    });
    send({
      type: "assistir",
      channels: lista,
      h264: economico,
      confirma: true,
      ...(economico && jpegSo.length ? { jpeg: jpegSo } : {}),
      cli: { modo: modoVideo, dec: pode },
    });
  }, [
    state.connected,
    state.channels,
    visivel,
    aba,
    vista,
    camSel,
    escolhidas,
    channels,
    economico,
    jpegSo,
    modoVideo,
    pode,
    send,
  ]);

  // Alarme: com o painel visível o gateway acompanha a central e manda o estado sozinho
  // (armaram no teclado do local: aparece aqui sem tocar em nada). Oculto, avisa que saiu
  // para a leitura periódica não rodar à toa. Nenhum timer aqui no painel.
  useEffect(() => {
    if (!state.connected || !state.alarmeDisponivel) return;
    send({ type: "alarme", pedido: visivel ? "ver" : "sai" });
  }, [state.connected, state.alarmeDisponivel, visivel, send]);

  // Pessoas/Veículos vêm do gateway: o mesmo estado em todos os painéis (PC e celular).
  const get = (ch: number) => state.grupos[ch] ?? { pessoas: true, veiculos: true };
  const setChannel = (ch: number, group: DetectGroup, enabled: boolean) =>
    send({ type: "toggle", group, enabled, channel: ch });
  const setModo = (modo: ModoModelo) => send({ type: "modo", modo });
  const nome = (ch: number) => state.nomes[ch] ?? `Canal ${ch}`;
  const setDetectar = (ch: number, enabled: boolean) => send({ type: "detectar", channel: ch, enabled });
  const abrir = (ch: number) => {
    setCamSel(ch);
    setVista("camera");
    setAba("cameras");
    setEditor(null);
    setIgnorando(false);
  };
  // Toque num push com o painel já aberto: o service worker manda "abrir" em vez de recarregar a
  // página (sw.js, 16/10: recarregar perdia o áudio destravado do iPhone). Mesma leitura do endereço
  // que a abertura faz (?aba=… | ?vista=camera&cam=N&evento=…).
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const ouve = (ev: MessageEvent) => {
      const m = ev.data as { type?: string; url?: string } | undefined;
      if (m?.type !== "abrir" || !m.url) return;
      const p = new URL(m.url, location.origin).searchParams;
      const aba = (["alarme", "avisos", "ajustes"] as const).find((a) => a === p.get("aba"));
      if (aba) setAba(aba);
      if (p.get("vista") === "camera") abrir(Math.max(1, Number(p.get("cam")) || 1));
      const e = p.get("evento") ?? "";
      if (/^\d{1,2}-[pvaic]-\d{10,14}$/.test(e)) {
        setEvento(e);
        const a = alertaDoEvento(e);
        if (a) setAlertaAberto(a);
      }
    };
    sw.addEventListener("message", ouve);
    return () => sw.removeEventListener("message", ouve);
  }, []);
  const fechaEvento = () => {
    setEvento(null);
    params.delete("evento");
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  };
  const trocaGrade = () => {
    const nova = colunas === "2" ? "1" : "2";
    setGrade(nova);
    try {
      localStorage.setItem(CHAVE_GRADE, nova);
    } catch {
      /* sem armazenamento: vale só nesta aba */
    }
  };

  // Marcar/desmarcar uma câmera do modo "Escolher". Guarda no aparelho: a escolha é de quem
  // está olhando (o celular quer 2–3 câmeras; o PC, todas), nunca do gateway.
  const escolhe = (lista: readonly number[]) => setEscolhidas(guardaEscolhidas(lista));
  const marcaCamera = (ch: number) => escolhe(alterna(escolhidas, ch));

  // Modelo que cada câmera com detecção está usando agora (vem na foto/quadro).
  const ativos = useMemo(() => {
    const cont = new Map<string, number>();
    let device = "";
    for (const ch of state.detectar) {
      const v = state.views.get(ch);
      // Ao vivo primeiro: a foto é do fim do último ao vivo e pode ser de outro modo.
      const m = v?.stats?.model ?? (v?.snapshot?.detectando ? v.snapshot.model : undefined);
      if (m) cont.set(m, (cont.get(m) ?? 0) + 1);
      device ||= v?.snapshot?.device ?? v?.stats?.device ?? "";
    }
    const lista = [...cont].map(([m, n]) => `${m.replace(/^yolo/, "").replaceAll("_", " ")} ×${n}`).join(" · ");
    return lista && `${lista} · ${device}`;
  }, [state.detectar, state.views]);

  const colunas = grade ?? (channels.length > 4 ? "2" : "1");
  // Celular: 1 ou 2 colunas (escolha do usuário). Tela larga: 2 até 4 câmeras; com 5, 6 ou 9,
  // três colunas (9 = grade 3×3, nenhuma câmera sozinha na última linha); com 7 ou 8, quatro.
  const n = channels.length;
  const largas = n <= 4 ? "" : n === 7 || n === 8 ? "lg:grid-cols-3 xl:grid-cols-4" : "lg:grid-cols-3";
  // items-start: um cartão mais alto (câmera de duas lentes) não estica o vizinho da linha
  const classeGrade = `grid items-start gap-2 p-2 sm:grid-cols-2 sm:gap-3 sm:p-3 ${colunas === "2" ? "grid-cols-2" : "grid-cols-1"} ${largas}`;
  const denso = colunas === "2";

  const tile = (ch: number, sozinha: boolean) => (
    <CameraTile
      key={ch}
      channel={ch}
      nome={nome(ch)}
      view={state.views.get(ch)}
      pessoas={get(ch).pessoas}
      veiculos={get(ch).veiculos}
      detectando={detectar.has(ch)}
      maxDeteccoes={state.maxDeteccoes}
      denso={!sozinha && denso}
      compacto={sozinha ? false : channels.length >= 7 ? "grade" : "celular"}
      assinar={assinarQuadros}
      onSemH264={() => semH264Em(ch)}
      onToggle={(group, enabled) => setChannel(ch, group, enabled)}
      onBuscar={state.comBusca.includes(ch) ? () => send({ type: "buscarCamera", channel: ch }) : undefined}
      busca={state.busca[ch]}
      onAbrir={sozinha ? undefined : () => abrir(ch)}
      camadas={{
        zonas: state.zonas[ch],
        desligadas: state.zonasDesligadas[ch],
        ignoradas: sozinha && ignorando ? state.ignorar[ch] : undefined,
        edicao: sozinha && editor?.ch === ch ? { tipo: editor.tipo, pontos: editor.pontos } : null,
      }}
      onPontos={
        sozinha && editor?.ch === ch ? (pontos) => setEditor((e) => (e ? { ...e, pontos } : e)) : undefined
      }
      onIgnorar={
        sozinha && ignorando && !editor ? (acao) => send({ type: "ignorarCaixa", channel: ch, ...acao }) : undefined
      }
    />
  );

  const abas: { id: Aba; texto: string; Icone: LucideIcon }[] = [
    { id: "cameras", texto: "Câmeras", Icone: Cctv },
    ...(state.alarmeDisponivel ? [{ id: "alarme" as const, texto: "Alarme", Icone: Shield }] : []),
    { id: "avisos", texto: "Avisos", Icone: Bell },
    { id: "ajustes", texto: "Ajustes", Icone: SlidersHorizontal },
  ];
  const armado = state.alarme?.situacao === "armado";
  // Qual ao vivo este aparelho está recebendo agora. Aparece só com vídeo correndo; o toque
  // leva aos Ajustes, onde se troca. Texto além da cor (não depende de enxergar o verde).
  const chipVideo = (
    <button
      type="button"
      onClick={() => setAba("ajustes")}
      aria-label={`Vídeo ao vivo no modo ${economico ? "econômico" : "normal"}: abrir os ajustes`}
      title={
        economico
          ? porRede
            ? "A rede não estava levando o vídeo normal: ao vivo econômico (H.264), cerca de 10× menos dados"
            : "Ao vivo econômico: o vídeo do DVR como ele é (H.264), cerca de 10× menos dados"
          : "Ao vivo normal: uma imagem por quadro (JPEG)"
      }
      className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs md:min-h-8 ${
        economico ? "border-[color:var(--color-ok)] text-[color:var(--color-ok)]" : "text-muted-foreground"
      }`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {economico ? "Econômico" : "Normal"}
    </button>
  );

  const ajustesSuspensos = state.licenca?.suspensos.includes("ajustes") === true;
  return (
    // Áreas seguras (PWA em tela cheia): entalhe na horizontal; em cima e embaixo, o
    // cabeçalho e a barra de seções cuidam das suas.
    <div className="flex min-h-dvh flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <AlertaBanner
        alerta={alertaAberto && (!state.alerta || alertaAberto.ts > state.alerta.ts) ? alertaAberto : state.alerta}
        nome={nome}
        onVer={abrir}
      />
      {state.licenca && (state.licenca.estado !== "ativa" || state.licenca.renovadaEm) && state.licenca.estado !== "desligada" && (
        <Suspense fallback={null}>
          <LicencaFaixa licenca={state.licenca} onAbrir={() => setAba("ajustes")} />
        </Suspense>
      )}

      <header className="sticky top-0 z-20 border-b bg-background pt-[env(safe-area-inset-top)]">
        <div className="flex min-h-13 items-center gap-2 px-3 md:gap-3 md:px-4">
          <Shield className="h-5 w-5 shrink-0 text-[color:var(--color-ok)]" aria-hidden />
          <h1 className="text-lg font-semibold tracking-tight">Zelo</h1>

          {/* PC: as seções ficam aqui. */}
          <nav className="ml-3 hidden items-center gap-1 md:flex" aria-label="Seções">
            {abas.map(({ id, texto }) => (
              <button
                key={id}
                type="button"
                aria-current={aba === id ? "page" : undefined}
                onClick={() => setAba(id)}
                className={`rounded-md px-3 py-1.5 text-sm ${
                  aba === id ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {texto}
              </button>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {state.alarmeDisponivel && (
              <>
                {/* PC: armar e desarmar sempre à mão. */}
                <div className="hidden md:block">
                  <AlarmeControle variante="barra" alarme={state.alarme} conectado={state.connected} send={send} />
                </div>
                {/* Celular: só o estado; o toque leva à seção do alarme. */}
                <button
                  type="button"
                  onClick={() => setAba("alarme")}
                  aria-label={`Alarme ${armado ? "armado" : "desarmado"}: abrir a seção do alarme`}
                  className={`flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold md:hidden ${
                    armado ? "bg-[color:var(--color-ok)] text-black" : "bg-muted text-muted-foreground"
                  }`}
                >
                  <Shield className="h-4 w-4" aria-hidden />
                  {state.alarme?.situacao ? (armado ? "ARMADO" : "DESARMADO") : "ALARME"}
                </button>
              </>
            )}
            <span
              className="flex h-11 w-8 items-center justify-center"
              role="status"
              aria-label={state.connected ? "Conectado" : "Reconectando"}
              title={state.connected ? "Conectado ao gateway" : "Reconectando…"}
            >
              {state.connected ? (
                <Wifi className="h-4 w-4 text-[color:var(--color-ok)]" aria-hidden />
              ) : (
                <WifiOff className="h-4 w-4 text-[color:var(--color-danger)]" aria-hidden />
              )}
            </span>
          </div>
        </div>
      </header>

      {/* O conteúdo deixa embaixo o espaço da barra de seções do celular. */}
      <div className="flex-1 pb-[calc(4.25rem+env(safe-area-inset-bottom))] md:pb-4">
        {aba === "cameras" && (
          <>
            {state.licenca?.videoRemotoBloqueado && (
              <p role="status" className="mx-2 mt-2 rounded-lg border border-[color:var(--color-danger)] p-3 text-sm sm:mx-3">
                O vídeo ao vivo fora do computador do Zelo está suspenso pela licença. Câmera com alerta de invasão
                ou campainha aparece aqui por 10 minutos. {state.licenca.contato && `Para regularizar: ${state.licenca.contato}.`}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 px-2 pt-2 sm:px-3 sm:pt-3">
              {vista === "camera" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setVista("inicio");
                      setEditor(null);
                      setIgnorando(false);
                    }}
                    aria-label="Voltar para todas as câmeras"
                    className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm text-muted-foreground hover:text-foreground md:min-h-8 md:text-xs"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden /> Voltar
                  </button>
                  {/* Com muitas câmeras a lista rola de lado em vez de quebrar a tela. */}
                  <div
                    className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]"
                    role="radiogroup"
                    aria-label="Câmera"
                  >
                    {channels.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        role="radio"
                        aria-checked={camSel === ch}
                        onClick={() => abrir(ch)}
                        className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-sm md:min-h-8 md:px-3 md:text-xs ${
                          camSel === ch
                            ? "bg-[color:var(--color-ok)] font-semibold text-black"
                            : "border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {nome(ch)}
                      </button>
                    ))}
                  </div>
                  {chipVideo}
                </>
              ) : (
                <>
                  <Segmentado
                    rotulo="Como ver as câmeras"
                    valor={vista}
                    onChange={setVista}
                    opcoes={[
                      { valor: "inicio", texto: "Fotos", dica: "Último quadro de cada câmera: nenhum vídeo correndo" },
                      {
                        valor: "escolhidas",
                        texto: "Escolher",
                        dica: "Só as câmeras marcadas ao vivo; as outras ficam na foto (menos rede e menos bateria)",
                      },
                      { valor: "todas", texto: "Ao vivo", dica: "Todas as câmeras ao vivo" },
                    ]}
                  />
                  {/* Tela larga: a legenda cabe ao lado dos botões, como sempre coube. */}
                  <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground sm:inline" title={ativos || undefined}>
                    detecção {detectamAgora}/{state.teto?.ativas ?? state.maxDeteccoes}
                    {detectamAgora < detectar.size && ` (${detectar.size - detectamAgora} em pausa)`}
                    <span className="hidden md:inline">{ativos && ` · ${ativos}`}</span>
                  </span>
                  {(vista === "todas" || vista === "escolhidas") && chipVideo}
                  <button
                    type="button"
                    onClick={trocaGrade}
                    aria-label={denso ? "Mostrar uma câmera por linha" : "Mostrar duas câmeras por linha"}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border text-muted-foreground sm:hidden"
                  >
                    {denso ? <Rows2 className="h-5 w-5" aria-hidden /> : <Columns2 className="h-5 w-5" aria-hidden />}
                  </button>
                </>
              )}
            </div>

            {/* Celular (18/10): a legenda ganha a própria linha. Ao lado dos botões ela era cortada
                ("de…") desde que a vista "Escolher" entrou, e o modelo e a GPU nunca apareciam aqui
                — eram `hidden md:inline`. Uma linha de texto, sem caixa nem borda: zero custo. */}
            {vista !== "camera" && (
              <p className="truncate px-2 pt-1.5 text-xs text-muted-foreground sm:hidden" title={ativos || undefined}>
                detecção {detectamAgora}/{state.teto?.ativas ?? state.maxDeteccoes}
                {detectamAgora < detectar.size && ` (${detectar.size - detectamAgora} em pausa)`}
                {ativos && ` · ${ativos}`}
              </p>
            )}

            {vista === "inicio" && (
              <main className={classeGrade}>
                {channels.map((ch) => (
                  <SnapshotCard
                    key={ch}
                    channel={ch}
                    nome={nome(ch)}
                    view={state.views.get(ch)}
                    detectando={detectar.has(ch)}
                    vaiSair={vaiSair}
                    maxDeteccoes={state.maxDeteccoes}
                    denso={denso}
                    pessoas={get(ch).pessoas}
                    veiculos={get(ch).veiculos}
                    onDetectar={(v) => setDetectar(ch, v)}
                    onToggle={(group, enabled) => setChannel(ch, group, enabled)}
                    onAbrir={() => abrir(ch)}
                  />
                ))}
              </main>
            )}

            {vista === "escolhidas" && (
              <>
                {/* Marcar as câmeras: mesma fileira de botões da vista de uma câmera, que já rola
                    de lado com muitas câmeras. Marcada = ao vivo; desmarcada = foto parada. */}
                <div className="flex items-center gap-2 px-2 pt-2 sm:px-3">
                  <div
                    className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]"
                    role="group"
                    aria-label="Câmeras ao vivo"
                  >
                    {channels.map((ch) => {
                      const marcada = escolhidas.includes(ch);
                      return (
                        <button
                          key={ch}
                          type="button"
                          aria-pressed={marcada}
                          onClick={() => marcaCamera(ch)}
                          className={`flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-3 text-sm md:min-h-8 md:text-xs ${
                            marcada
                              ? "bg-[color:var(--color-ok)] font-semibold text-black"
                              : "border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {marcada ? <Check className="h-4 w-4" aria-hidden /> : null}
                          {nome(ch)}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => escolhe(escolhidas.length ? [] : channels)}
                    className="min-h-11 shrink-0 rounded-lg border px-3 text-sm text-muted-foreground hover:text-foreground md:min-h-8 md:text-xs"
                  >
                    {escolhidas.length ? "Limpar" : "Todas"}
                  </button>
                </div>
                {!escolhidas.length && (
                  <p className="px-3 pt-2 text-sm text-muted-foreground" role="status">
                    Nenhuma câmera marcada: nada de vídeo correndo. Toque no nome de uma câmera acima para vê-la
                    ao vivo.
                  </p>
                )}
                <main className={classeGrade}>
                  {channels.map((ch) =>
                    escolhidas.includes(ch) ? (
                      tile(ch, false)
                    ) : (
                      <SnapshotCard
                        key={ch}
                        channel={ch}
                        nome={nome(ch)}
                        view={state.views.get(ch)}
                        detectando={detectar.has(ch)}
                        vaiSair={vaiSair}
                        maxDeteccoes={state.maxDeteccoes}
                        denso={denso}
                        pessoas={get(ch).pessoas}
                        veiculos={get(ch).veiculos}
                        onDetectar={(v) => setDetectar(ch, v)}
                        onToggle={(group, enabled) => setChannel(ch, group, enabled)}
                        onAbrir={() => marcaCamera(ch)}
                      />
                    ),
                  )}
                </main>
              </>
            )}

            {vista === "todas" && <main className={classeGrade}>{channels.map((ch) => tile(ch, false))}</main>}

            {vista === "camera" && (
              <main className="mx-auto flex max-w-5xl flex-col gap-2 py-2 sm:gap-3 sm:p-3">
                {/* O vídeo primeiro e de borda a borda no celular; os controles ficam embaixo. */}
                {tile(camSel, true)}
                {evento && (
                  <figure className="mx-2 flex items-start gap-3 rounded-lg border p-2 sm:mx-0">
                    <img
                      src={`/eventos/${evento}.jpg`}
                      alt="Foto do aviso"
                      decoding="async"
                      onError={(e) => {
                        e.currentTarget.hidden = true;
                      }}
                      className="max-h-48 w-auto max-w-[55%] rounded"
                    />
                    <figcaption className="flex flex-col gap-2 text-sm">
                      <span>
                        {NOME_EVENTO[evento.split("-")[1]]} em {nome(Number(evento.split("-")[0]))} às{" "}
                        {new Date(Number(evento.split("-")[2])).toLocaleTimeString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      {/* Aviso falso num lugar fixo (mercadoria que vira "carro", telha que vira
                          "pessoa"): um toque e aquela caixa deixa de ser detectada ali, só para
                          aquele tipo. Desfaz-se no botão "não é pessoa/veículo" da câmera. */}
                      {NAO_E[evento.split("-")[1]] &&
                        (state.ignorado?.evento === evento ? (
                          <span className="text-xs text-muted-foreground" role="status">
                            {state.ignorado.ok
                              ? `Marcado: isso deixa de ser detectado como ${NAO_E[evento.split("-")[1]]} nesse lugar.`
                              : "Não tenho mais a caixa deste aviso. Use o botão “não é pessoa/veículo” abaixo e toque na caixa."}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!state.connected}
                            onClick={() => send({ type: "ignorarEvento", evento })}
                            className="min-h-11 self-start rounded-lg border px-3 font-medium md:min-h-9"
                          >
                            Não é {NAO_E[evento.split("-")[1]]}
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={fechaEvento}
                        className="min-h-11 self-start text-muted-foreground underline md:min-h-8"
                      >
                        fechar foto
                      </button>
                    </figcaption>
                  </figure>
                )}
                <div className="mx-2 flex flex-col gap-2 rounded-lg border p-2.5 text-sm sm:mx-0 md:text-xs">
                  <ZonasBarra
                    channel={camSel}
                    zonas={state.zonas[camSel]}
                    desligadas={state.zonasDesligadas[camSel] ?? []}
                    editando={editor?.ch === camSel ? editor.tipo : null}
                    ignoradas={state.ignorar[camSel]?.length ?? 0}
                    ignorando={ignorando}
                    onIgnorando={(v) => {
                      setIgnorando(v);
                      if (v) setEditor(null);
                    }}
                    conectado={state.connected}
                    onEditar={(tipo) => {
                      setIgnorando(false);
                      editaZona(camSel, tipo);
                    }}
                    send={send}
                  />
                  {ignorando && (
                    <p className="text-muted-foreground">
                      <strong className="text-foreground">Toque na caixa</strong> que não é pessoa nem veículo
                      (telha, prateleira, placa): ela deixa de ser detectada naquele lugar, sem custo. Toque numa
                      caixa <strong className="text-foreground">cinza</strong> para voltar a detectar ali.
                      {!detectar.has(camSel) && (
                        <span className="text-[color:var(--color-warn)]"> Esta câmera está sem detecção.</span>
                      )}
                    </p>
                  )}
                  {editor?.ch === camSel && (
                    <>
                      <p className="text-muted-foreground">
                        Toque na imagem para marcar os cantos (mín. 3) · toque perto de uma reta para criar um canto
                        nela · <strong className="text-foreground">arraste</strong> um ponto para ajustar ·{" "}
                        <strong className="text-foreground">toque</strong> num ponto para tirá-lo. (
                        {editor.pontos.length} ponto{editor.pontos.length === 1 ? "" : "s"}) Vale quando{" "}
                        <strong className="text-foreground">qualquer parte</strong> da pessoa (ou do cachorro) encosta na área.
                        {!detectar.has(camSel) && (
                          <span className="text-[color:var(--color-warn)]">
                            {" "}
                            Esta câmera está sem detecção: ligue-a em Ajustes para a zona funcionar.
                          </span>
                        )}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={editor.pontos.length < 3 || !state.connected}
                          onClick={() => {
                            send({ type: "zonaSalvar", channel: camSel, zona: editor.tipo, pontos: editor.pontos });
                            setEditor(null);
                          }}
                          className="min-h-11 rounded-lg bg-[color:var(--color-ok)] px-5 font-semibold text-black disabled:opacity-40 md:min-h-8"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          disabled={!editor.pontos.length}
                          onClick={() => setEditor({ ...editor, pontos: editor.pontos.slice(0, -1) })}
                          className="min-h-11 rounded-lg border px-4 disabled:opacity-40 md:min-h-8"
                        >
                          desfazer
                        </button>
                        {zonaSalva(camSel, editor.tipo).length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              send({ type: "zonaSalvar", channel: camSel, zona: editor.tipo, pontos: null });
                              setEditor(null);
                            }}
                            className="min-h-11 rounded-lg border border-[color:var(--color-danger)] px-4 text-[color:var(--color-danger)] md:min-h-8"
                          >
                            apagar zona
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditor(null)}
                          className="min-h-11 px-3 text-muted-foreground md:min-h-8"
                        >
                          cancelar
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </main>
            )}
          </>
        )}

        {aba === "alarme" && state.alarmeDisponivel && (
          <main className="mx-auto max-w-xl p-3 sm:p-4">
            <AlarmeControle
              variante="pagina"
              alarme={state.alarme}
              agenda={state.agenda}
              conectado={state.connected}
              send={send}
            />
          </main>
        )}

        {aba === "avisos" && (
          <main className="mx-auto max-w-xl p-3 sm:p-4">
            {ajustesSuspensos && (
              <p role="status" className="mb-3 rounded-lg border border-[color:var(--color-danger)] p-3 text-sm">
                Ajustes suspensos pela licença: o que já está configurado continua funcionando, mas não dá para mudar
                (ligar uma zona e o alarme continuam liberados). {state.licenca?.contato && `Para regularizar: ${state.licenca.contato}.`}
              </p>
            )}
            <Suspense fallback={null}>
            <AvisosControle
              avisos={state.avisos}
              cameras={channels}
              zonas={state.zonas}
              desligadas={state.zonasDesligadas}
              comAnimais={state.comAnimais}
              nome={nome}
              conectado={state.connected}
              comAlarme={state.alarmeDisponivel}
              send={send}
            />
            </Suspense>
          </main>
        )}

        {aba === "ajustes" && (
          <main className="mx-auto max-w-xl p-3 sm:p-4">
            {ajustesSuspensos && (
              <p role="status" className="mb-3 rounded-lg border border-[color:var(--color-danger)] p-3 text-sm">
                Ajustes suspensos pela licença: o que já está configurado continua funcionando, mas não dá para mudar
                (ligar uma zona e o alarme continuam liberados). {state.licenca?.contato && `Para regularizar: ${state.licenca.contato}.`}
              </p>
            )}
            <Suspense fallback={null}>
            <Ajustes
              cameras={channels}
              nome={nome}
              modo={state.modo}
              hibridoDisponivel={state.hibridoDisponivel}
              temModelo={Boolean(state.model)}
              ativos={ativos}
              detectar={detectar}
              maxDeteccoes={state.maxDeteccoes}
              teto={state.teto ? { ...state.teto, onTeto: (modo) => send({ type: "tetoDeteccao", modo }) } : undefined}
              vaiSair={vaiSair}
              grupos={get}
              conectado={state.connected}
              onModo={setModo}
              onDetectar={setDetectar}
              onGrupo={setChannel}
              onTodos={(group, enabled) => send({ type: "toggle", group, enabled })}
              comAnimais={state.comAnimais}
              fps={
                state.fps
                  ? {
                      ...state.fps,
                      onModo: (modo) => send({ type: "fpsVivo", modo }),
                      onRes: (res) => send({ type: "fpsVivo", res }),
                    }
                  : undefined
              }
              recursos={
                state.recursos
                  ? {
                      ...state.recursos,
                      onModo: (modo) => send({ type: "recursosModo", modo }),
                      onPreset: (preset) => send({ type: "recursosModo", preset }),
                      onAlvo: (alvo) => send({ type: "recursosModo", alvo }),
                    }
                  : undefined
              }
              video={
                state.h264Disponivel
                  ? { modo: modoVideo, emUso: economico, porRede, decodifica: decodifica && !semH264, onModo: trocaModoVideo }
                  : undefined
              }
              rede={
                state.rede
                  ? {
                      ...state.rede,
                      onModo: (modo) => send({ type: "redeModo", modo }),
                      onSondar: () => send({ type: "redeModo", sondar: true }),
                    }
                  : undefined
              }
              busca={
                state.comBusca.length
                  ? {
                      cameras: state.comBusca,
                      faixa: state.buscaFaixa,
                      estados: state.busca,
                      auto: state.buscaAuto,
                      onBuscar: (ch) => send({ type: "buscarCamera", channel: ch }),
                      onAuto: (ligado) => send({ type: "buscaAuto", ligado }),
                    }
                  : undefined
              }
            />
              {state.licenca && state.licenca.estado !== "desligada" && (
                <LicencaPainel licenca={state.licenca} conectado={state.connected} onVerificar={() => send({ type: "licencaVerificar" })} />
              )}
            </Suspense>
          </main>
        )}
      </div>

      {/* Celular: seções embaixo, ao alcance do polegar, acima da barra do sistema. */}
      <nav
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
        aria-label="Seções"
      >
        <div className="flex">
          {abas.map(({ id, texto, Icone }) => (
            <button
              key={id}
              type="button"
              aria-current={aba === id ? "page" : undefined}
              onClick={() => setAba(id)}
              className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] ${
                aba === id ? "font-semibold text-[color:var(--color-ok)]" : "text-muted-foreground"
              }`}
            >
              <Icone className="h-5 w-5" aria-hidden />
              {texto}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
