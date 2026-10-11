import type { DetectGroup, ModoModelo, Ponto, TipoZona } from "@zelo/protocol";
import { ArrowLeft, ChevronUp, Shield, SlidersHorizontal, Wifi, WifiOff } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AlarmeControle } from "@/components/AlarmeControle";
import { AlertaBanner } from "@/components/AlertaBanner";
import { AvisosControle } from "@/components/AvisosControle";
import { CameraTile } from "@/components/CameraTile";
import { SnapshotCard } from "@/components/SnapshotCard";
import { Switch } from "@/components/ui/switch";
import { ZonasBarra } from "@/components/ZonasBarra";
import { destravaSom } from "@/lib/som";
import { useZeloSocket } from "@/lib/useZeloSocket";

/**
 * inicio = câmeras fechadas, cada uma com o último quadro: zero vídeo ao vivo.
 * camera = uma câmera ao vivo por vez.
 * todas  = todas ao vivo (a detecção continua só nas escolhidas, máx. 4).
 */
type Vista = "inicio" | "camera" | "todas";

// Abrir direto numa visão pelo endereço (atalhos e medições):
// ?vista=todas  |  ?vista=camera&cam=2
const params = new URLSearchParams(location.search);
const vistaInicial: Vista =
  params.get("vista") === "todas" ? "todas" : params.get("vista") === "camera" ? "camera" : "inicio";
const camInicial = Math.max(1, Number(params.get("cam")) || 1);
// Aberto por um aviso: ?vista=camera&cam=1&evento=<câmera>-<epoch ms> mostra a foto dele.
const eventoInicial = /^\d{1,2}-[pvic]-\d{10,14}$/.test(params.get("evento") ?? "") ? params.get("evento") : null;
const NOME_EVENTO: Record<string, string> = { p: "Pessoa", v: "Veículo", i: "Invasão", c: "Campainha" };

// Controles visíveis ou ocultos (só vídeo): escolha guardada por aparelho. Sem escolha,
// celular começa oculto (tela pequena) e PC visível. localStorage pode faltar (aba privada).
const CHAVE_CONTROLES = "zelo.controles";
function controlesIniciais(): boolean {
  try {
    const salvo = localStorage.getItem(CHAVE_CONTROLES);
    if (salvo) return salvo === "visiveis";
  } catch {
    /* sem armazenamento: usa o padrão */
  }
  return window.innerWidth >= 640;
}

