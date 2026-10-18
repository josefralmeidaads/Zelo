import { aspectoDoQuadro } from "@/lib/quadro";
import type { Box, BuscaMsg, Ponto } from "@zelo/protocol";
import { Loader2, Lock, Maximize2, Search, VideoOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Agenda, Compasso } from "@/lib/compasso";
import { type Camadas, desenha } from "@/lib/desenho";
import type { ChannelView, QuadroAoVivo } from "@/lib/useZeloSocket";
import { andaCaixas, DecodificadorH264 } from "@/lib/video";
import * as diag from "@/lib/diag";

// O cartão só existe com o ao vivo pedido: "parado" (ou fase ainda não dita) é o vídeo abrindo,
// não câmera parada — até 15/10 ele dizia "Parado" na 1ª abertura do painel no PC.
const PHASE_LABEL: Record<string, string> = {
  conectando: "Conectando…",
  autenticando: "Autenticando…",
  streaming: "",
  erro: "Sem sinal",
  parado: "Abrindo…",
};

// Busca da câmera que mudou de endereço (só câmeras com ZELO_BUSCA_<n>).
function textoBusca(b: BuscaMsg): string {
  switch (b.estado) {
    case "procurando":
      return "Procurando a câmera na rede dela…";
    case "achou":
      return `Achei a câmera em ${b.endereco}. Reconectando…`;
    case "igual":
      return "A câmera responde no endereço de sempre.";
    case "varias":
      return "Achei mais de uma câmera igual; não troquei o endereço.";
    case "nao_achou":
      return "Não achei a câmera. Confira se ela e a ponte da rede estão ligadas.";
    default:
      return "A busca falhou.";
  }
}

interface Props {
  channel: number;
  nome: string;
  view: ChannelView | undefined;
  pessoas: boolean;
  veiculos: boolean;
  detectando: boolean; // câmera escolhida para detecção (máx. 4)
  maxDeteccoes: number; // teto de câmeras com detecção (do gateway)
  // true: só o vídeo; "celular": só o vídeo no celular, com métricas e chaves no PC.
  // "celular": chaves só em tela larga; "grade": legenda sim, chaves não (7+ câmeras: as 9
  // cabem numa tela de notebook; as chaves continuam em Ajustes); true: nem legenda
  compacto?: boolean | "celular" | "grade";
  denso?: boolean; // duas por linha no celular: rótulo menor
  onAbrir?: () => void; // na grade: abre esta câmera sozinha
  assinar: (channel: number, cb: (q: QuadroAoVivo) => void) => () => void;
  onToggle: (group: "pessoas" | "veiculos", enabled: boolean) => void;
  camadas?: Camadas; // zonas desenhadas e, na edição, os pontos marcados
  // Edição de zona: tocar no vazio acrescenta ponto; arrastar um ponto o move; tocar num
  // ponto (sem arrastar) o tira. Devolve a lista inteira de pontos.
  onPontos?: (pontos: Ponto[]) => void;
  // "Isto não é pessoa": tocar numa caixa detectada passa a ignorá-la ali; tocar numa
  // caixa ignorada (cinza) volta a detectar. Só existe enquanto o modo está ligado.
  onIgnorar?: (acao: { caixa?: number[]; indice?: number }) => void;
  // Ao vivo econômico: este aparelho não conseguiu decodificar o H.264 (volta ao JPEG).
  onSemH264?: () => void;
  // Câmera com busca de endereço: o botão aparece quando ela está sem sinal.
  onBuscar?: () => void;
  busca?: BuscaMsg;
}

/** Toque na tela -> ponto normalizado da imagem (o canvas usa object-contain). */
/** Posição em que o ponto entra: no lado (inclusive o que fecha a forma) que menos cresce. */
function ondeEntra(pontos: Ponto[], p: Ponto, aspecto: number): number {
  if (pontos.length < 3) return pontos.length;
  const d = (a: Ponto, b: Ponto) => Math.hypot((a[0] - b[0]) * aspecto, a[1] - b[1]);
  let melhor = pontos.length;
  let custo = Infinity;
  pontos.forEach((a, i) => {
    const b = pontos[(i + 1) % pontos.length]!;
    const c = d(a, p) + d(p, b) - d(a, b);
    if (c < custo) {
      custo = c;
      melhor = i + 1;
    }
  });
  return melhor;
}

