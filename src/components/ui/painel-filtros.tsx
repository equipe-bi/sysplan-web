import { useState, type ReactNode } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card } from './card';

/** Filtros da página. Recolhe para dar altura à tabela; no celular já abre recolhido. */
export function PainelFiltros({ children, titulo = 'Filtros', className }: { children: ReactNode; titulo?: string; className?: string }) {
  const [aberto, setAberto] = useState(() => window.matchMedia('(min-width: 640px)').matches);
  return (
    <Card>
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        className="flex h-10 w-full items-center justify-between rounded-2xl px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <span className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4" /> {titulo}
        </span>
        <ChevronDown className={cn('h-4 w-4 transition-transform', aberto && 'rotate-180')} />
      </button>
      {aberto && <div className={cn('filtros pt-0', className)}>{children}</div>}
    </Card>
  );
}
