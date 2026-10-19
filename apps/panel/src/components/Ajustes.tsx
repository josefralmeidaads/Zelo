import type {
  AlvoEcon,
  DetectGroup,
  FpsVivo,
  GruposCanal,
  ModoModelo,
  ModoRecursos,
  PresetEcon,
  RecursosEstado,
  ResVivo,
  TetoEstado,
  TetoModo,
  VideoNormal,
} from "@zelo/protocol";
import { Switch } from "@/components/ui/switch";
import type { ModoVideo } from "@/lib/video";

interface Props {
  cameras: number[];
  nome: (ch: number) => string;
  modo: ModoModelo;
  hibridoDisponivel: boolean;
  temModelo: boolean;
  ativos: string; // modelo em uso agora ("26s int8 640x384 ×4 · GPU")
  detectar: Set<number>;
  maxDeteccoes: number;
  teto?: TetoEstado & { onTeto: (m: TetoModo) => void }; // quantas detectam ao mesmo tempo
  vaiSair: number | undefined; // câmera que perde a detecção se outra ligar (teto atingido)
  grupos: (ch: number) => GruposCanal;
  conectado: boolean;
  onModo: (m: ModoModelo) => void;
  onDetectar: (ch: number, v: boolean) => void;
  onGrupo: (ch: number, g: DetectGroup, v: boolean) => void;
  onTodos: (g: DetectGroup, v: boolean) => void;
  // Vídeo ao vivo neste aparelho (ausente = o gateway não oferece o econômico).
  video?: { modo: ModoVideo; emUso: boolean; porRede?: boolean; decodifica: boolean; onModo: (m: ModoVideo) => void };
  // Quadros por segundo do ao vivo normal (vale para todos os aparelhos).
  fps?: VideoNormal & { onModo: (m: FpsVivo) => void; onRes: (r: ResVivo) => void };
  // Modo de recursos: quem decide as trocas de custo do ao vivo econômico.
  recursos?: RecursosEstado & {
    onModo: (m: ModoRecursos) => void;
    onPreset: (p: PresetEcon) => void;
    onAlvo: (a: AlvoEcon) => void;
  };
  comAnimais?: number[]; // câmeras com a opção "Cachorros"
}

const RESOLUCOES: { valor: ResVivo; texto: string }[] = [
  { valor: "auto", texto: "Automática" },
  { valor: "inteira", texto: "Inteira" },
  { valor: "menor", texto: "Menor" },
];

// Modo de recursos do ao vivo econômico (detector/recursos.py).
const MODOS_RECURSOS: { valor: ModoRecursos; texto: string; dica: string }[] = [
  { valor: "manual", texto: "Manual", dica: "Vale o ponto de partida escolhido; nada muda sozinho" },
  { valor: "hibrido", texto: "Híbrido", dica: "Só protege a máquina no aperto e volta à sua escolha na folga" },
  { valor: "automatico", texto: "Automático", dica: "Escolhe sozinho o melhor ponto para a máquina e a rede" },
];
// Do que gasta menos dados ao que gasta menos processador.
const PRESETS: { valor: PresetEcon; texto: string }[] = [
  { valor: "veryfast", texto: "Menos dados" },
  { valor: "superfast", texto: "Meio-termo" },
  { valor: "ultrafast", texto: "Menos CPU" },
];
// A outra troca do econômico, esta na REDE do aparelho: segurar mais vídeo no caminho tira as
// travadas do 4G que engasga, mas atrasa a imagem. Medido em 19/10 (§16 do relatório).
const ALVOS: { valor: AlvoEcon; texto: string; dica: string }[] = [
  { valor: 1500, texto: "Menos travada", dica: "Segura até 1,5 s de vídeo no caminho: o 4G que engasga para de congelar" },
  { valor: 800, texto: "Menos atraso", dica: "Segura até 0,8 s: a imagem chega mais na hora, e o 4G fraco congela mais" },
];

const VIDEOS: { valor: ModoVideo; texto: string }[] = [
  { valor: "auto", texto: "Automático" },
  { valor: "economico", texto: "Econômico" },
  { valor: "normal", texto: "Normal" },
];

const MODOS: { valor: ModoModelo; texto: string; dica: string }[] = [
  { valor: "auto", texto: "Auto", dica: "O sistema escolhe pela folga da máquina. Recomendado." },
  { valor: "s", texto: "26s", dica: "Mais preciso em todas as câmeras, dia e noite (mais GPU)." },
  { valor: "hibrido", texto: "Híbrido", dica: "26n de dia; 26s só nas câmeras em infravermelho." },
  { valor: "n", texto: "26n", dica: "O mais leve em todas as câmeras." },
];