function pontoDaImagem(canvas: HTMLCanvasElement, x: number, y: number): Ponto | null {
  const r = canvas.getBoundingClientRect();
  const escala = Math.min(r.width / canvas.width, r.height / canvas.height);
  const dw = canvas.width * escala;
  const dh = canvas.height * escala;
  const px = (x - r.left - (r.width - dw) / 2) / dw;
  const py = (y - r.top - (r.height - dh) / 2) / dh;
  if (px < 0 || px > 1 || py < 0 || py > 1) return null;
  return [px, py];
}

/** Vídeo ao vivo de uma câmera (só existe enquanto alguém a está vendo). */
export function CameraTile({
  channel,
  nome,
  view,
  pessoas,
  veiculos,
  detectando,
  maxDeteccoes,
  compacto = false,
  denso = false,
  onAbrir,
  assinar,
  onToggle,
  camadas,
  onPontos,
  onIgnorar,
  onSemH264,
  onBuscar,
  busca,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [temQuadro, setTemQuadro] = useState(false);
  // Proporção do quadro (o substream é 352×240, não 16:9). No celular a área do vídeo usa
  // essa proporção e a imagem ocupa a largura toda, sem faixas pretas dos lados. Antes do
  // primeiro quadro vale a da última foto (mesmo stream), para a tela não pular.
  const [dim, setDim] = useState<[number, number] | null>(null);
  const [lw, lh] = dim ?? (view?.snapshot ? [view.snapshot.width, view.snapshot.height] : [0, 0]);
  const { aspecto, alta } = aspectoDoQuadro(lw, lh);
  // Zonas lidas no laço de pintura sem refazer a assinatura dos quadros.
  const camadasRef = useRef(camadas);
  camadasRef.current = camadas;
  // Último quadro (para redesenhar na hora ao marcar um ponto, sem esperar o próximo).
  const ultimo = useRef<{ bmp: ImageBitmap | VideoFrame; boxes: Box[] } | null>(null);
  const semH264 = useRef(onSemH264);
  semH264.current = onSemH264;

  // Arraste de ponto em andamento: índice, se andou, onde começou e se o ponto acabou de nascer
  // (ponto novo não some ao soltar sem arrastar).
  const arraste = useRef<{ i: number; andou: boolean; x: number; y: number; novo: boolean } | null>(null);
  const pontos = camadas?.edicao?.pontos ?? [];

  const pontoPerto = (canvas: HTMLCanvasElement, x: number, y: number): number => {
    const r = canvas.getBoundingClientRect();
    const escala = Math.min(r.width / canvas.width, r.height / canvas.height);
    const dw = canvas.width * escala;
    const dh = canvas.height * escala;
    const ox = r.left + (r.width - dw) / 2;
    const oy = r.top + (r.height - dh) / 2;
    let melhor = -1;
    let dist = 24; // px na tela: alvo de dedo
    pontos.forEach(([px, py], i) => {
      const d = Math.hypot(ox + px * dw - x, oy + py * dh - y);
      if (d < dist) {
        dist = d;
        melhor = i;
      }
    });
    return melhor;
  };

  useEffect(() => {
    const u = ultimo.current;
    if (u && canvasRef.current) desenha(canvasRef.current, u.bmp, u.boxes, camadas);
  }, [camadas]);

  // Quadros chegam fora do React: o JPEG é decodificado fora da thread principal
  // (createImageBitmap), o H.264 pelo WebCodecs, e cada quadro é pintado direto no canvas no
  // compasso do relógio da câmera (lib/compasso.ts: pela rede eles chegam aos pares).
  useEffect(() => {
    let vivo = true;
    let primeiro = true;
    let decodificando = 0;
    setTemQuadro(false);
    const compasso = new Compasso(channel);

    type Pronto = { bmp: ImageBitmap | VideoFrame; boxes: Box[] };
    // Ordem das cópias do último quadro: a cópia que termina depois de outra mais nova já ter
    // entrado é jogada fora (senão o quadro guardado andaria para trás).
    let seqUltimo = 0;
    const pinta = ({ bmp, boxes }: Pronto) => {
      if (!vivo) return bmp.close();
      if (canvasRef.current) desenha(canvasRef.current, bmp, boxes, camadasRef.current);
      diag.pintou(channel);
      if (primeiro) {
        primeiro = false;
        setTemQuadro(true);
        setDim(bmp instanceof ImageBitmap ? [bmp.width, bmp.height] : [bmp.displayWidth, bmp.displayHeight]);
      }
      const meu = ++seqUltimo;
      if (bmp instanceof ImageBitmap) {
        ultimo.current?.bmp.close();
        ultimo.current = { bmp, boxes };
        return;
      }
      // Econômico (18/10): este é um quadro do decodificador, e ele tem poucos quadros de saída
      // — segurar um como "último quadro" tira um do rodízio e trava a decodificação (medido na
      // linha de base: travadas de pintura 7 e 12 no econômico contra 0 e 3 no normal). Guarda
      // uma cópia (~0,1 ms em 352×240) e devolve o quadro ao decodificador na hora.
      createImageBitmap(bmp)
        .then((copia) => {
          if (!vivo || meu !== seqUltimo) return copia.close();
          ultimo.current?.bmp.close();
          ultimo.current = { bmp: copia, boxes };
        })
        .catch(() => {
          /* sem cópia: o último quadro continua o anterior */
        })
        .finally(() => bmp.close());
    };
    const agenda = new Agenda<Pronto>(pinta, (p) => p.bmp.close());

    const jpeg = (q: QuadroAoVivo) => {
      const em = compasso.quando(q.header.pts, performance.now());
      // Muitos decodificando ao mesmo tempo = aparelho atrasado: este fica de fora (último vence).
      if (decodificando >= 4) return;
      decodificando++;
      const h = q.header as { boxes?: Box[]; ts?: number; bts?: number };
      const boxes = andaCaixas(h.boxes ?? [], h.bts && h.ts ? h.ts - h.bts : 0);
      createImageBitmap(new Blob([q.jpeg as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }))
        .then((bmp) => (vivo ? agenda.poe({ bmp, boxes }, em) : bmp.close()))
        .catch(() => {
          /* quadro corrompido: espera o próximo */
        })
        .finally(() => decodificando--);
    };

    // Ao vivo econômico: o pacote H.264 do DVR é decodificado aqui e o quadro pintado como
    // os outros (mesmas caixas, mesmas zonas). Só existe quando chega pacote de vídeo.
    let h264: DecodificadorH264 | null = null;
    const pintaVideo = (quadro: VideoFrame, boxes: Box[], pts?: number) => {
      if (!vivo) return quadro.close();
      const agora = performance.now();
      const em = compasso.quando(pts, agora);
      if (em <= agora + 1) return agenda.poe({ bmp: quadro, boxes }, em);
      // Vai esperar a vez: copia para um ImageBitmap e devolve já o quadro ao decodificador (ele
      // tem poucos quadros de saída; segurá-los travaria a decodificação). 352×240: ~0,1 ms.
      createImageBitmap(quadro)
        .then((bmp) => (vivo ? agenda.poe({ bmp, boxes }, em) : bmp.close()))
        .catch(() => {
          /* sem cópia: perde este quadro */
        })
        .finally(() => quadro.close());
    };

    diag.abre(channel);
    const cancela = assinar(channel, (q) => {
      diag.chegou(channel);
      if (q.header.type === "video") {
        h264 ??= new DecodificadorH264(pintaVideo, () => semH264.current?.());
        h264.pacote(q.header, q.jpeg);
      } else jpeg(q);
    });
    return () => {
      vivo = false;
      cancela();
      diag.fecha(channel);
      agenda.fecha();
      h264?.fecha();
      ultimo.current?.bmp.close();
      ultimo.current = null;
    };
  }, [channel, assinar]);

  const streaming = view?.phase === "streaming" && temQuadro;
  const stats = view?.stats;

  return (
    <div
      className={`flex flex-col overflow-hidden border-y bg-card sm:rounded-lg sm:border ${onAbrir ? "rounded-lg border" : ""} ${
        alta ? "row-span-2" : ""
      }`}
    >
      {/* área de vídeo: proporção das Intelbras, salvo câmera de duas lentes (lib/quadro.ts) */}
      <div className="relative bg-black" style={{ aspectRatio: aspecto }}>
        <canvas
          ref={canvasRef}
          className={`h-full w-full object-contain ${
            onPontos ? "cursor-crosshair touch-none" : onIgnorar ? "cursor-pointer" : ""
          }`}
          onClick={
            onIgnorar
              ? (e) => {
                  const c = canvasRef.current;
                  const p = c && pontoDaImagem(c, e.clientX, e.clientY);
                  if (!p) return;
                  const dentro = ([x, y, w, h]: number[]) =>
                    p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + h;
                  // primeiro as já ignoradas (desmarcar); senão, a menor caixa detectada no toque
                  const i = (camadas?.ignoradas ?? []).findIndex(dentro);
                  if (i >= 0) return onIgnorar({ indice: i });
                  const alvo = (ultimo.current?.boxes ?? [])
                    .filter((b) => dentro([b.x, b.y, b.w, b.h]))
                    .sort((a, b) => a.w * a.h - b.w * b.h)[0];
                  if (alvo) onIgnorar({ caixa: [alvo.x, alvo.y, alvo.w, alvo.h] });
                }
              : undefined
          }
          onPointerDown={
            onPontos
              ? (e) => {
                  const c = canvasRef.current;
                  if (!c) return;
                  const i = pontoPerto(c, e.clientX, e.clientY);
                  if (i >= 0) {
                    arraste.current = { i, andou: false, x: e.clientX, y: e.clientY, novo: false };
                    c.setPointerCapture(e.pointerId);
                    return;
                  }
                  const p = pontoDaImagem(c, e.clientX, e.clientY);
                  if (!p || pontos.length >= 24) return;
                  // Entra na reta mais próxima: marcar em volta fecha a forma em ordem, e um
                  // ponto no meio de um lado vira um canto novo daquele lado (sem cruzar retas).
                  const k = ondeEntra(pontos, p, c.width / c.height);
                  onPontos([...pontos.slice(0, k), p, ...pontos.slice(k)]);
                  // Segurar e arrastar ajusta o ponto recém-criado.
                  arraste.current = { i: k, andou: false, x: e.clientX, y: e.clientY, novo: true };
                  c.setPointerCapture(e.pointerId);
                }
              : undefined
          }
          onPointerMove={
            onPontos
              ? (e) => {
                  const a = arraste.current;
                  const c = canvasRef.current;
                  if (!a || !c) return;
                  if (!a.andou && Math.hypot(e.clientX - a.x, e.clientY - a.y) < 6) return;
                  a.andou = true;
                  const p = pontoDaImagem(c, e.clientX, e.clientY);
                  if (p) onPontos(pontos.map((q, k) => (k === a.i ? p : q)));
                }
              : undefined
          }
          onPointerUp={
            onPontos
              ? () => {
                  const a = arraste.current;
                  arraste.current = null;
                  if (a && !a.andou && !a.novo) onPontos(pontos.filter((_, k) => k !== a.i)); // toque = tira
                }
              : undefined
          }
        />
        {!streaming && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center" role="status">
            {/* Fundo escuro próprio: sobre uma foto ou o último quadro o aviso sumia. */}
            <div className="flex max-w-[85%] flex-col items-center gap-1.5 rounded-xl bg-black/80 px-5 py-3 text-white">
              {view?.phase === "erro" ? (
                <VideoOff className="h-8 w-8 text-[color:var(--color-danger)]" aria-hidden />
              ) : (
                <Loader2 className="h-8 w-8 animate-spin" aria-hidden />
              )}
              <span className="text-sm font-medium">{PHASE_LABEL[view?.phase ?? "parado"] || "Abrindo…"}</span>
              {view?.detail && view.phase === "erro" && (
                <span className="max-w-full truncate text-xs text-white/70">{view.detail}</span>
              )}
              {onBuscar && busca && (
                <span className="text-center text-xs text-white/85" aria-live="polite">
                  {textoBusca(busca)}
                </span>
              )}
              {onBuscar && view?.phase === "erro" && (
                <button
                  type="button"
                  onClick={onBuscar}
                  disabled={busca?.estado === "procurando"}
                  className="pointer-events-auto mt-1 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-white/15 px-4 text-sm font-medium text-white hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-60"
                >
                  {busca?.estado === "procurando" ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Search className="h-4 w-4" aria-hidden />
                  )}
                  Procurar câmera
                </button>
              )}
            </div>
          </div>
        )}
        <span
          className={`absolute left-1.5 top-1.5 max-w-[70%] truncate rounded bg-black/65 px-2 py-0.5 font-medium text-white ${
            denso ? "text-[11px] sm:text-xs" : "text-xs"
          }`}
        >
          {nome}
        </span>
        {onAbrir && (
          <button
            type="button"
            onClick={onAbrir}
            aria-label={`Abrir ${nome} sozinha`}
            className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-white"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded bg-black/65">
              <Maximize2 className="h-4 w-4" aria-hidden />
            </span>
          </button>
        )}
      </div>

      {/* legenda / métricas */}
      {/* legenda: o que esta câmera está fazendo agora (pedido do usuário: sempre à vista,
          também no celular). Com duas por linha no celular, só o essencial. */}
      {compacto !== true && (
        <div
          className={`flex items-center justify-between gap-2 border-t text-muted-foreground ${
            denso ? "px-2 py-1 text-[10px] sm:px-3 sm:py-2 sm:text-[11px]" : "px-3 py-2 text-[11px]"
          }`}
        >
          <div className="flex flex-wrap gap-x-3 gap-y-0.5">
            {stats ? (
              <>
                <Metric label={`${stats.width}×${stats.height}`} className={denso ? "hidden sm:inline" : ""} />
                <Metric label={`${stats.fps} fps`} />
                <Metric label={stats.codec.toUpperCase()} className={denso ? "hidden sm:inline" : ""} />
                <Metric label={`dec ${stats.decodeMs}ms`} className={denso ? "hidden sm:inline" : ""} />
                <Metric label={`enc ${stats.encodeMs}ms`} className={denso ? "hidden sm:inline" : ""} />
                <Metric label={`inf ${stats.inferMs}ms`} />
                <Metric label={`${stats.detectFps} det/s`} />
                {/* "yolo26s_int8" -> "26s int8": cabe na legenda e mostra a troca dia/noite */}
                <Metric label={stats.model.replace(/^yolo/, "").replace(/_/g, " ")} />
                <Metric label={stats.device} highlight />
              </>
            ) : (
              <span className="opacity-50">—</span>
            )}
          </div>
        </div>
      )}

      {/* chaves de detecção; sem detecção nesta câmera: travadas (cinza, cadeado) */}
      {compacto === true ? null : detectando ? (
        <div
          className={`items-center justify-end gap-5 border-t px-3 py-1 text-sm md:text-xs ${
            compacto === "celular" ? "hidden lg:flex" : compacto === "grade" ? "hidden" : "flex"
          }`}
        >
          <label className="flex min-h-11 items-center gap-2 md:min-h-8">
            <span className="text-[color:var(--color-ok)]">Pessoas</span>
            <Switch
              checked={pessoas}
              onCheckedChange={(v) => onToggle("pessoas", v)}
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 md:min-h-8">
            <span>Veículos</span>
            <Switch
              checked={veiculos}
              onCheckedChange={(v) => onToggle("veiculos", v)}
            />
          </label>
        </div>
      ) : (
        <div className={compacto === "celular" ? "hidden lg:block" : compacto === "grade" ? "hidden" : ""}>
          <Travada max={maxDeteccoes} />
        </div>
      )}
    </div>
  );
}

