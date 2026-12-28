import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Grupo de campos do formulário: título pequeno e campos compactos com o rótulo à esquerda */
export function Bloco({
  titulo,
  children,
  className,
}: {
  titulo: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={cn('min-w-0 rounded-xl border p-3', className)}>
      <legend className="rotulo px-1">{titulo}</legend>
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
