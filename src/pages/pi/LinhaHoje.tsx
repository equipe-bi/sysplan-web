import type { ReactNode } from 'react';
import { Label } from '@/components/ui/input';
import { mudou, textoCampo, type CampoPI } from '@/lib/pi-compra';
import { cn } from '@/lib/utils';
import type { Compra } from '@/types';

/**
 * Campo com o que está gravado hoje na compra embaixo. Diferente de hoje, fica destacado e Manter volta ao de hoje; com
 * o de hoje mantido, mostra o que veio na PI e Usar traz de volta.
 */
export function LinhaHoje({ campo, rotulo, compra, hoje, daPI, aoManter, aoUsar, className, children }: {
  campo: CampoPI;
  rotulo: string;
  compra: Partial<Compra>;
  hoje: Compra;
  daPI: Partial<Compra>;
  aoManter: (campo: CampoPI) => void;
  aoUsar: (campo: CampoPI) => void;
  className?: string;
  children: ReactNode;
}) {
  const diferente = mudou(campo, compra, hoje);
  const oferta = !diferente && daPI[campo] !== undefined && mudou(campo, { ...hoje, ...daPI }, hoje) ? textoCampo(campo, { [campo]: daPI[campo] }) : null;
  const botao = 'shrink-0 font-semibold text-foreground underline decoration-border-forte underline-offset-2 hover:decoration-foreground';
  return (
    <div className={cn('min-w-0', className)}>
      <Label className={cn(diferente && 'text-warn')}>{rotulo}</Label>
      <div className={cn(diferente && '[&_.campo]:border-warn [&_.campo]:bg-warn-soft')}>{children}</div>
      <p className="mt-1 flex flex-wrap gap-x-2 text-[12px] leading-4 text-muted-foreground tabular">
        <span className="line-clamp-2 min-w-0 max-w-full" title={`Hoje: ${textoCampo(campo, hoje)}`}>
          {oferta ? <>Na PI <b className="font-medium text-foreground">{oferta}</b></> : <>Hoje <span className={cn(diferente && 'font-medium text-foreground')}>{textoCampo(campo, hoje)}</span></>}
        </span>
        {diferente && <button type="button" className={botao} onClick={() => aoManter(campo)}>Manter</button>}
        {oferta && <button type="button" className={botao} onClick={() => aoUsar(campo)}>Usar</button>}
      </p>
    </div>
  );
}