/** Botões lado a lado, um ativo (seletor de modelo e de visão). */
function Segmentado<T extends string>({
  opcoes,
  valor,
  onChange,
  rotulo,
}: {
  opcoes: readonly { valor: T; texto: string; dica: string; desabilitado?: boolean }[];
  valor: T;
  onChange: (v: T) => void;
  rotulo: string;
}) {
  return (
    <div className="flex items-center rounded-md border p-0.5 text-xs" role="radiogroup" aria-label={rotulo}>
      {opcoes.map((o) => {
        const ativo = valor === o.valor;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={ativo}
            disabled={o.desabilitado}
            onClick={() => !ativo && onChange(o.valor)}
            title={o.dica}
            className={`rounded px-2.5 py-1 transition-colors disabled:opacity-40 ${
              ativo
                ? "bg-[color:var(--color-ok)] font-semibold text-black"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {o.texto}
          </button>
        );
      })}
    </div>
  );
}

export function App() {
  const { state, send, assinarQuadros } = useZeloSocket();
  const [vista, setVista] = useState<Vista>(vistaInicial);
  const [camSel, setCamSel] = useState(camInicial);
  const [evento, setEvento] = useState(eventoInicial);
  const [controles, setControles] = useState(controlesIniciais);
  // Desenho de zona em andamento (na tela de uma câmera).
  const [editor, setEditor] = useState<{ ch: number; tipo: TipoZona; pontos: Ponto[] } | null>(null);
  // Modo "isto não é pessoa" (na tela de uma câmera): tocar numa caixa passa a ignorá-la.
  const [ignorando, setIgnorando] = useState(false);
  const zonaSalva = (ch: number, tipo: TipoZona) => state.zonas[ch]?.[tipo] ?? [];
  const editaZona = (ch: number, tipo: TipoZona) =>
    setEditor({ ch, tipo, pontos: [...zonaSalva(ch, tipo)] });

  // O navegador só libera som dentro de um toque, e o celular volta a suspender o áudio
  // quando o app sai da frente: todo toque religa (uma comparação quando já está ligado).
  // Sem toque nenhum, o alerta mostra "tocar som".
  useEffect(() => {
    const libera = () => destravaSom();
    window.addEventListener("pointerdown", libera, { passive: true });
    window.addEventListener("keydown", libera);
    return () => {
      window.removeEventListener("pointerdown", libera);
      window.removeEventListener("keydown", libera);
    };
  }, []);
  const alternaControles = () => {
    setControles((v) => {
      try {
        localStorage.setItem(CHAVE_CONTROLES, v ? "ocultos" : "visiveis");
      } catch {
        /* sem armazenamento: vale só nesta aba */
      }
      return !v;
    });
  };
  const fechaEvento = () => {
    setEvento(null);
    params.delete("evento");
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  };
  const [visivel, setVisivel] = useState(!document.hidden);

  const channels = useMemo(
    () => Array.from({ length: state.channels }, (_, i) => i + 1),
    [state.channels],
  );
  const detectar = useMemo(() => new Set(state.detectar), [state.detectar]);
  // No teto, ligar mais uma desliga a que está ligada há mais tempo (o gateway decide).
  const vaiSair = detectar.size >= state.maxDeteccoes ? state.detectar[0] : undefined;

  // Janela minimizada/oculta: não pede vídeo nenhum (o Edge congela a página e o
  // vídeo seria só custo de rede e CPU sem ninguém olhando).
  useEffect(() => {
    const onVis = () => setVisivel(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Diz ao gateway quais câmeras este painel vê ao vivo. Reenvia ao reconectar.
  useEffect(() => {
    if (!state.connected) return;
    const lista = !visivel ? [] : vista === "camera" ? [camSel] : vista === "todas" ? channels : [];
    send({ type: "assistir", channels: lista });
  }, [state.connected, visivel, vista, camSel, channels, send]);

  // Pessoas/Veículos vêm do gateway: o mesmo estado em todos os painéis (PC e celular).
  const get = (ch: number) => state.grupos[ch] ?? { pessoas: true, veiculos: true };
  const setChannel = (ch: number, group: DetectGroup, enabled: boolean) =>
    send({ type: "toggle", group, enabled, channel: ch });
  const setAll = (group: DetectGroup, enabled: boolean) => send({ type: "toggle", group, enabled });

  const allOn = (group: DetectGroup) => channels.every((ch) => get(ch)[group]);
  const setModo = (modo: ModoModelo) => send({ type: "modo", modo });
  const nome = (ch: number) => state.nomes[ch] ?? `Canal ${ch}`;
  const setDetectar = (ch: number, enabled: boolean) => send({ type: "detectar", channel: ch, enabled });
  const abrir = (ch: number) => {
    setCamSel(ch);
    setVista("camera");
  };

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
    const lista = [...cont]
      .map(([m, n]) => `${m.replace(/^yolo/, "").replaceAll("_", " ")} ×${n}`)
      .join(" · ");
    return lista && `${lista} · ${device}`;
  }, [state.detectar, state.views]);

  const tile = (ch: number) => (
    <CameraTile
      key={ch}
      channel={ch}
      nome={nome(ch)}
      view={state.views.get(ch)}
      pessoas={get(ch).pessoas}
      veiculos={get(ch).veiculos}
      detectando={detectar.has(ch)}
      maxDeteccoes={state.maxDeteccoes}
      compacto={!controles}
      assinar={assinarQuadros}
      onToggle={(group, enabled) => setChannel(ch, group, enabled)}
      camadas={{
        zonas: state.zonas[ch],
        desligadas: state.zonasDesligadas[ch],
        ignoradas: ignorando && vista === "camera" ? state.ignorar[ch] : undefined,
        edicao: editor?.ch === ch ? { tipo: editor.tipo, pontos: editor.pontos } : null,
      }}
      onPontos={editor?.ch === ch ? (pontos) => setEditor((e) => (e ? { ...e, pontos } : e)) : undefined}
      onIgnorar={
        ignorando && vista === "camera" && !editor
          ? (acao) => send({ type: "ignorarCaixa", channel: ch, ...acao })
          : undefined
      }
    />
  );

  return (
    // Áreas seguras do iPhone (PWA em tela cheia): entalhe na horizontal e barra de baixo.
    <div className="min-h-screen pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <AlertaBanner
        alerta={state.alerta}
        nome={nome}
        onVer={(ch) => {
          setCamSel(ch);
          setVista("camera");
        }}
      />
      <header
        className={`sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-background px-4 pt-[max(0.75rem,env(safe-area-inset-top))] ${
          controles ? "pb-3" : "pb-2"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Shield className="h-5 w-5 text-[color:var(--color-ok)]" />
          <h1 className="text-lg font-semibold tracking-tight">Zelo</h1>
          {/* Botões liga/desliga: clicar no ativo volta às câmeras fechadas. */}
          {(
            [
              ["camera", "Câmera", "Uma câmera ao vivo por vez"],
              [
                "todas",
                "Todas ao vivo",
                `Todas ao vivo; detecção continua só nas escolhidas (máx. ${state.maxDeteccoes})`,
              ],
            ] as const
          ).map(([valor, texto, dica]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={vista === valor}
              title={dica}
              onClick={() => setVista(vista === valor ? "inicio" : valor)}
              className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                vista === valor
                  ? "border-transparent bg-[color:var(--color-ok)] font-semibold text-black"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {texto}
            </button>
          ))}
          {controles && state.model && (
            <Segmentado
              rotulo="Modelo de detecção"
              valor={state.modo}
              onChange={setModo}
              opcoes={[
                { valor: "n", texto: "YOLO26n", dica: "YOLO26n em todas as câmeras (menor custo)" },
                {
                  valor: "hibrido",
                  texto: "Híbrido",
                  desabilitado: !state.hibridoDisponivel,
                  dica: state.hibridoDisponivel
                    ? "26n de dia; 26s só nas câmeras em infravermelho"
                    : "Defina ZELO_MODEL_NOITE no .env para habilitar",
                },
                {
                  valor: "s",
                  texto: "YOLO26s",
                  desabilitado: !state.hibridoDisponivel,
                  dica: state.hibridoDisponivel
                    ? "26s em todas as câmeras, dia e noite: vê pessoas menores e mais longe (mais GPU)"
                    : "Defina ZELO_MODEL_NOITE no .env para habilitar",
                },
                {
                  valor: "auto",
                  texto: "Auto",
                  desabilitado: !state.hibridoDisponivel,
                  dica: state.hibridoDisponivel
                    ? "O sistema escolhe 26n, Híbrido ou 26s pela folga da máquina (GPU, CPU, RAM)"
                    : "Defina ZELO_MODEL_NOITE no .env para habilitar",
                },
              ]}
            />
          )}
          {controles && (
            <span
              className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground"
              title="Câmeras com detecção / máximo · modelo em uso agora"
            >
              detecção {detectar.size}/{state.maxDeteccoes}
              {ativos && ` · ${ativos}`}
            </span>
          )}
        </div>

        {/* Ocultos: só o estado do alarme, para não perder a informação mais importante. */}
        {!controles && state.alarmeDisponivel && state.alarme?.situacao && (
          <span
            className={`rounded px-2 py-0.5 text-xs font-semibold ${
              state.alarme.situacao === "armado"
                ? "bg-[color:var(--color-ok)] text-black"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {state.alarme.situacao === "armado" ? "ARMADO" : "DESARMADO"}
          </span>
        )}

        {controles && state.alarmeDisponivel && (
          <AlarmeControle alarme={state.alarme} agenda={state.agenda} conectado={state.connected} send={send}>
            <AvisosControle
              avisos={state.avisos}
              cameras={channels}
              zonas={state.zonas}
              nome={nome}
              conectado={state.connected}
              send={send}
            />
          </AlarmeControle>
        )}

        <div className="flex items-center gap-5 text-sm">
          {controles && (
            <>
              <label className="flex items-center gap-2">
                <span className="text-[color:var(--color-ok)]">Pessoas</span>
                <Switch checked={allOn("pessoas")} onCheckedChange={(v) => setAll("pessoas", v)} />
              </label>
              <label className="flex items-center gap-2">
                <span>Veículos</span>
                <Switch checked={allOn("veiculos")} onCheckedChange={(v) => setAll("veiculos", v)} />
              </label>
            </>
          )}
          <span
            className="flex items-center gap-1 text-xs"
            title={state.connected ? "Conectado ao gateway" : "Reconectando…"}
          >
            {state.connected ? (
              <Wifi className="h-4 w-4 text-[color:var(--color-ok)]" />
            ) : (
              <WifiOff className="h-4 w-4 text-[color:var(--color-danger)]" />
            )}
          </span>
          <button
            type="button"
            onClick={alternaControles}
            aria-expanded={controles}
            title={controles ? "Ocultar controles (mais espaço para as câmeras)" : "Mostrar controles"}
            className="flex min-h-8 items-center gap-1 rounded-md border px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            {controles ? (
              <ChevronUp className="h-4 w-4" aria-hidden />
            ) : (
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
            )}
            {controles ? "ocultar" : "controles"}
          </button>
        </div>
      </header>

      {vista === "inicio" && (
        <main className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
          {channels.map((ch) => (
            <SnapshotCard
              key={ch}
              channel={ch}
              nome={nome(ch)}
              view={state.views.get(ch)}
              detectando={detectar.has(ch)}
              vaiSair={vaiSair}
              maxDeteccoes={state.maxDeteccoes}
              compacto={!controles}
              pessoas={get(ch).pessoas}
              veiculos={get(ch).veiculos}
              onDetectar={(v) => setDetectar(ch, v)}
              onToggle={(group, enabled) => setChannel(ch, group, enabled)}
              onAbrir={() => abrir(ch)}
            />
          ))}
        </main>
      )}

      {vista === "camera" && (
        <main className="mx-auto flex max-w-5xl flex-col gap-3 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setVista("inicio")}
              className="flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Voltar
            </button>
            <Segmentado
              rotulo="Câmera"
              valor={String(camSel)}
              onChange={(v) => setCamSel(Number(v))}
              opcoes={channels.map((ch) => ({
                valor: String(ch),
                texto: nome(ch),
                dica: detectar.has(ch) ? "Com detecção" : "Sem detecção",
              }))}
            />
          </div>
          <div className="flex flex-col gap-2 rounded-md border p-2 text-xs">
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
                (telha, prateleira, placa): ela deixa de ser detectada naquele lugar, sem custo.{" "}
                Toque numa caixa <strong className="text-foreground">cinza</strong> para voltar a detectar ali.
                {!detectar.has(camSel) && (
                  <span className="text-[color:var(--color-warn)]"> Esta câmera está sem detecção.</span>
                )}
              </p>
            )}
            {editor?.ch === camSel && (
              <>
                <p className="text-muted-foreground">
                  Toque na imagem para marcar os cantos (ligados por retas; mín. 3) · toque perto de uma
                  reta para criar um canto nela · <strong>arraste</strong> um ponto para ajustar ·{" "}
                  <strong>toque</strong> num ponto para tirá-lo.
                  {" "}({editor.pontos.length} ponto{editor.pontos.length === 1 ? "" : "s"}) Vale quando os{" "}
                  <strong>pés</strong> da pessoa entram na área.
                  {!detectar.has(camSel) && (
                    <span className="text-[color:var(--color-warn)]"> Esta câmera está sem detecção: ligue-a para a zona funcionar.</span>
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!editor.pontos.length}
                    onClick={() => setEditor({ ...editor, pontos: editor.pontos.slice(0, -1) })}
                    className="min-h-8 rounded border px-3 disabled:opacity-40"
                  >
                    desfazer
                  </button>
                  <button
                    type="button"
                    disabled={editor.pontos.length < 3 || !state.connected}
                    onClick={() => {
                      send({ type: "zonaSalvar", channel: camSel, zona: editor.tipo, pontos: editor.pontos });
                      setEditor(null);
                    }}
                    className="min-h-8 rounded bg-[color:var(--color-ok)] px-4 font-semibold text-black disabled:opacity-40"
                  >
                    Salvar
                  </button>
                  {zonaSalva(camSel, editor.tipo).length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        send({ type: "zonaSalvar", channel: camSel, zona: editor.tipo, pontos: null });
                        setEditor(null);
                      }}
                      className="min-h-8 rounded border border-[color:var(--color-danger)] px-3 text-[color:var(--color-danger)]"
                    >
                      apagar zona
                    </button>
                  )}
                  <button type="button" onClick={() => setEditor(null)} className="min-h-8 px-2 text-muted-foreground">
                    cancelar
                  </button>
                </div>
              </>
            )}
          </div>
          {evento && (
            <figure className="flex items-start gap-3 rounded-md border p-2">
              <img
                src={`/eventos/${evento}.jpg`}
                alt="Foto do aviso"
                decoding="async"
                onError={(e) => {
                  e.currentTarget.hidden = true;
                }}
                className="max-h-48 w-auto rounded"
              />
              <figcaption className="flex flex-col gap-2 text-xs">
                <span>
                  {NOME_EVENTO[evento.split("-")[1]]} em {nome(Number(evento.split("-")[0]))} às{" "}
                  {new Date(Number(evento.split("-")[2])).toLocaleTimeString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <button type="button" onClick={fechaEvento} className="self-start text-muted-foreground underline">
                  fechar foto
                </button>
              </figcaption>
            </figure>
          )}
          {tile(camSel)}
        </main>
      )}

      {vista === "todas" && (
        <main className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">{channels.map(tile)}</main>
      )}
    </div>
  );
}
