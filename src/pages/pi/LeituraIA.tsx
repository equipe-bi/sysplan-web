import { RotateCw, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import type { Leitura, PontoIA } from '@/lib/pi-leitura';
import { textoCampo, type CampoPI } from '@/lib/pi-compra';
import { cn } from '@/lib/utils';

export type EstadoLeitura = { situacao: 'parada' | 'lendo' } | { situacao: 'erro'; mensagem: string } | { situacao: 'pronta'; leitura: Leitura };

/**
 * O que a IA achou na PI e as regras fixas não pegam. Ela não muda nada: clicar na célula mostra o lugar na planilha,
 * Usar leva a sugestão para o campo da tela e o X tira o ponto da lista.
 */
export function LeituraIA({ estado, vistos, comPlanilha, nomeCampo, sugestaoDe, aoLer, aoMostrar, aoUsar, aoTirar }: {
  estado: EstadoLeitura;
  vistos: Set<number>;
  comPlanilha: boolean;
  nomeCampo: (campo: CampoPI) => string;
  /** valor que serve no campo, ou null */
  sugestaoDe: (ponto: PontoIA) => string | number | null;
  aoLer: () => void;
  aoMostrar: (onde: string) => void;
  aoUsar: (ponto: PontoIA, valor: string | number) => void;
  aoTirar: (ponto: PontoIA) => void;
}) {
  const pontos = estado.situacao === 'pronta' ? estado.leitura.pontos.filter((p) => !vistos.has(p.id)) : [];
  const erros = pontos.filter((p) => p.gravidade === 'erro').length;
  const conferir = pontos.length - erros;
  const botao = 'inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-50';
  return (
    <Card>
      <CardContent className="pt-4 sm:pt-4">
        <div className="flex items-center gap-3" aria-live="polite">
          <h2 className="shrink-0 text-[15px] font-semibold tracking-[-0.01em]">Leitura da IA</h2>
          {estado.situacao === 'lendo' && <span className="text-[13px] text-muted-foreground">Lendo a PI</span>}
          {estado.situacao === 'pronta' && (
            <span className="flex flex-wrap gap-x-3 text-[13px] tabular">
              {erros > 0 && <span className="font-medium text-neg">{erros === 1 ? '1 erro' : `${erros} erros`}</span>}
              {conferir > 0 && <span className="font-medium text-warn">{conferir} a conferir</span>}
              {pontos.length === 0 && <span className="font-medium text-pos">Nada a apontar</span>}
            </span>
          )}
          {estado.situacao !== 'lendo' && (
            <button type="button" className={cn(botao, 'ml-auto')} onClick={aoLer}>
              <RotateCw className="h-3.5 w-3.5" /> <span className={cn(estado.situacao === 'pronta' && 'max-sm:sr-only')}>{estado.situacao === 'parada' ? 'Conferir' : 'Ler de novo'}</span>
            </button>
          )}
        </div>
        {estado.situacao === 'lendo' && (
          <div className="mt-3 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        )}
        {estado.situacao === 'erro' && <p className="mt-2 text-[13.5px] text-muted-foreground">{estado.mensagem}</p>}
        {estado.situacao === 'pronta' && (
          <>
            {estado.leitura.resumo && <p className="mt-1.5 text-[13.5px] leading-5 text-muted-foreground">{estado.leitura.resumo}</p>}
            {pontos.length > 0 && (
              <ul className="mt-3 divide-y border-t">
                {pontos.map((p) => {
                  const valor = sugestaoDe(p);
                  return (
                    <li key={p.id} className="flex gap-2.5 py-3 last:pb-0">
                      <span className={cn('mt-[7px] h-2 w-2 shrink-0 rounded-full', p.gravidade === 'erro' ? 'bg-neg' : 'bg-warn')} title={p.gravidade === 'erro' ? 'Erro' : 'Conferir'} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium leading-5">
                          <span className="sr-only">{p.gravidade === 'erro' ? 'Erro: ' : 'Conferir: '}</span>
                          {p.titulo}
                        </p>
                        <p className="mt-0.5 break-words text-[13px] leading-5 text-muted-foreground">{p.detalhe}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                          {p.campo !== 'geral' && <span className="text-subtle">{nomeCampo(p.campo)}</span>}
                          {p.onde && comPlanilha && (
                            <button type="button" className="font-medium text-foreground underline decoration-border-forte underline-offset-2 hover:decoration-foreground" onClick={() => aoMostrar(p.onde!)}>
                              Ver {p.onde}
                            </button>
                          )}
                          {valor != null && p.campo !== 'geral' && (
                            <button type="button" className="rounded-lg border px-2 py-0.5 text-left font-semibold text-foreground hover:bg-muted" onClick={() => aoUsar(p, valor)}>
                              Usar {textoCampo(p.campo, { [p.campo]: valor })}
                            </button>
                          )}
                        </div>
                      </div>
                      <button type="button" aria-label="Tirar da lista" title="Tirar da lista" className="-mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-subtle hover:bg-muted hover:text-foreground" onClick={() => aoTirar(p)}>
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
