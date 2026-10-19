import type * as React from "react";
import { useRef } from "react";
import { cn } from "@/lib/utils";

// Toque repetido dentro deste tempo é ignorado (15/10: no iPhone a zona de invasão do canal 4
// ligou e desligou no mesmo segundo, e ficou desligada sem o usuário perceber).
const REPIQUE_MS = 700;

// Interruptor nativo (13/10): o mesmo visual e a mesma acessibilidade do Radix que estava aqui
// (role="switch", aria-checked, teclado e <label> pelo próprio <button>), sem a biblioteca no painel.
type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> & {
  checked: boolean;
  onCheckedChange?: (valor: boolean) => void;
};

function Switch({ checked, onCheckedChange, className, ...props }: Props) {
  const estado = checked ? "checked" : "unchecked";
  const ultimo = useRef(0);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-state={estado}
      onClick={() => {
        const agora = Date.now();
        if (agora - ultimo.current < REPIQUE_MS) return;
        ultimo.current = agora;
        onCheckedChange?.(!checked);
      }}
      className={cn(
        // área de toque de 44 x 44 px (o desenho continua 20 x 36): ::after invisível; pouco para os lados, para
        // não cobrir o botão vizinho (na barra de zonas, o nome da zona)
        "relative after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']",
        "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "data-[state=checked]:bg-[var(--color-ok)] data-[state=unchecked]:bg-muted",
        className,
      )}
      {...props}
    >
      <span
        data-state={estado}
        className={cn(
          "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-sm transition-transform",
          "data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0.5",
        )}
      />
    </button>
  );
}

export { Switch };
