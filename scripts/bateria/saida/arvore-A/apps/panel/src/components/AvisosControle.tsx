import {
  type AvisosMsg,
  type ClientMsg,
  type GruposAviso,
  PERFIL_PADRAO,
  type PerfilAvisos,
  type TipoZona,
  type ZonasCamera,
} from "@zelo/protocol";
import { BellRing, Car, Dog, Siren, User } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useCallback, useEffect, useState } from "react";

interface Props {
  avisos: AvisosMsg | null;
  cameras: number[];
  zonas: Record<number, ZonasCamera>; // câmeras com zona desenhada ganham a opção "Zonas"
  // Zonas desenhadas mas desligadas na câmera: não alertam. Aparecem aqui com "ligar" (15/10: a
  // invasão do canal 4 ficou desligada e a opção "Zonas" desta aba parecia dizer que avisava).
  desligadas?: Record<number, TipoZona[]>;
  comAnimais?: number[]; // câmeras com detecção de cachorro ganham a opção "Cachorros"
  nome: (ch: number) => string;
  conectado: boolean;
  comAlarme: boolean; // há central de alarme: pessoas/veículos seguem o "armado"
  send: (msg: ClientMsg) => void;
}

type Situacao = "verificando" | "ativo" | "inativo" | "negado" | "sem-suporte" | "iphone" | "sem-https";

const deB64u = (s: string) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

function situacaoInicial(): Situacao {
  if (!window.isSecureContext) return "sem-https";
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const instalado = window.matchMedia("(display-mode: standalone)").matches;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return ios && !instalado ? "iphone" : "sem-suporte";
  }
  if (Notification.permission === "denied") return "negado";
  return "verificando";
}

// Perfis de quantidade. O intervalo vale por câmera e por tipo (pessoas / veículos).
const INTERVALOS = [
  { valor: 0, texto: "todos", dica: "Cada pessoa ou veículo novo avisa (até 60 por câmera a cada 10 min)" },
  {
    valor: 30,
    texto: "1 a cada 30 s",
    dica: "No máximo um aviso a cada 30 s por câmera; quem chega nesse tempo entra no mesmo aviso",
  },
  {
    valor: 120,
    texto: "1 a cada 2 min",
    dica: "No máximo um aviso a cada 2 min por câmera; quem ficar na câmera avisa quando o tempo acabar",
  },
] as const;
const SAIDAS = [
  { valor: "silenciosa", texto: "troca em silêncio", dica: "O aviso vira \"ficou 3 min\" com a melhor foto, sem tocar de novo" },
  { valor: "som", texto: "avisa com som", dica: "Um segundo aviso, com som: saiu da câmera, foto e tempo que ficou" },
  { valor: "nenhuma", texto: "não avisa", dica: "Só o aviso de quando apareceu" },
] as const;

const AVISO: Partial<Record<Situacao, string>> = {
  "sem-https": "Abra o Zelo pelo endereço https do Tailscale para ativar os avisos.",
  iphone: "No iPhone: Compartilhar → Adicionar à Tela de Início, abra o Zelo pelo ícone e ative aqui.",
  "sem-suporte": "Este navegador não recebe avisos.",
  negado: "Avisos bloqueados para este site nas configurações do navegador.",
};

/**
 * Avisos no celular: liga neste aparelho e escolhe as câmeras que avisam.
 * Regra fixa: só com o alarme ARMADO; uma visita = um aviso (foto + horário).
 * Custo zero parado: nada roda até abrir; o service worker só acorda com um aviso.
 */
