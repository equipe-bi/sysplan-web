import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Cor de cada grupo de campos, a mesma do Sysplan desde o Access: a borda (mais grossa à esquerda), o título e um fundo leve */
const CORES = {
  ambar: { borda: 'border-amber-500/70 bg-amber-500/[0.05]', titulo: 'text-amber-700 dark:text-amber-300' },
  ciano: { borda: 'border-cyan-500/70 bg-cyan-500/[0.05]', titulo: 'text-cyan-700 dark:text-cyan-300' },
  violeta: { borda: 'border-violet-500/70 bg-violet-500/[0.05]', titulo: 'text-violet-700 dark:text-violet-300' },
  verde: { borda: 'border-emerald-500/70 bg-emerald-500/[0.05]', titulo: 'text-emerald-700 dark:text-emerald-300' },
  rosa: { borda: 'border-pink-500/70 bg-pink-500/[0.05]', titulo: 'text-pink-700 dark:text-pink-300' },
  marrom: { borda: 'border-orange-700/70 bg-orange-700/[0.05]', titulo: 'text-orange-800 dark:text-orange-300' },
  cinza: { borda: 'border-slate-400/70 bg-slate-400/[0.05]', titulo: 'text-slate-600 dark:text-slate-300' },
} as const;

/** Grupo de campos do formulário: título pequeno e campos compactos com o rótulo à esquerda */
export function Bloco({
  titulo,
  cor,
  children,
  className,
}: {
  titulo: string;
  cor: keyof typeof CORES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={cn('min-w-0 rounded-lg border border-l-4 p-3', CORES[cor].borda, className)}>
      <legend className={cn('rotulo px-1', CORES[cor].titulo)}>{titulo}</legend>
      <div className="space-y-1.5">{children}</div>
    </fieldset>
  );
}

export function CampoLinha({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
      <span className="truncate text-[12.5px] text-muted-foreground" title={label}>
        {label}
      </span>
      {children}
    </div>
  );
}

/** Classe padrão dos controles compactos dentro dos blocos */
export const CTRL = 'h-8 rounded-lg px-2 text-[13px]';