/**
 * O que se mexe de vez em quando: modelo de detecção e quais câmeras detectam o quê. Fica
 * fora da tela das câmeras para ela ser só imagem. Nada roda aqui: só chaves.
 */
export function Ajustes({
  cameras,
  nome,
  modo,
  hibridoDisponivel,
  temModelo,
  ativos,
  detectar,
  maxDeteccoes,
  teto,
  vaiSair,
  grupos,
  conectado,
  onModo,
  onDetectar,
  onGrupo,
  onTodos,
  video,
  fps,
  recursos,
  comAnimais = [],
}: Props) {
  const todos = (g: DetectGroup) => cameras.every((ch) => grupos(ch)[g]);
  const escolhido = MODOS.find((m) => m.valor === modo);
  return (
    <div className="flex flex-col gap-4 text-sm">
      {temModelo && (
        <section className="rounded-lg border p-3" aria-labelledby="aj-modelo">
          <h2 id="aj-modelo" className="mb-2 font-semibold">
            Modelo de detecção
          </h2>
          <div className="grid grid-cols-4 gap-1 rounded-lg border p-0.5" role="radiogroup" aria-label="Modelo de detecção">
            {MODOS.map((m) => {
              const ativo = modo === m.valor;
              const travado = m.valor !== "n" && !hibridoDisponivel;
              return (
                <button
                  key={m.valor}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={travado || !conectado}
                  onClick={() => !ativo && onModo(m.valor)}
                  title={travado ? "Defina ZELO_MODEL_NOITE no .env para habilitar" : m.dica}
                  className={`min-h-11 rounded-md px-1 disabled:opacity-40 md:min-h-9 ${
                    ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
                  }`}
                >
                  {m.texto}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {escolhido?.dica}
            {ativos && ` Em uso agora: ${ativos}.`}
          </p>
        </section>
      )}

      {fps && (
        <section className="rounded-lg border p-3" aria-labelledby="aj-fps">
          <h2 id="aj-fps" className="mb-2 font-semibold">
            Quadros por segundo do ao vivo
          </h2>
          <div
            className="grid gap-1 rounded-lg border p-0.5"
            style={{ gridTemplateColumns: `1.6fr repeat(${fps.max - fps.min + 1}, 1fr)` }}
            role="radiogroup"
            aria-label="Quadros por segundo do ao vivo"
          >
            {(["auto", ...Array.from({ length: fps.max - fps.min + 1 }, (_, i) => fps.min + i)] as FpsVivo[]).map((v) => {
              const ativo = fps.modo === v;
              return (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={!conectado}
                  onClick={() => !ativo && fps.onModo(v)}
                  className={`min-h-11 rounded-md px-1 md:min-h-9 ${
                    ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
                  }`}
                >
                  {v === "auto" ? "Automático" : v}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Vale para o vídeo normal, em todos os aparelhos. Em uso agora: {fps.atual}. O econômico vem sempre no
            ritmo da câmera.
          </p>
          <h3 id="aj-res" className="mb-2 mt-3 font-medium">
            Resolução do vídeo normal
          </h3>
          <div className="grid grid-cols-3 gap-1 rounded-lg border p-0.5" role="radiogroup" aria-labelledby="aj-res">
            {RESOLUCOES.map((r) => {
              const ativo = fps.res === r.valor;
              return (
                <button
                  key={r.valor}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={!conectado}
                  onClick={() => !ativo && fps.onRes(r.valor)}
                  className={`min-h-11 rounded-md px-1 md:min-h-9 ${
                    ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
                  }`}
                >
                  {r.texto}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Só muda câmera com imagem maior que 352 px de largura (hoje, a da chácara: 640×360 inteira, 352×198
            menor). Em uso agora: {fps.menor ? "menor" : "inteira"}
            {fps.economia ? ", com a imagem mais comprimida" : ""}. No automático, quando a máquina fica sem folga
            ou a rede de quem assiste não dá conta, o sistema baixa primeiro a resolução, depois os quadros (até
            12) e por último comprime mais a imagem; quando a folga volta, sobe de novo.
          </p>
        </section>
      )}

      {recursos && (
        <section className="rounded-lg border p-3" aria-labelledby="aj-rec">
          <h2 id="aj-rec" className="mb-2 font-semibold">
            Quem decide o custo do ao vivo econômico
          </h2>
          <div className="grid grid-cols-3 gap-1 rounded-lg border p-0.5" role="radiogroup" aria-labelledby="aj-rec">
            {MODOS_RECURSOS.map((m) => {
              const ativo = recursos.modo === m.valor;
              return (
                <button
                  key={m.valor}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={!conectado}
                  title={m.dica}
                  onClick={() => !ativo && recursos.onModo(m.valor)}
                  className={`min-h-11 rounded-md px-1 md:min-h-9 ${
                    ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
                  }`}
                >
                  {m.texto}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            No econômico as câmeras sem H.264 são recodificadas aqui, e isso é o maior gasto de processador do
            Zelo. Processador e rede puxam para lados opostos: codificar mais rápido gasta menos processador e
            manda mais dados. <strong>Manual</strong> mantém o que você escolheu abaixo, aconteça o que
            acontecer. <strong>Híbrido</strong> parte da sua escolha e só protege a máquina quando ela aperta,
            voltando à sua escolha quando sobra folga. <strong>Automático</strong> escolhe sozinho o melhor ponto
            para a máquina e a rede do momento.
          </p>
          <h3 id="aj-preset" className="mb-2 mt-3 font-medium">
            Ponto de partida
          </h3>
          <div className="grid grid-cols-3 gap-1 rounded-lg border p-0.5" role="radiogroup" aria-labelledby="aj-preset">
            {PRESETS.map((p) => {
              const ativo = recursos.escolha === p.valor;
              return (
                <button
                  key={p.valor}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={!conectado}
                  onClick={() => !ativo && recursos.onPreset(p.valor)}
                  className={`min-h-11 rounded-md px-1 text-sm md:min-h-9 ${
                    ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
                  }`}
                >
                  {p.texto}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Em uso agora: {PRESETS.find((p) => p.valor === recursos.preset)?.texto ?? recursos.preset}
            {recursos.motivo ? ` (${recursos.motivo})` : ""}.
          </p>
          <h3 id="aj-alvo" className="mb-2 mt-3 font-medium">
            Vídeo no celular
          </h3>
          <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" role="radiogroup" aria-labelledby="aj-alvo">
            {ALVOS.map((a) => {
              const ativo = (recursos.alvoEscolha ?? 1500) === a.valor;
              return (
                <button
                  key={a.valor}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={!conectado}
                  title={a.dica}
                  onClick={() => !ativo && recursos.onAlvo(a.valor)}
                  className={`min-h-11 rounded-md px-1 text-sm md:min-h-9 ${
                    ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
                  }`}
                >
                  {a.texto}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            No 4G a rádio para por um instante de vez em quando. Segurando mais vídeo no caminho esse engasgo
            passa sem travar a imagem — medido: as travadas de mais de 1 segundo sumiram e chegaram mais
            quadros. Em troca, a imagem fica um pouco atrás do vivo. Num 4G muito fraco, onde o vídeo já não
            passa, segurar mais só atrasa: aí vale <strong>Menos atraso</strong>. Nos modos Híbrido e
            Automático o Zelo faz essa troca sozinho, por aparelho, olhando o que a rede está aguentando.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Neste aparelho agora:{" "}
            {ALVOS.find((a) => a.valor === recursos.alvo)?.texto ?? "esperando a primeira medida"}
            {recursos.alvo && recursos.alvoMotivo ? ` (${recursos.alvoMotivo})` : ""}.
          </p>
        </section>
      )}

      {video && (
        <section className="rounded-lg border p-3" aria-labelledby="aj-video">
          <h2 id="aj-video" className="mb-2 font-semibold">
            Vídeo ao vivo neste aparelho
          </h2>
          <div className="grid grid-cols-3 gap-1 rounded-lg border p-0.5" role="radiogroup" aria-label="Vídeo ao vivo">
            {VIDEOS.map((v) => {
              const ativo = video.modo === v.valor;
              return (
                <button
                  key={v.valor}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  onClick={() => (!ativo || video.porRede) && video.onModo(v.valor)}
                  className={`min-h-11 rounded-md px-1 md:min-h-9 ${
                    ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
                  }`}
                >
                  {v.texto}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Econômico usa cerca de 10 vezes menos dados (bom para a rede móvel) e mostra o vídeo como a câmera
            mandou. Automático: normal no Wi-Fi e no cabo; passa ao econômico sozinho em rede lenta ou em dados móveis.{" "}
            {video.porRede
              ? "A rede não estava levando o vídeo normal: em uso agora, o econômico. Toque em Normal de novo para insistir no normal."
              : video.emUso
              ? "Em uso agora: econômico."
              : video.decodifica
                ? "Em uso agora: normal."
                : "Este aparelho não mostrou o vídeo econômico agora: fica no normal por uns minutos e tenta de novo."}
          </p>
        </section>
      )}

      <section className="rounded-lg border p-3" aria-labelledby="aj-deteccao">
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <h2 id="aj-deteccao" className="font-semibold">
            Detecção por câmera
          </h2>
          <span className="text-xs text-muted-foreground">
            {detectar.size - (teto?.pausadas.length ?? 0)} de {teto?.ativas ?? maxDeteccoes} ao mesmo tempo
          </span>
        </div>
        {teto && (
          <>
            <div className="mb-1 grid grid-cols-4 gap-1 rounded-lg border p-0.5" role="radiogroup" aria-label="Câmeras detectando ao mesmo tempo">
              {([4, 5, 6, "auto"] as TetoModo[]).map((m) => {
                const ativo = teto.modo === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={ativo}
                    disabled={!conectado}
                    onClick={() => !ativo && teto.onTeto(m)}
                    className={`min-h-11 rounded-md px-1 md:min-h-9 ${
                      ativo ? "bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
                    }`}
                  >
                    {m === "auto" ? "Auto" : m}
                  </button>
                );
              })}
            </div>
            <p className="mb-2 text-xs text-muted-foreground" role="status">
              {teto.pausadas.length
                ? `Pausadas agora (máquina sem folga): câmera ${teto.pausadas.join(", ")}. Voltam sozinhas quando sobrar recurso.`
                : teto.modo === "auto"
                  ? "Automático: até 6; se a máquina ficar sem folga, as últimas ligadas pausam e depois voltam."
                  : `Detectam as ${teto.modo} primeiras câmeras ligadas.`}
            </p>
          </>
        )}
        <p className="mb-2 text-xs text-muted-foreground">
          Zonas e avisos só valem nas câmeras com detecção. Ela continua com o painel fechado.
          {vaiSair !== undefined && ` No limite: ligar mais uma desliga ${nome(vaiSair)}.`}
        </p>
        <ul className="flex flex-col divide-y divide-border">
          {cameras.map((ch) => {
            const on = detectar.has(ch);
            const g = grupos(ch);
            return (
              <li key={ch} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <label className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3">
                  <span className="truncate font-medium">{nome(ch)}</span>
                  <Switch checked={on} disabled={!conectado} onCheckedChange={(v) => onDetectar(ch, v)} />
                </label>
                <div className="flex basis-full flex-wrap items-center gap-x-5 sm:basis-auto">
                  <label className="flex min-h-11 items-center gap-2">
                    <span className={on ? "text-[color:var(--color-ok)]" : "text-muted-foreground"}>Pessoas</span>
                    <Switch checked={g.pessoas} disabled={!on || !conectado} onCheckedChange={(v) => onGrupo(ch, "pessoas", v)} />
                  </label>
                  <label className="flex min-h-11 items-center gap-2">
                    <span className={on ? "" : "text-muted-foreground"}>Veículos</span>
                    <Switch checked={g.veiculos} disabled={!on || !conectado} onCheckedChange={(v) => onGrupo(ch, "veiculos", v)} />
                  </label>
                  {comAnimais.includes(ch) && (
                    <label className="flex min-h-11 items-center gap-2">
                      <span className={on ? "" : "text-muted-foreground"}>Cachorros</span>
                      <Switch checked={g.animais === true} disabled={!on || !conectado} onCheckedChange={(v) => onGrupo(ch, "animais", v)} />
                    </label>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-wrap items-center gap-5 border-t pt-2">
          <span className="text-xs text-muted-foreground">Em todas:</span>
          <label className="flex min-h-11 items-center gap-2">
            <span className="text-[color:var(--color-ok)]">Pessoas</span>
            <Switch checked={todos("pessoas")} disabled={!conectado} onCheckedChange={(v) => onTodos("pessoas", v)} />
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <span>Veículos</span>
            <Switch checked={todos("veiculos")} disabled={!conectado} onCheckedChange={(v) => onTodos("veiculos", v)} />
          </label>
        </div>
      </section>
    </div>
  );
}