export function AvisosControle({
  avisos,
  cameras,
  zonas,
  desligadas = {},
  comAnimais = [],
  nome,
  conectado,
  comAlarme,
  send,
}: Props) {
  const aberto = true; // a seção inteira é dos avisos
  const [situacao, setSituacao] = useState<Situacao>(situacaoInicial);
  const [ocupado, setOcupado] = useState(false);
  const [testado, setTestado] = useState(false);
  const marcadas = avisos?.cameras ?? {};

  // Inscrição atual deste aparelho (só ao abrir o painel).
  const inscricao = useCallback(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return (await reg?.pushManager.getSubscription()) ?? null;
  }, []);

  useEffect(() => {
    if (!aberto || situacao !== "verificando" || !avisos) return;
    void inscricao().then((s) => {
      // Chave do gateway mudou (chaves novas): a inscrição antiga não vale mais.
      const chaveAtual = s?.options.applicationServerKey;
      const mesma =
        chaveAtual && new Uint8Array(chaveAtual).join() === deB64u(avisos.chave).join();
      setSituacao(s && mesma ? "ativo" : "inativo");
    });
  }, [aberto, situacao, avisos, inscricao]);

  const ativar = async () => {
    if (!avisos) return;
    setOcupado(true);
    try {
      // No PC (localhost) o service worker só é registrado aqui, quando se pede aviso.
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if ((await Notification.requestPermission()) !== "granted") {
        setSituacao(Notification.permission === "denied" ? "negado" : "inativo");
        return;
      }
      const velha = await reg.pushManager.getSubscription();
      await velha?.unsubscribe();
      const s = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: deB64u(avisos.chave),
      });
      const j = s.toJSON();
      send({
        type: "avisoAparelho",
        acao: "inscrever",
        inscricao: { endpoint: s.endpoint, keys: { p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" } },
      });
      setSituacao("ativo");
    } catch {
      setSituacao("inativo");
    } finally {
      setOcupado(false);
    }
  };

  const desativar = async () => {
    setOcupado(true);
    const s = await inscricao();
    if (s) {
      send({ type: "avisoAparelho", acao: "remover", inscricao: { endpoint: s.endpoint } });
      await s.unsubscribe();
    }
    setSituacao("inativo");
    setOcupado(false);
  };

  const testar = async () => {
    const s = await inscricao();
    if (!s) return;
    send({ type: "avisoAparelho", acao: "testar", inscricao: { endpoint: s.endpoint } });
    setTestado(true);
    setTimeout(() => setTestado(false), 5000);
  };

  // Liga/desliga um grupo numa câmera; manda a lista inteira (o gateway valida e salva).
  // "zonas" começa ligado (ausente = avisa): a zona foi desenhada para alertar.
  const ligado = (g: GruposAviso | undefined, grupo: keyof GruposAviso) =>
    grupo === "zonas" ? g?.zonas !== false : Boolean(g?.[grupo]);
  const alterna = (ch: number, g: keyof GruposAviso) => {
    const atual = marcadas[ch] ?? { pessoas: false, veiculos: false, sempre: false };
    send({
      type: "avisosCameras",
      cameras: { ...marcadas, [ch]: { ...atual, [g]: !ligado(atual, g) } },
    });
  };
  const algumSempre = Object.values(marcadas).some((g) => g.sempre && (g.pessoas || g.veiculos || g.animais));

  const perfil = avisos?.perfil ?? PERFIL_PADRAO;
  const trocaPerfil = (p: Partial<PerfilAvisos>) => send({ type: "avisosPerfil", perfil: { ...perfil, ...p } });
  const opcao = (ativo: boolean, texto: string, dica: string, onClick: () => void) => (
    <button
      key={texto}
      type="button"
      role="radio"
      aria-checked={ativo}
      disabled={!conectado}
      onClick={onClick}
      title={dica}
      className={`min-h-11 rounded-full border px-3.5 text-sm md:min-h-9 md:px-3 md:text-xs ${
        ativo ? "border-transparent bg-[color:var(--color-ok)] font-semibold text-black" : "text-muted-foreground"
      }`}
    >
      {texto}
    </button>
  );

  const n = cameras.filter((ch) => {
    const g = marcadas[ch];
    return g?.pessoas || g?.veiculos || g?.animais || (zonas[ch] && g?.zonas !== false);
  }).length;
  return (
    <>
      {aberto && (
        <div className="flex flex-col text-sm" aria-label="Avisos no celular">
          <p className="mb-3 text-xs text-muted-foreground">
            {n ? `${n} ${n > 1 ? "câmeras avisam" : "câmera avisa"}. ` : "Nenhuma câmera avisa. "}
            <strong className="text-foreground">Pessoas</strong> e{" "}
            <strong className="text-foreground">Veículos</strong>: com foto e horário
            {comAlarme ? (
              <>
                , <strong className="text-foreground">só com o alarme ARMADO</strong> — a não ser com{" "}
                <strong className="text-[color:var(--color-warn)]">Sempre</strong>, que avisa também desarmado
              </>
            ) : (
              <>
                {" "}
                nas câmeras com <strong className="text-[color:var(--color-warn)]">Sempre</strong>
              </>
            )}
            . <strong className="text-[color:var(--color-danger)]">Zonas</strong>: campainha e invasão, na hora
            e sempre, com a foto de quem entrou.
          </p>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Este aparelho:</span>
            {situacao === "ativo" ? (
              <>
                <span className="rounded bg-[color:var(--color-ok)] px-2 py-1 text-xs font-semibold text-black">
                  recebendo avisos
                </span>
                <button
                  type="button"
                  onClick={() => void testar()}
                  disabled={!conectado}
                  className="min-h-11 rounded-lg border px-4 text-sm md:min-h-9 md:text-xs"
                >
                  {testado ? "enviado" : "testar"}
                </button>
                <button
                  type="button"
                  onClick={() => void desativar()}
                  disabled={ocupado}
                  className="min-h-11 px-3 text-sm text-muted-foreground md:min-h-9 md:text-xs"
                >
                  desativar
                </button>
              </>
            ) : situacao === "inativo" || situacao === "verificando" ? (
              <button
                type="button"
                onClick={() => void ativar()}
                disabled={ocupado || !conectado || situacao === "verificando"}
                className="min-h-11 rounded-lg bg-[color:var(--color-ok)] px-5 text-sm font-semibold text-black disabled:opacity-50 md:min-h-9 md:text-xs"
              >
                {ocupado ? "ativando…" : "Ativar avisos aqui"}
              </button>
            ) : (
              <span className="text-xs text-[color:var(--color-warn)]">{AVISO[situacao]}</span>
            )}
            {avisos && avisos.aparelhos > 0 && (
              <span className="text-xs text-muted-foreground">
                · {avisos.aparelhos} {avisos.aparelhos > 1 ? "aparelhos" : "aparelho"} no total
              </span>
            )}
          </div>

          <p className="mb-1.5 text-xs text-muted-foreground">O que cada câmera avisa:</p>
          <ul className="flex flex-col divide-y divide-border">
            {cameras.map((ch) => {
              const g = marcadas[ch] ?? { pessoas: false, veiculos: false, sempre: false };
              const chip = (
                grupo: keyof GruposAviso,
                rotulo: string,
                icone: React.ReactNode,
                cor = "bg-[color:var(--color-ok)]",
                dica?: string,
              ) => (
                <button
                  type="button"
                  aria-pressed={ligado(g, grupo)}
                  disabled={!conectado}
                  onClick={() => alterna(ch, grupo)}
                  title={dica}
                  className={`flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm md:min-h-9 md:px-3 md:text-xs ${
                    ligado(g, grupo) ? `border-transparent ${cor} font-semibold text-black` : "text-muted-foreground"
                  }`}
                >
                  {icone}
                  {rotulo}
                </button>
              );
              return (
                <li key={ch} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-1.5">
                  <span className="min-w-0 truncate text-sm font-medium md:text-xs">{nome(ch)}</span>
                  <span
                    className="flex basis-full flex-wrap gap-1.5 sm:basis-auto sm:justify-end"
                    role="group"
                    aria-label={`Avisos de ${nome(ch)}`}
                  >
                    {zonas[ch] &&
                      chip(
                        "zonas",
                        "Zonas",
                        <Siren className="h-3.5 w-3.5" aria-hidden />,
                        "bg-[color:var(--color-danger)]",
                        "Campainha e invasão desta câmera: avisa na hora, com o alarme armado ou não",
                      )}
                    {chip("pessoas", "Pessoas", <User className="h-3.5 w-3.5" aria-hidden />)}
                    {chip("veiculos", "Veículos", <Car className="h-3.5 w-3.5" aria-hidden />)}
                    {comAnimais.includes(ch) && chip("animais", "Cachorros", <Dog className="h-3.5 w-3.5" aria-hidden />)}
                    {chip(
                      "sempre",
                      "Sempre",
                      <BellRing className="h-3.5 w-3.5" aria-hidden />,
                      "bg-[color:var(--color-warn)]",
                      "Avisa também com o alarme desarmado (só esta câmera)",
                    )}
                  </span>
                  {(desligadas[ch] ?? [])
                    .filter((tipo) => zonas[ch]?.[tipo])
                    .map((tipo) => (
                      <span key={tipo} className="flex basis-full items-center gap-2 text-xs text-[color:var(--color-danger)]">
                        Zona de {tipo === "invasao" ? "invasão" : "campainha"} desligada: não alerta
                        <button
                          type="button"
                          disabled={!conectado}
                          onClick={() => send({ type: "zonaLigar", channel: ch, zona: tipo, ligada: true })}
                          className="min-h-11 rounded-lg border border-current px-3 font-semibold md:min-h-8"
                        >
                          ligar
                        </button>
                      </span>
                    ))}
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-col gap-2 border-t pt-3 text-xs">
            <p className="text-muted-foreground">
              Quantos avisos de <strong className="text-foreground">pessoa e veículo</strong> por câmera
              (zona não entra nessa conta: campainha e invasão avisam sempre na hora):
            </p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Quantidade de avisos">
              {INTERVALOS.map((o) =>
                opcao(perfil.intervalo === o.valor, o.texto, o.dica, () => trocaPerfil({ intervalo: o.valor })),
              )}
            </div>
            <p className="text-muted-foreground">Quando a pessoa ou o veículo sai da câmera:</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Aviso de saída">
              {SAIDAS.map((o) =>
                opcao(perfil.saida === o.valor, o.texto, o.dica, () => trocaPerfil({ saida: o.valor })),
              )}
            </div>
            {comAlarme && (
              <label className="mt-1 flex min-h-11 items-center justify-between gap-3 border-t pt-2 text-sm md:text-xs">
                <span>
                  Avisar quando o alarme for <strong>armado</strong> ou <strong>desarmado</strong>
                </span>
                <Switch
                  checked={perfil.alarme !== false}
                  disabled={!conectado}
                  onCheckedChange={(v) => trocaPerfil({ alarme: v })}
                />
              </label>
            )}
            {Boolean(avisos?.locais?.length) && (
              <label className="flex min-h-11 items-center justify-between gap-3 border-t pt-2 text-sm md:text-xs">
                <span>
                  Avisar quando {avisos?.locais?.join(" ou ")} ficar <strong>sem câmeras</strong> por mais de 5
                  min e quando voltar
                </span>
                <Switch
                  checked={perfil.locais !== false}
                  disabled={!conectado}
                  onCheckedChange={(v) => trocaPerfil({ locais: v })}
                />
              </label>
            )}
          </div>
          {algumSempre && (
            <p className="mt-2 text-xs text-[color:var(--color-warn)]">
              Câmeras com Sempre avisam também com a loja aberta (na rua, ~20–37 por hora).
            </p>
          )}
        </div>
      )}
    </>
  );
}
