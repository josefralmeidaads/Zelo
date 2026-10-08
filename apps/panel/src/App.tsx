import type { DetectGroup } from "@zelo/protocol";
import { Shield, Wifi, WifiOff } from "lucide-react";
import { useMemo, useState } from "react";
import { CameraTile } from "@/components/CameraTile";
import { Switch } from "@/components/ui/switch";
import { useZeloSocket } from "@/lib/useZeloSocket";

type Toggles = Record<number, { pessoas: boolean; veiculos: boolean }>;

export function App() {
  const { state, send } = useZeloSocket();
  const [toggles, setToggles] = useState<Toggles>({});

  const channels = useMemo(
    () => Array.from({ length: state.channels }, (_, i) => i + 1),
    [state.channels],
  );

  const get = (ch: number) => toggles[ch] ?? { pessoas: true, veiculos: true };

  const setChannel = (ch: number, group: DetectGroup, enabled: boolean) => {
    setToggles((prev) => ({ ...prev, [ch]: { ...(prev[ch] ?? get(ch)), [group]: enabled } }));
    send({ type: "toggle", group, enabled, channel: ch });
  };

  const setAll = (group: DetectGroup, enabled: boolean) => {
    setToggles((prev) => {
      const next: Toggles = {};
      for (const ch of channels) next[ch] = { ...(prev[ch] ?? get(ch)), [group]: enabled };
      return next;
    });
    send({ type: "toggle", group, enabled });
  };

  const allOn = (group: DetectGroup) => channels.every((ch) => get(ch)[group]);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b bg-background/80 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-[color:var(--color-ok)]" />
          <h1 className="text-lg font-semibold tracking-tight">Zelo</h1>
          {state.model && (
            <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {state.model} · {state.device}
              {state.fonte && ` · ${state.fonte}`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-5 text-sm">
          <label className="flex items-center gap-2">
            <span className="text-[color:var(--color-ok)]">Pessoas</span>
            <Switch checked={allOn("pessoas")} onCheckedChange={(v) => setAll("pessoas", v)} />
          </label>
          <label className="flex items-center gap-2">
            <span>Veículos</span>
            <Switch checked={allOn("veiculos")} onCheckedChange={(v) => setAll("veiculos", v)} />
          </label>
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
        </div>
      </header>

      <main className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
        {channels.map((ch) => (
          <CameraTile
            key={ch}
            channel={ch}
            view={state.views.get(ch)}
            pessoas={get(ch).pessoas}
            veiculos={get(ch).veiculos}
            onToggle={(group, enabled) => setChannel(ch, group, enabled)}
          />
        ))}
      </main>
    </div>
  );
}
