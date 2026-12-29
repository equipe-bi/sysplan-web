import { Skeleton } from '@/components/ui/misc';
import { A_RESOLVER, SITUACOES, type Conferencia, type Situacao } from '@/lib/check-recebimento';
import { cn, formatNumber, formatPercent } from '@/lib/utils';

const ORDEM: Situacao[] = [...A_RESOLVER, 'aguardando', 'ok'];
const inteiro = (n: number) => formatNumber(n, 0);

function Numero({ titulo, valor, apoio, principal, carregando }: { titulo: string; valor: string; apoio: string; principal?: boolean; carregando: boolean }) {
  return (
    <div className={cn('min-w-0', !principal && 'border-l border-sys-fg/15 pl-5')}>
      <p className="truncate text-[10.5px] font-semibold uppercase leading-4 tracking-[0.1em] text-sys-fg/70">{titulo}</p>
      {carregando ? (
        <Skeleton className="mt-1 h-6 w-24 bg-sys-fg/15" />
      ) : (
        <p className="mt-0.5 flex items-baseline gap-x-2 whitespace-nowrap tabular">
          <span className={cn('font-bold leading-7 tracking-[-0.03em]', principal ? 'text-[26px]' : 'text-[19px]')}>{valor}</span>
          <span className="text-[12px] text-sys-fg/75">{apoio}</span>
        </p>
      )}
    </div>
  );
}

/** Quanto da conferência fechou e onde está a diferença. Clicar em uma situação filtra a lista; de novo, volta. */
export function ResumoConferencia({ resumo, situacao, aoEscolher, carregando }: { resumo: Conferencia['resumo']; situacao: string; aoEscolher: (s: Situacao | '') => void; carregando: boolean }) {
  const de = (s: Situacao) => resumo.find((r) => r.status === s)?.pedidos ?? 0;
  const total = resumo.reduce((t, r) => t + r.pedidos, 0);
  const pendentes = A_RESOLVER.reduce((t, s) => t + de(s), 0);
  return (
    <section className="grid gap-3 min-[960px]:grid-cols-[auto_minmax(0,1fr)]" aria-label="Resumo da conferência">
      <div className="grid grid-cols-2 items-center gap-x-5 rounded-2xl bg-sys px-4 py-2.5 text-sys-fg shadow-card sm:flex sm:px-5">
        <Numero principal titulo="A resolver" valor={inteiro(pendentes)} apoio={`de ${inteiro(total)}`} carregando={carregando} />
        <Numero titulo="Conferidos" valor={total ? formatPercent(de('ok') / total) : '—'} apoio={inteiro(de('ok'))} carregando={carregando} />
      </div>

      <div className="min-w-0 rounded-2xl border bg-card px-2.5 pb-1.5 pt-2.5 shadow-card">
        <div className="mx-1.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-accent" aria-hidden="true">
          {ORDEM.filter((s) => de(s) > 0).map((s) => (
            <span key={s} className={cn('min-w-[4px]', SITUACOES[s].barra)} style={{ flexGrow: de(s), flexBasis: 0 }} />
          ))}
        </div>
        <div className="mt-1 grid grid-cols-3 gap-x-1 sm:grid-cols-6">
          {ORDEM.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={situacao === s}
              disabled={carregando || !de(s)}
              title={situacao === s ? 'Clique para voltar ao que falta resolver' : `Clique para ver só ${SITUACOES[s].nome}`}
              onClick={() => aoEscolher(situacao === s ? '' : s)}
              className={cn('min-w-0 rounded-lg px-1.5 py-1 text-left transition-colors enabled:hover:bg-muted', situacao === s && 'bg-muted')}
            >
              <span className="flex items-center gap-1">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', SITUACOES[s].barra)} />
                <span className="rotulo truncate tracking-[0.04em]">{SITUACOES[s].nome}</span>
              </span>
              <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 tabular">
                <span className={cn('text-[16px] font-semibold leading-5 tracking-[-0.02em]', !de(s) && 'text-subtle')}>{carregando ? '—' : inteiro(de(s))}</span>
                <span className="truncate text-[12px] leading-4 text-muted-foreground max-2xl:hidden">{SITUACOES[s].apoio}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
