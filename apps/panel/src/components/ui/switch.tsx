import type * as React from "react";
import { cn } from "@/lib/utils";

// Interruptor nativo (13/10): o mesmo visual e a mesma acessibilidade do Radix que estava aqui
// (role="switch", aria-checked, teclado e <label> pelo próprio <button>), sem a biblioteca no painel.
type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> & {
  checked: boolean;
  onCheckedChange?: (valor: boolean) => void;
};

function Switch({ checked, onCheckedChange, className, ...props }: Props) {
  const estado = checked ? "checked" : "unchecked";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-state={estado}
      onClick={() => onCheckedChange?.(!checked)}
      className={cn(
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
