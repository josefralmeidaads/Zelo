import type { LicencaMsg } from "@zelo/protocol";
import { useState } from "react";

// Licença de uso (gateway/src/licenca.ts). Nada aqui roda sozinho: só mostra o que o gateway diz.
// Carregado sob demanda: só baixa quando a licença tem o que mostrar (instalação sem licenciamento
// ou com licença ativa não paga nem um byte). Faixa no topo fora do "ativa" (a da "próxima do
// vencimento" pode ser fechada nesta sessão) e a seção da aba Ajustes com o "verificar agora".

// Sempre no fuso de Brasília: a validade é "até o fim do dia" lá (mesma data da mensagem do gateway).
const FUSO = { timeZone: "America/Sao_Paulo" } as const;
const data = (ms?: number) => (ms ? new Date(ms).toLocaleDateString("pt-BR", FUSO) : "—");

const RENOVADA_MOSTRA_MS = 10 * 60_000;
const FECHADA = "zelo-licenca-faixa-fechada";

function lerFechada(): boolean {
  try {
    return sessionStorage.getItem(FECHADA) === "1";
  } catch {
    return false;
  }
}

export function LicencaFaixa({ licenca, onAbrir }: { licenca: LicencaMsg | null; onAbrir: () => void }) {
  const [fechada, setFechada] = useState(lerFechada);
  if (!licenca || licenca.estado === "desligada") return null;
  const renovada = licenca.renovadaEm && Date.now() - licenca.renovadaEm < RENOVADA_MOSTRA_MS;
  if (licenca.estado === "ativa" && !renovada) return null;
  if (licenca.estado === "proxima" && fechada) return null;
  const grave = licenca.estado === "suspensa";
  const texto = renovada && licenca.estado === "ativa" ? `Licença renovada. ${licenca.mensagem}` : licenca.mensagem;
  return (
    <div
      role="status"
      className={`flex items-start gap-2 px-3 py-2 text-xs sm:text-sm ${
        grave ? "bg-[color:var(--color-danger)] text-white" : renovada ? "bg-[color:var(--color-ok)] text-black" : "bg-muted"
      }`}
    >
      <p className="min-w-0 flex-1">{texto}</p>
      <button type="button" onClick={onAbrir} className="min-h-8 shrink-0 rounded-md border border-current px-2 font-medium">
        Detalhes
      </button>
      {licenca.estado === "proxima" && (
        <button
          type="button"
          aria-label="Fechar o aviso"
          onClick={() => {
            try {
              sessionStorage.setItem(FECHADA, "1");
            } catch {
              /* sem armazenamento: fecha só agora */
            }
            setFechada(true);
          }}
          className="min-h-8 shrink-0 px-2"
        >
          ×
        </button>
      )}
    </div>
  );
}

const RECURSO: Record<LicencaMsg["suspensos"][number], string> = {
  video_remoto: "ao vivo no celular",
  avisos_objeto: "avisos de pessoa/veículo no celular",
  fotos_remotas: "fotos e histórico no celular",
  ajustes: "mudanças de ajustes",
};

const NOMES: Record<LicencaMsg["estado"], string> = {
  desligada: "Sem licenciamento",
  ativa: "Ativa",
  proxima: "Perto do vencimento",
  tolerancia: "Vencida — em tolerância",
  suspensa: "Suspensa",
  sem_licenca: "Aguardando a 1ª licença",
};

export function LicencaPainel({ licenca, conectado, onVerificar }: { licenca: LicencaMsg | null; conectado: boolean; onVerificar: () => void }) {
  const [pediu, setPediu] = useState(0);
  if (!licenca || licenca.estado === "desligada") return null;
  const esperando = pediu > 0 && (licenca.verificadaEm ?? 0) < pediu && Date.now() - pediu < 15_000;
  return (
    <section className="mt-4 rounded-lg border p-3" aria-labelledby="licenca-titulo">
      <h2 id="licenca-titulo" className="mb-2 font-semibold">
        Licença
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Situação</dt>
        <dd className={licenca.estado === "suspensa" ? "font-semibold text-[color:var(--color-danger)]" : ""}>{NOMES[licenca.estado]}</dd>
        {licenca.plano && (
          <>
            <dt className="text-muted-foreground">Plano</dt>
            <dd>{licenca.plano}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Válida até</dt>
        <dd>{data(licenca.validaAte)}</dd>
        {licenca.estado !== "ativa" && licenca.toleranciaAte && (
          <>
            <dt className="text-muted-foreground">Tolerância até</dt>
            <dd>{data(licenca.toleranciaAte)}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Última verificação</dt>
        <dd>
          {licenca.verificadaEm ? new Date(licenca.verificadaEm).toLocaleString("pt-BR", FUSO) : "ainda não"}
          {licenca.semConexao && " (sem conexão agora: vale a última licença válida)"}
        </dd>
        <dt className="text-muted-foreground">Instalação</dt>
        <dd className="break-all font-mono text-xs">{licenca.instalacao}</dd>
      </dl>
      <p className="mt-2 text-sm">{licenca.mensagem}</p>
      {(licenca.suspensos.length > 0 || licenca.proximaEtapa) && (
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {licenca.suspensos.map((r) => (
            <li key={r} className="text-[color:var(--color-danger)]">
              Suspenso agora: {RECURSO[r]}
            </li>
          ))}
          {licenca.proximaEtapa && (
            <li className="text-muted-foreground">
              A partir de {data(licenca.proximaEtapa.em)}: {licenca.proximaEtapa.suspende.map((r) => RECURSO[r]).join(", ")}
            </li>
          )}
        </ul>
      )}
      {licenca.relogioAtrasado && (
        <p className="mt-1 text-xs text-muted-foreground">O relógio deste computador está atrasado: acerte a data e a hora do Windows.</p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        Nunca são suspensos: as câmeras neste computador, a detecção, as zonas de invasão e campainha (com aviso no
        celular), o alarme e o aviso de local sem câmera.
      </p>
      <button
        type="button"
        disabled={!conectado || esperando}
        onClick={() => {
          setPediu(Date.now());
          onVerificar();
        }}
        className="mt-3 min-h-11 rounded-md border px-3 text-sm font-medium disabled:opacity-50 md:min-h-9"
      >
        {esperando ? "Verificando…" : "Já paguei: verificar agora"}
      </button>
    </section>
  );
}
