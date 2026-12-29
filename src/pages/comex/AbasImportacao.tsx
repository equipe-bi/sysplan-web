import { Fragment, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Badge, Skeleton } from '@/components/ui/misc';
import { Card } from '@/components/ui/card';
import { META_CONSOLIDACAO, type AbaPendencia, type Bloco, type ColunaRelatorio, type LinhaMeses, type Relatorio } from '@/lib/controle-importacao';
import { cn, formatDate, formatMes, formatNumber, formatPercent } from '@/lib/utils';
import { COR_FASE, QuadroEtapas } from './QuadroEtapas';

const compras = (n: number) => `${formatNumber(n, 0)} ${n === 1 ? 'compra' : 'compras'}`;
const quantidade = (n: number) => (n ? formatNumber(n, 0) : '—');

/** As colunas do relatório no formato da tabela da tela */
export const colunasTela = (colunas: ColunaRelatorio[]): Coluna<any>[] =>
  colunas.map((c) => ({
    key: c.key,
    titulo: c.titulo,
    valor: (r) => (c.valor ? c.valor(r) : r[c.key]) as string | number | null,
    render: (r) => {
      const v = (c.valor ? c.valor(r) : r[c.key]) as any;
      if (c.key === 'etapa') return <Badge title={r.status_calc ?? undefined} className={COR_FASE[r.etapa.fase as keyof typeof COR_FASE].suave}>{v}</Badge>;
      if (c.key === 'situacao') return <span className="font-medium">{v}</span>;
      if (v == null || v === '') return '';
      if (c.tipo === 'quantidade') return <span className="font-medium">{formatNumber(v, 0)}</span>;
      const alerta = ((c.key === 'prazo' || c.key === 'recebimentoPrevisto') && r.curto) || (c.key === 'consolidacao' && v > META_CONSOLIDACAO);
      const texto = c.tipo === 'data' ? formatDate(v) : v;
      return alerta ? <span className="font-medium text-neg">{texto}</span> : texto;
    },
  }));

const TH = 'rotulo h-9 whitespace-nowrap px-3 text-right first:sticky first:left-0 first:bg-card first:pl-4 first:text-left last:pr-4 sm:first:pl-5 sm:last:pr-5';
const TD = 'whitespace-nowrap px-3 py-1.5 text-right last:pr-4 sm:last:pr-5';

