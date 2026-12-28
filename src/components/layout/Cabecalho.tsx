import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { NA_ADMINISTRACAO } from '@/lib/napalma';
import { cn } from '@/lib/utils';

/** Título e botões da tela. No computador é o topo da página (lib/topo.ts); na Administração o título é o da aba de lá. */
export function Cabecalho({ titulo, dica, children }: { titulo: string; dica?: string; children?: ReactNode }) {
  if (NA_ADMINISTRACAO) return children ? <div className="acoes">{children}</div> : null;
  return (
    <header className="cabecalho">
      <div className="min-w-0">
        <h1 className="titulo">{titulo}</h1>
        {dica && <p className="subtitulo" title={dica}>{dica}</p>}
      </div>
      {children && <div className="acoes">{children}</div>}
    </header>
  );
}

/**
 * Botão do cabeçalho. O principal (`variant="default"`) sempre mostra o nome; os outros ficam só com o ícone quando a
 * largura aperta, e `soIcone` já nasce assim. O nome aparece ao passar o mouse.
 */
export function Acao({ icone: Icone, rotulo, soIcone, variant = 'outline', className, children, ...props }: Omit<ButtonProps, 'size'> & { icone: LucideIcon; rotulo: string; soIcone?: boolean }) {
  return (
    <Button variant={variant} title={rotulo} aria-label={rotulo} className={cn(soIcone && 'w-9 px-0', className)} {...props}>
      {!props.loading && <Icone />}
      {!soIcone && <span className={cn(variant !== 'default' && 'rotulo-acao')}>{rotulo}</span>}
      {children}
    </Button>
  );
}
