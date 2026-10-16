import type { AlertaMsg } from "@zelo/protocol";
import { Bell, Siren, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { destravaSom, jaTocouTeste, somLiberado, toca } from "@/lib/som";

interface Props {
  alerta: AlertaMsg | null;
  nome: (ch: number) => string;
  onVer: (ch: number) => void;
}

const hora = (ms: number) =>
  new Date(ms).toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

/**
 * Alerta de zona com o painel aberto (PC ou celular com o app na frente): toca sirene ou
 * campainha e mostra a foto de perto. Fica até fechar; a campainha some sozinha em 60 s.
 */
export function AlertaBanner({ alerta, nome, onVer }: Props) {
  const [visivel, setVisivel] = useState<AlertaMsg | null>(null);
  const [semSom, setSemSom] = useState(false);
  // A mesma visita pode chegar duas vezes (aberta pelo push e depois pelo WebSocket): toca uma vez só.
  const ultima = useRef<string | null>(null);

  useEffect(() => {
    if (!alerta || ultima.current === alerta.visita) return;
    ultima.current = alerta.visita;
    setVisivel(alerta);
    // Áudio ainda ligando: o botão "tocar som" aparece já e some quando o som sair.
    if (alerta.teste && jaTocouTeste(alerta.zona)) {
      setSemSom(false); // o botão "testar" deste painel já tocou o som, dentro do toque
    } else {
      setSemSom(!somLiberado());
      void toca(alerta.zona).then((ok) => setSemSom(!ok));
    }
    if (alerta.zona === "campainha" || alerta.teste) {
      // Campainha some sozinha em 60 s; teste em 15 s. Invasão de verdade fica até fechar.
      const t = setTimeout(() => setVisivel((v) => (v === alerta ? null : v)), alerta.teste ? 15_000 : 60_000);
      return () => clearTimeout(t);
    }
  }, [alerta]);

  // Alerta sem som (iPhone: app aberto pelo push, ou áudio suspenso em segundo plano): o 1º toque em
  // QUALQUER lugar faz o que o botão "tocar som" faz — o caminho que o iPhone aceita (registro [som] de
  // 16/10: só o botão tocava). touchend/click, não pointerdown: no toque, só eles dão ativação ao
  // navegador. Botões de som ([data-som]: "testar", "tocar som") tocam eles mesmos.
  useEffect(() => {
    if (!semSom || !visivel) return;
    const zona = visivel.zona;
    let feito = false;
    const toque = (e: Event) => {
      if (feito || (e.target as Element | null)?.closest?.("[data-som]")) return;
      feito = true;
      destravaSom(true);
      void toca(zona).then((ok) => setSemSom(!ok));
    };
    for (const t of ["touchend", "click"]) window.addEventListener(t, toque, { capture: true, passive: true });
    return () => {
      for (const t of ["touchend", "click"]) window.removeEventListener(t, toque, { capture: true });
    };
  }, [semSom, visivel]);

  if (!visivel) return null;
  const invasao = visivel.zona === "invasao";
  return (
    <div
      role="alert"
      className={`fixed inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))] z-50 mx-auto flex max-w-md gap-3 rounded-xl border-2 p-2.5 shadow-lg ${
        invasao ? "border-red-500 bg-red-950" : "border-amber-500 bg-amber-950"
      }`}
    >
      {visivel.foto && (
        <img
          src={visivel.foto}
          alt={visivel.teste ? "Foto do teste" : visivel.objeto === "cachorro" ? "Cachorro na zona" : "Pessoa na zona"}
          className="h-28 w-auto max-w-[45%] rounded object-cover"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm text-white">
        <strong className="flex items-center gap-1.5 text-base">
          {invasao ? <Siren className="h-5 w-5" aria-hidden /> : <Bell className="h-5 w-5" aria-hidden />}
          {invasao ? "INVASÃO" : "Campainha"}
          {visivel.teste && <span className="ml-1.5 rounded bg-white/20 px-1.5 py-0.5 text-xs">teste</span>}
        </strong>
        <span>
          {visivel.objeto === "cachorro" && "Cachorro · "}
          {nome(visivel.channel)} · {hora(visivel.ts)}
        </span>
        {semSom && (
          <button
            type="button"
            data-som
            onClick={() => {
              destravaSom(true); // contexto novo: o velho pode estar "running" e mudo (lib/som.ts)
              void toca(visivel.zona).then((ok) => setSemSom(!ok));
            }}
            className="flex min-h-11 items-center gap-1.5 self-start rounded-lg bg-white/20 px-3 text-sm"
          >
            <Volume2 className="h-4 w-4" aria-hidden /> tocar som
          </button>
        )}
        <div className="mt-auto flex gap-2">
          <button
            type="button"
            onClick={() => {
              onVer(visivel.channel);
              setVisivel(null);
            }}
            className="min-h-11 rounded-lg bg-white px-4 text-sm font-semibold text-black"
          >
            ver câmera
          </button>
          <button type="button" onClick={() => setVisivel(null)} className="min-h-11 px-3 text-sm">
            fechar
          </button>
        </div>
      </div>
    </div>
  );
}