/** Grupo em negrito com os status recuados embaixo, um mês por coluna. `recolhido`: abre os status ao clicar no grupo. */
function QuadroMeses({ titulo, coluna, grupos, rel, recolhido, carregando }: { titulo: string; coluna: string; grupos: LinhaMeses[]; rel: Relatorio; recolhido?: boolean; carregando: boolean }) {
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const alternar = (nome: string) =>
    setAbertos((a) => {
      const novos = new Set(a);
      if (!novos.delete(nome)) novos.add(nome);
      return novos;
    });

  const linha = (g: LinhaMeses, filho: boolean) => (
    <tr key={filho ? g.nome : undefined} className={cn('[&>*]:border-t', filho ? 'text-muted-foreground' : 'font-medium')}>
      <th scope="row" className={cn('sticky left-0 max-w-[190px] truncate bg-card py-1.5 pr-2 text-left sm:max-w-[320px]', filho ? 'pl-9 font-normal sm:pl-10' : 'pl-4 font-semibold sm:pl-5')} title={g.nome}>
        {filho || !recolhido ? (
          <span className="inline-flex items-center gap-2">
            {!filho && g.fase && <span className={cn('h-2 w-2 shrink-0 rounded-full', COR_FASE[g.fase].cheia)} />}
            {g.nome}
          </span>
        ) : (
          <button type="button" aria-expanded={abertos.has(g.nome)} onClick={() => alternar(g.nome)} className="inline-flex max-w-full items-center gap-1 rounded hover:text-muted-foreground">
            <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-subtle transition-transform', abertos.has(g.nome) && 'rotate-90')} />
            <span className="truncate">{g.nome}</span>
          </button>
        )}
      </th>
      {rel.meses.map((m) => (
        <td key={m} className={cn(TD, !g.porMes[m] && 'text-subtle')}>{quantidade(g.porMes[m] ?? 0)}</td>
      ))}
      <td className={cn(TD, 'text-foreground')}>{quantidade(g.total)}</td>
      <td className={TD}>{rel.total ? formatPercent(g.total / rel.total) : '—'}</td>
    </tr>
  );

  return (
    <Card className="min-w-0 overflow-hidden">
      <h2 className="rotulo px-4 pb-1 pt-4 sm:px-5">{titulo}</h2>
      {carregando ? (
        <div className="space-y-2 p-4 sm:p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-5 w-full" />)}</div>
      ) : (
        <div className="overflow-x-auto pb-2 scrollbar-thin">
          <table className="w-full text-[13px] tabular">
            <thead>
              <tr>
                <th className={TH}>{coluna}</th>
                {rel.meses.map((m) => <th key={m} className={TH}>{formatMes(m)}</th>)}
                <th className={TH}>Total</th>
                <th className={TH}>Share</th>
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <Fragment key={g.nome}>
                  {linha(g, false)}
                  {(!recolhido || abertos.has(g.nome)) && !(g.filhos.length === 1 && g.filhos[0].nome === g.nome) && g.filhos.map((f) => linha(f, true))}
                </Fragment>
              ))}
              <tr className="font-semibold [&>*]:border-t [&>*]:border-border-forte">
                <th scope="row" className="sticky left-0 bg-card py-2 pl-4 text-left sm:pl-5">Total</th>
                {rel.meses.map((m) => <td key={m} className={TD}>{quantidade(grupos.reduce((t, g) => t + (g.porMes[m] ?? 0), 0))}</td>)}
                <td className={TD}>{quantidade(rel.total)}</td>
                <td className={TD}>{rel.total ? '100%' : '—'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function QuadroBloco({ bloco, carregando }: { bloco: Bloco; carregando: boolean }) {
  return (
    <Card className="flex min-w-0 flex-col p-4">
      <h2 className="rotulo">{bloco.titulo}</h2>
      {carregando ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <>
          <p className={cn('mt-1 text-[20px] font-semibold leading-7 tracking-[-0.02em] tabular', !bloco.total && 'text-subtle')}>{quantidade(bloco.total)}</p>
          <ul className="mt-1 max-h-[196px] overflow-y-auto text-[12.5px] scrollbar-thin">
            {bloco.itens.map((i) => (
              <li key={i.nome} className="flex items-baseline justify-between gap-2 border-t py-1 max-sm:flex-col max-sm:gap-0">
                <span className="min-w-0 max-w-full truncate text-muted-foreground" title={i.nome}>{i.nome}</span>
                <span className="font-medium tabular">{formatNumber(i.pecas, 0)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

/** Aba Resumo: onde estão as peças, status por mês, o que está pendente em cada frente e os temas */
export function ResumoImportacao({ rel, periodo, aoEscolher, carregando }: { rel: Relatorio; periodo: string; aoEscolher: (escolha: string) => void; carregando: boolean }) {
  return (
    <div className="space-y-4">
      <QuadroEtapas resumo={rel.resumo} periodo={periodo} aoEscolher={aoEscolher} carregando={carregando} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {rel.blocos.map((b) => <QuadroBloco key={b.titulo} bloco={b} carregando={carregando} />)}
      </div>
      <QuadroMeses titulo="Status por mês de recebimento" coluna="Status" grupos={rel.fases} rel={rel} carregando={carregando} />
      <QuadroMeses titulo="Temas" coluna="Griffe" grupos={rel.griffes} rel={rel} carregando={carregando} recolhido />
    </div>
  );
}

function Numero({ rotulo, valor, apoio, carregando }: { rotulo: string; valor: string; apoio: string; carregando: boolean }) {
  return (
    <div className="min-w-0">
      <p className="rotulo truncate" title={rotulo}>{rotulo}</p>
      {carregando ? <Skeleton className="mt-1 h-7 w-20" /> : <p className={cn('text-[20px] font-semibold leading-7 tracking-[-0.02em] tabular', valor === '—' && 'text-subtle')}>{valor}</p>}
      <p className="truncate text-[12.5px] text-muted-foreground tabular">{carregando ? ' ' : apoio}</p>
    </div>
  );
}

/** Aba de pendências: os totais de cada situação e a lista */
export function ListaPendencias({ aba, colunas, consolidacao, carregando }: { aba: AbaPendencia; colunas: ColunaRelatorio[]; consolidacao?: Relatorio['consolidacao']; carregando: boolean }) {
  const tela = useMemo(() => colunasTela(colunas), [colunas]);
  return (
    <div className="space-y-3">
      <Card className="p-4 sm:px-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-12">
          {aba.resumo.map((s) => <Numero key={s.nome} rotulo={s.nome} valor={quantidade(s.pecas)} apoio={compras(s.compras)} carregando={carregando} />)}
          {consolidacao && (
            <Numero
              rotulo="Consolidação fora da meta"
              valor={consolidacao.pedidos ? formatPercent(consolidacao.foraDaMeta / consolidacao.pedidos) : '—'}
              apoio={consolidacao.pedidos ? `${consolidacao.foraDaMeta} de ${consolidacao.pedidos} ${consolidacao.pedidos === 1 ? 'pedido' : 'pedidos'} acima de ${META_CONSOLIDACAO} dias` : 'Sem pedido com as duas datas'}
              carregando={carregando}
            />
          )}
        </div>
        <p className="mt-3 text-[12.5px] leading-[18px] text-muted-foreground">{aba.regra}</p>
      </Card>
      <DataTable colunas={tela} dados={aba.linhas} carregando={carregando} rowKey={(r) => r.cd_compra} autofiltro />
    </div>
  );
}
