import { Skeleton } from '@/components/ui/misc';
import { PRAZOS, RESPOSTAS, diasEntre, semPi, vaiNoArquivo, type LinhaFollow, type Modo, type SituacaoFollow } from '@/lib/followup';
import { cn, formatCompacto, formatNumber, formatPercent } from '@/lib/utils';

const inteiro = (n: number) => formatNumber(n, 0);

function Numero({ titulo, valor, apoio, principal, carregando }: { titulo: string; valor: string; apoio: string; principal?: boolean; carregando: boolean }) {
  return (
    <div className={cn('min-w-0', principal ? 'max-sm:col-span-2' : 'sm:border-l sm:border-sys-fg/15 sm:pl-5')}>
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

/** Quantas compras estão no follow e como estão. Clicar em uma situação filtra a lista; de novo, volta. */
export function ResumoFollow({ linhas, modo, situacoes, situacao, aoEscolher, carregando }: {
  linhas: LinhaFollow[];
  modo: Modo;
  situacoes: Map<number, SituacaoFollow>;
  situacao: string;
  aoEscolher: (s: string) => void;
  carregando: boolean;
}) {
  const contagem = new Map<SituacaoFollow, number>();
  for (const l of linhas) {
    const s = situacoes.get(l.cd_compra)!;
    contagem.set(s, (contagem.get(s) ?? 0) + 1);
  }
  const de = (s: SituacaoFollow) => contagem.get(s) ?? 0;
  const visuais = Object.entries(modo === 'aguardando' ? PRAZOS : RESPOSTAS) as [SituacaoFollow, { nome: string; barra: string }][];
  // situação rara só aparece quando existe; as outras ficam no lugar, para o quadro não mudar a cada filtro
  const mostrar = visuais.filter(([s]) => (s !== 'sem_data' && s !== 'outra') || de(s) > 0 || situacao === s);

  const pecas = linhas.reduce((t, l) => t + (l.nr_quantidade ?? 0), 0);
  const andamento = linhas.filter((l) => !['recebida', 'embarcada'].includes(situacoes.get(l.cd_compra)!));
  const adiadas = andamento.filter((l) => (diasEntre(l.dt_delivery, l.dt_proposta) ?? 0) > 0).length;
  const falta = linhas.filter((l) => !l.embarcado && semPi(l)).length;

  return (
    <section className="grid gap-3 min-[960px]:grid-cols-[auto_minmax(0,1fr)]" aria-label="Resumo do follow-up">
      <div className="grid grid-cols-2 items-center gap-x-5 gap-y-2 rounded-2xl bg-sys px-4 py-2.5 text-sys-fg shadow-card sm:flex sm:px-5">
        {modo === 'aguardando' ? (
          <>
            <Numero principal titulo="Compras" valor={inteiro(linhas.length)} apoio={`${formatCompacto(pecas)} peças`} carregando={carregando} />
            <Numero titulo="A cobrar" valor={inteiro(linhas.filter(vaiNoArquivo).length)} apoio={falta ? `${inteiro(falta)} sem PI` : 'todas com PI'} carregando={carregando} />
          </>
        ) : (
          <>
            <Numero principal titulo="Em andamento" valor={inteiro(andamento.length)} apoio={`de ${inteiro(linhas.length)}`} carregando={carregando} />
            <Numero titulo="Adiaram" valor={inteiro(adiadas)} apoio={andamento.length ? formatPercent(adiadas / andamento.length) : ''} carregando={carregando} />
          </>
        )}
      </div>

      <div className="min-w-0 rounded-2xl border bg-card px-2.5 pb-1.5 pt-2.5 shadow-card">
        <div className="mx-1.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-accent" aria-hidden="true">
          {mostrar.filter(([s]) => de(s) > 0).map(([s, v]) => (
            <span key={s} className={cn('min-w-[4px]', v.barra)} style={{ flexGrow: de(s), flexBasis: 0 }} />
          ))}
        </div>
        <div className="mt-1 grid grid-cols-3 gap-x-1 sm:flex sm:[&>*]:flex-1">
          {mostrar.map(([s, v]) => (
            <button
              key={s}
              type="button"
              aria-pressed={situacao === s}
              disabled={carregando || (!de(s) && situacao !== s)}
              title={situacao === s ? 'Clique para ver todas' : `Clique para ver só ${v.nome}`}
              onClick={() => aoEscolher(situacao === s ? '' : s)}
              className={cn('min-w-0 rounded-lg px-1.5 py-1 text-left transition-colors enabled:hover:bg-muted', situacao === s && 'bg-muted')}
            >
              <span className="flex items-center gap-1">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', v.barra)} />
                <span className="rotulo truncate tracking-[0.04em]">{v.nome}</span>
              </span>
              <span className={cn('mt-0.5 block text-[16px] font-semibold leading-5 tracking-[-0.02em] tabular', !de(s) && 'text-subtle')}>{carregando ? '—' : inteiro(de(s))}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