/** Chaves cinza com cadeado; o toque só explica o porquê (sem timer quando parado). */
function Travada({ max }: { max: number }) {
  const [aviso, setAviso] = useState(false);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(false), 4000);
    return () => clearTimeout(t);
  }, [aviso]);
  const pilula = (
    <span aria-hidden className="inline-flex h-5 w-9 items-center rounded-full bg-muted opacity-60">
      <span className="ml-0.5 block h-4 w-4 rounded-full bg-muted-foreground/60" />
    </span>
  );
  return (
    <div className="border-t px-3 py-2 text-xs">
      <button
        type="button"
        onClick={() => setAviso(true)}
        aria-disabled
        title={`Sem detecção nesta câmera (máximo de ${max} ao mesmo tempo)`}
        className="ml-auto flex cursor-not-allowed items-center gap-3 text-muted-foreground"
      >
        <Lock className="h-3.5 w-3.5" aria-hidden />
        <span className="flex items-center gap-2">Pessoas {pilula}</span>
        <span className="flex items-center gap-2">Veículos {pilula}</span>
      </button>
      {aviso && (
        <p role="status" className="mt-1 text-right text-[color:var(--color-warn)]">
          Só {max} câmeras podem detectar ao mesmo tempo.
        </p>
      )}
    </div>
  );
}

function Metric({ label, highlight, className = "" }: { label: string; highlight?: boolean; className?: string }) {
  return <span className={`${highlight ? "font-semibold text-foreground" : ""} ${className}`}>{label}</span>;
}
