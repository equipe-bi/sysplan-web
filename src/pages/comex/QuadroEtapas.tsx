import { Skeleton } from '@/components/ui/misc';
import { FASES, type Fase } from '@/lib/etapas-importacao';
import { cn, formatNumber, formatPercent } from '@/lib/utils';

export const COR_FASE: Record<Fase, { cheia: string; suave: string }> = {
  Produto: { cheia: 'bg-warn', suave: 'bg-warn-soft text-warn' },
  Embarque: { cheia: 'bg-info', suave: 'bg-info-soft text-info' },
  Aduana: { cheia: 'bg-sys', suave: 'bg-sys/10 text-sys dark:bg-sys/60 dark:text-sys-fg' },
  Encerrado: { cheia: 'bg-pos', suave: 'bg-pos-soft text-pos' },
};

export interface ResumoStatus {
  status: string;
  nome: string;
  fase: Fase;
  pecas: number;
  compras: number;
}

const compras = (n: number) => `${formatNumber(n, 0)} ${n === 1 ? 'compra' : 'compras'}`;

/**
 * Onde estão as peças do período: total, barra proporcional e as quatro fases com os status de cada uma. Clicar em uma
 * fase ou em um status filtra a lista de baixo; clicar de novo volta a mostrar tudo.
 */
export function QuadroEtapas({ resumo, periodo, escolha, aoEscolher, carregando }: {
  resumo: ResumoStatus[];
  periodo: string;
  /** nome da fase ou o status */
  escolha: string | null;
  aoEscolher: (escolha: string | null) => void;
  carregando: boolean;
}) {
  const somar = (l: ResumoStatus[], campo: 'pecas' | 'compras') => l.reduce((t, s) => t + s[campo], 0);
  const total = somar(resumo, 'pecas');
  const parte = (n: number) => (total ? formatPercent(n / total) : '—');
  const apagado = (s: ResumoStatus) => !!escolha && escolha !== s.fase && escolha !== s.status;
  const alternar = (valor: string) => aoEscolher(escolha === valor ? null : valor);

  return (
    <section className="grid gap-3 lg:grid-cols-[216px_minmax(0,1fr)]" aria-label="Situação das importações">
      <div className="flex items-end justify-between gap-3 rounded-2xl bg-sys p-4 text-sys-fg shadow-card sm:px-5 lg:flex-col lg:items-start lg:justify-center">
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-sys-fg/70">Peças no período</p>
          {carregando ? (
            <Skeleton className="mt-2 h-8 w-32 bg-sys-fg/15" />
          ) : (
            <p className="mt-2 text-[30px] font-bold leading-none tracking-[-0.035em] tabular">{formatNumber(total, 0)}</p>
          )}
        </div>
        <p className="text-right text-[12.5px] leading-[18px] text-sys-fg/75 tabular lg:text-left">
          {carregando ? ' ' : compras(somar(resumo, 'compras'))}
          <br />
          {periodo}
        </p>
      </div>

      <div className="min-w-0 rounded-2xl border bg-card p-3 shadow-card sm:p-4">
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-accent" aria-hidden="true">
          {resumo.filter((s) => s.pecas > 0).map((s) => (
            <span
              key={s.status}
              title={`${s.nome}: ${formatNumber(s.pecas, 0)} peças, ${parte(s.pecas)}`}
              className={cn('min-w-[3px] transition-opacity', COR_FASE[s.fase].cheia, apagado(s) && 'opacity-25')}
              style={{ flexGrow: s.pecas, flexBasis: 0 }}
            />
          ))}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4 md:grid-cols-4 md:gap-x-0">
          {FASES.map((fase, i) => {
            const itens = resumo.filter((s) => s.fase === fase);
            const pecas = somar(itens, 'pecas');
            return (
              <div key={fase} className={cn('min-w-0', i > 0 && 'md:border-l md:pl-2')}>
                <button
                  type="button"
                  disabled={!itens.length}
                  aria-pressed={escolha === fase}
                  onClick={() => alternar(fase)}
                  className={cn('w-full rounded-lg px-2 py-1 text-left transition-colors', escolha === fase ? COR_FASE[fase].suave : 'enabled:hover:bg-muted')}
                >
                  <span className="flex items-center gap-1.5">
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', COR_FASE[fase].cheia)} />
                    <span className="rotulo truncate">{fase}</span>
                    <span className="ml-auto text-[12px] text-muted-foreground tabular">{carregando ? '' : parte(pecas)}</span>
                  </span>
                  {carregando ? (
                    <Skeleton className="mt-1.5 h-6 w-20" />
                  ) : (
                    <span className={cn('mt-1 block text-[20px] font-semibold leading-6 tracking-[-0.02em] tabular', !pecas && 'text-subtle')}>{pecas ? formatNumber(pecas, 0) : '—'}</span>
                  )}
                </button>
                {itens.length > 1 && (
                  <ul className="mt-1">
                    {itens.map((s) => (
                      <li key={s.status}>
                        <button
                          type="button"
                          aria-pressed={escolha === s.status}
                          title={`${s.nome}: ${compras(s.compras)}, ${parte(s.pecas)} das peças`}
                          onClick={() => alternar(s.status)}
                          className={cn(
                            'flex w-full items-baseline justify-between gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] transition-colors max-sm:flex-col max-sm:gap-0',
                            escolha === s.status ? COR_FASE[fase].suave : 'hover:bg-muted',
                          )}
                        >
                          <span className={cn('min-w-0 max-w-full truncate', escolha !== s.status && 'text-muted-foreground')}>{s.nome}</span>
                          <span className="font-medium tabular">{formatNumber(s.pecas, 0)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {itens.length === 1 && (
                  <p className="truncate px-2 pt-1 text-[12.5px] text-muted-foreground tabular">
                    {itens[0].nome === fase ? compras(itens[0].compras) : itens[0].nome}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
