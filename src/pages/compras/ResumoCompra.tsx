import type { ReactNode } from 'react';
import { Badge, Skeleton } from '@/components/ui/misc';
import { etapasCompra, type DatasFup } from '@/lib/linha-tempo';
import { cn, formatDate, formatNumber, formatPercent, hojeISO } from '@/lib/utils';
import type { Compra } from '@/types';

const CORES_STATUS: Record<string, string> = {
  ABERTO: 'bg-info-soft text-info',
  CARTEIRA: 'bg-warn-soft text-warn',
  ESTOQUE: 'bg-pos-soft text-pos',
  EXCLUIDO: 'bg-neg-soft text-neg',
};

export function StatusCompra({ status }: { status: string | null | undefined }) {
  return status ? <Badge className={CORES_STATUS[status] ?? 'bg-accent text-foreground'}>{status}</Badge> : null;
}

/**
 * Alto da janela da compra: foto, números e linha do tempo. Só mostra o que é calculado ou vem do acompanhamento; o que
 * se preenche fica nos blocos abaixo, e os números daqui mudam junto.
 */
export function ResumoCompra({
  form,
  foto,
  totalFob,
  margem,
  leadTime,
  fup,
  carregando,
}: {
  form: Partial<Compra>;
  foto: ReactNode;
  totalFob: number;
  margem: number | null;
  leadTime: number | null;
  fup: (DatasFup & { status_calc?: string | null; processo_calc?: string | null }) | null | undefined;
  carregando: boolean;
}) {
  const juntar = (...partes: (string | null | undefined)[]) => partes.filter((p) => p?.trim()).join(' · ');
  const numeros = [
    { titulo: 'Quantidade', valor: formatNumber(form.nr_quantidade ?? 0, 0), linha: 'peças' },
    { titulo: 'Total FOB', valor: formatNumber(totalFob), linha: `${formatNumber(form.nr_fob_negociado ?? 0)} por peça` },
    {
      titulo: 'Preço Varejo',
      valor: formatNumber(form.nr_preco_varejo ?? 0),
      linha: `Margem ${margem === null ? '—' : formatPercent(margem)}`,
      dica: margem === null ? 'Sem parâmetro de custo para o canal, o grupo, o modal e o mês do recebimento' : undefined,
    },
  ];
  const etapas = etapasCompra(form, fup, hojeISO());

  return (
    <section className="grid gap-3 lg:grid-cols-[272px_minmax(0,1fr)]">
      <div className="min-w-0">{foto}</div>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="grid flex-1 content-center gap-3 rounded-2xl bg-sys p-4 text-sys-fg shadow-card sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] lg:items-center lg:gap-5">
          <div className="min-w-0 text-[12.5px] leading-[18px] text-sys-fg/75">
            {!carregando && (
              <>
                <p className="line-clamp-2 text-[15px] font-semibold leading-5 tracking-[-0.01em] text-sys-fg">{form.dc_grupo_planejamento || form.dc_grupo || 'Produto'}</p>
                <p className="mt-0.5 truncate">{juntar(form.dc_griffe, form.dc_fornecedor)}</p>
                <p className="truncate tabular">{juntar(form.cd_material_fornecedor && `Ref ${form.cd_material_fornecedor}`, form.cd_material_pai)}</p>
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-y-3 sm:grid-cols-3">
            {numeros.map((n, i) => (
              <div key={n.titulo} title={n.dica} className={cn('min-w-0', 'sm:border-sys-fg/15', i === 0 ? 'col-span-2 sm:col-span-1 lg:border-l lg:pl-5' : 'sm:border-l sm:pl-5')}>
                <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.1em] text-sys-fg/70">{n.titulo}</p>
                {carregando ? (
                  <Skeleton className="mt-1.5 h-7 w-24 bg-sys-fg/15" />
                ) : (
                  <p className={cn('mt-1.5 whitespace-nowrap font-bold leading-none tracking-[-0.035em] tabular sm:text-[24px] xl:text-[28px]', i === 0 ? 'text-[30px]' : 'text-[22px]')}>{n.valor}</p>
                )}
                <p className="mt-1 text-[12px] text-sys-fg/75 tabular">{carregando ? ' ' : n.linha}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border bg-card p-3 shadow-card sm:px-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
            <span className="min-w-0 max-w-full truncate" title={fup?.status_calc ?? undefined}>
              Status Comex <b className="font-semibold text-foreground">{fup?.status_calc || '—'}</b>
            </span>
            <span className="min-w-0 max-w-full truncate" title={fup?.processo_calc ?? undefined}>
              Processo <b className="font-semibold text-foreground">{fup?.processo_calc || '—'}</b>
            </span>
            <span className="tabular sm:ml-auto">
              Lead Time <b className="font-semibold text-foreground">{leadTime === null ? '—' : `${formatNumber(leadTime, 0)} dias`}</b>
            </span>
          </div>
          <ol className="mt-2 grid grid-cols-[1fr_1fr_1fr_auto]">
            {etapas.map((e, i) => {
              const seguinte = etapas[i + 1];
              return (
                <li key={e.nome} className="min-w-0">
                  <div className="flex h-5 items-center">
                    <span
                      className={cn(
                        'h-3 w-3 shrink-0 rounded-full border-2',
                        e.feita ? 'border-info bg-info' : e.vencida ? 'border-warn bg-card' : e.proxima ? 'border-info bg-card' : 'border-border-forte bg-card',
                      )}
                    />
                    {seguinte && (
                      <>
                        <span className={cn('h-0.5 flex-1', seguinte.feita ? 'bg-info' : 'bg-border-forte')} />
                        {seguinte.dias !== null && (
                          <>
                            <span className="whitespace-nowrap px-1 text-[10.5px] text-muted-foreground tabular sm:px-2 sm:text-[11.5px]">
                              {formatNumber(seguinte.dias, 0)} <span className="sm:hidden">d</span>
                              <span className="hidden sm:inline">{seguinte.dias === 1 ? 'dia' : 'dias'}</span>
                            </span>
                            <span className={cn('h-0.5 flex-1', seguinte.feita ? 'bg-info' : 'bg-border-forte')} />
                          </>
                        )}
                      </>
                    )}
                  </div>
                  <p className="mt-1 truncate text-[11.5px] text-muted-foreground sm:text-[12.5px]">{e.nome}</p>
                  <p className={cn('text-[12px] font-semibold tabular sm:text-[14px]', !e.data && 'text-subtle')}>{formatDate(e.data) || '—'}</p>
                  <p className={cn('min-h-4 pr-1 text-[11px] leading-4 tabular sm:text-[11.5px]', e.vencida ? 'font-medium text-warn' : 'text-muted-foreground')}>{e.nota}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
