import { useState, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Faixa de filtros da página, em uma linha: pesquisa primeiro, depois os campos de `ui/filtro`. No celular fica a
 * pesquisa com o botão Filtros ao lado, e os campos abrem embaixo, de dois em dois.
 */
export function PainelFiltros({ children, busca, ativos = 0, aoLimpar }: { children: ReactNode; busca?: ReactNode; ativos?: number; aoLimpar?: () => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="faixa-filtros">
      <div className="flex gap-2 sm:contents">
        {busca && <div className="faixa-busca">{busca}</div>}
        <button
          type="button"
          onClick={() => setAberto((a) => !a)}
          aria-expanded={aberto}
          className={cn('flex h-9 shrink-0 items-center justify-center gap-2 rounded-[10px] border bg-card px-3 text-[13.5px] font-medium shadow-card sm:hidden', !busca && 'w-full')}
        >
          <SlidersHorizontal className="h-4 w-4" /> Filtros {ativos > 0 && <span className="tabular text-muted-foreground">{ativos}</span>}
        </button>
      </div>
      <div className={cn(aberto ? 'grid grid-cols-2 gap-x-2 gap-y-3' : 'hidden', 'sm:contents')}>{children}</div>
      {ativos > 0 && aoLimpar && (
        <button type="button" onClick={aoLimpar} className={cn('h-8 shrink-0 px-1 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground max-sm:self-start', !aberto && 'max-sm:hidden')}>
          Limpar
        </button>
      )}
    </div>
  );
}
