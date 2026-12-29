import { Skeleton } from '@/components/ui/misc';
import { cn, formatNumber, formatPercent } from '@/lib/utils';
import type { CompraLista } from '@/types';

const ORDEM = ['ABERTO', 'CARTEIRA', 'ESTOQUE'];
const COR: Record<string, string> = { ABERTO: 'bg-info', CARTEIRA: 'bg-warn', ESTOQUE: 'bg-pos' };
const compras = (n: number) => `${formatNumber(n, 0)} ${n === 1 ? 'compra' : 'compras'}`;

/** Totais das linhas da tela. FOB, preço e margem são médias pela quantidade */
export function resumirLista(linhas: CompraLista[]) {
  const soma = (l: CompraLista[], valor: (r: CompraLista) => number) => l.reduce((s, r) => s + (r.nr_quantidade ?? 0) * valor(r), 0);
  const qtde = soma(linhas, () => 1);
  const totalFob = soma(linhas, (r) => r.fob_calc ?? r.nr_fob_negociado ?? 0);
  // sem parâmetro de custo do mês a compra não tem margem: fica fora da média
  const comMargem = linhas.filter((r) => r.margem_calc != null);
  const qtdeMargem = soma(comMargem, () => 1);
  const porStatus = new Map<string, { qtde: number; compras: number }>(ORDEM.map((s) => [s, { qtde: 0, compras: 0 }]));
  for (const r of linhas) {
    const nome = r.dc_status ?? 'SEM STATUS';
    const s = porStatus.get(nome) ?? { qtde: 0, compras: 0 };
    porStatus.set(nome, { qtde: s.qtde + (r.nr_quantidade ?? 0), compras: s.compras + 1 });
  }
  return {
    compras: linhas.length,
    qtde,
    totalFob,
    fobMedio: qtde ? totalFob / qtde : 0,
    pvMedio: qtde ? soma(linhas, (r) => r.nr_preco_varejo ?? 0) / qtde : 0,
    margem: qtdeMargem ? soma(comMargem, (r) => r.margem_calc ?? 0) / qtdeMargem : null,
    status: [...porStatus].filter(([, s]) => s.compras > 0).map(([nome, s]) => ({ nome, ...s })),
  };
}

function Numero({ titulo, valor, apoio, principal, carregando }: { titulo: string; valor: string; apoio: string; principal?: boolean; carregando: boolean }) {
  return (
    <div className={cn('min-w-0', principal ? 'max-sm:col-span-2' : 'sm:border-l sm:border-sys-fg/15 sm:pl-5')}>
      <p className="truncate text-[10.5px] font-semibold uppercase leading-4 tracking-[0.1em] text-sys-fg/70">{titulo}</p>
      {carregando ? (
        <Skeleton className="mt-1 h-6 w-28 bg-sys-fg/15" />
      ) : (
        <p className="mt-0.5 flex items-baseline gap-x-2 whitespace-nowrap tabular max-sm:flex-wrap">
          <span className={cn('font-bold leading-7 tracking-[-0.03em]', principal ? 'text-[26px]' : 'text-[19px]')}>{valor}</span>
          <span className="text-[12px] text-sys-fg/75">{apoio}</span>
        </p>
      )}
    </div>
  );
}

/** Totais do que está na lista, seguindo a pesquisa e os filtros. Clicar em um status filtra por ele; de novo, tira. */
export function ResumoLista({ linhas, status, aoEscolher, carregando }: { linhas: CompraLista[]; status: string; aoEscolher: (status: string) => void; carregando: boolean }) {
  const r = resumirLista(linhas);
  const parte = (n: number) => (r.qtde ? formatPercent(n / r.qtde) : '—');
  return (
    <section className="grid gap-3 min-[960px]:grid-cols-[auto_minmax(0,1fr)]" aria-label="Totais da lista">
      <div className="grid grid-cols-2 items-start gap-x-5 gap-y-2 rounded-2xl bg-sys px-4 py-2.5 text-sys-fg shadow-card sm:flex sm:items-center sm:px-5">
        <Numero principal titulo="Quantidade" valor={formatNumber(r.qtde, 0)} apoio={compras(r.compras)} carregando={carregando} />
        <Numero titulo="Total FOB" valor={formatNumber(r.totalFob, 0)} apoio={`${formatNumber(r.fobMedio)} por peça`} carregando={carregando} />
        <Numero titulo="PV médio" valor={formatNumber(r.pvMedio)} apoio={r.margem == null ? '' : `margem ${formatPercent(r.margem)}`} carregando={carregando} />
      </div>

      <div className="min-w-0 rounded-2xl border bg-card px-2.5 pb-1.5 pt-2.5 shadow-card">
        <div className="mx-1.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-accent" aria-hidden="true">
          {r.status.map((s) => (
            <span key={s.nome} className={cn('min-w-[3px]', COR[s.nome] ?? 'bg-subtle')} style={{ flexGrow: s.qtde, flexBasis: 0 }} />
          ))}
        </div>
        <div className="mt-1 grid grid-cols-3 gap-x-1">
          {r.status.map((s) => (
            <button
              key={s.nome}
              type="button"
              aria-pressed={status === s.nome}
              title={`${compras(s.compras)}. ${status === s.nome ? 'Clique para tirar o filtro' : `Clique para ver só ${s.nome}`}`}
              onClick={() => aoEscolher(status === s.nome ? '' : s.nome)}
              className={cn('min-w-0 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-muted', status === s.nome && 'bg-muted')}
            >
              <span className="flex items-center gap-1">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', COR[s.nome] ?? 'bg-subtle')} />
                <span className="rotulo truncate tracking-[0.04em]">{s.nome}</span>
                <span className="text-[12px] leading-4 text-muted-foreground tabular max-sm:hidden">{parte(s.qtde)}</span>
              </span>
              <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 tabular">
                <span className="text-[16px] font-semibold leading-5 tracking-[-0.02em]">{formatNumber(s.qtde, 0)}</span>
                <span className="text-[12px] leading-4 text-muted-foreground min-[960px]:max-xl:hidden">{compras(s.compras)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
