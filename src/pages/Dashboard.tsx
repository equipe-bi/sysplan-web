import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase, fetchPaginasParalelo } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Card } from '@/components/ui/card';
import { Cabecalho } from '@/components/layout/Cabecalho';
import { FiltroLista } from '@/components/ui/filtro';
import { PainelFiltros } from '@/components/ui/painel-filtros';
import { Skeleton } from '@/components/ui/misc';
import { montarRelatorio } from '@/lib/controle-importacao';
import {
  DIAS_PARA_FECHAR, DIAS_SEM_RESPOSTA, DIMENSOES, abrirPor, consumivel, doTipo, nomeDe, ondeEsta, porMes, precisaDeAcao, totais, variacao,
  type CompraInicio, type Dimensao, type FollowAberto, type LinhaAbertura, type MesRecebimento, type Tipo,
} from '@/lib/inicio';
import { cn, formatCompacto, formatNumber, formatPercent, hojeISO } from '@/lib/utils';
import { FIM, INICIO, useAnaliseFup } from './comex/useAnaliseFup';

const ANO_ATUAL = Number(hojeISO().slice(0, 4));
/** Em dezembro a tela já abre no ano seguinte */
const ANO_INICIAL = ANO_ATUAL + Number(INICIO.endsWith('12'));
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const TIPOS: [Tipo, string][] = [['produtos', 'Produtos'], ['consumiveis', 'Consumíveis'], ['tudo', 'Tudo']];
const LINHAS_ABERTURA = 10;
const SEM_FILTRO: Record<Dimensao, string> = { dc_grupo: '', dc_canal: '', dc_griffe: '', dc_fornecedor: '' };
const SEM_ENTREGAS = new Map<string, string>();

const inteiro = (n: number) => formatNumber(n, 0);
const plural = (n: number, um: string, varios: string) => `${inteiro(n)} ${n === 1 ? um : varios}`;
const compras = (n: number) => plural(n, 'compra', 'compras');
const dinheiro = (n: number | null, moeda: string) => (n == null ? '—' : `${moeda} ${formatNumber(n)}`);

/** Um de cada: tipo de produto, ano, abertura */
function Alternar<T extends string | number>({ rotulo, valor, opcoes, aoTrocar }: { rotulo: string; valor: T; opcoes: [T, string][]; aoTrocar: (v: T) => void }) {
  return (
    <div role="group" aria-label={rotulo} className="flex shrink-0 rounded-[10px] bg-accent p-0.5 max-sm:w-full">
      {opcoes.map(([v, nome]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === valor}
          onClick={() => aoTrocar(v)}
          className={cn('h-8 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-colors max-sm:flex-1 max-sm:px-1.5 sm:h-7', v === valor ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground')}
        >
          {nome}
        </button>
      ))}
    </div>
  );
}

/** Variação sem verde nem vermelho: comprar mais ou menos não é bom nem ruim por si */
function Variacao({ valor, className }: { valor: number | null; className?: string }) {
  if (valor == null) return <span className={cn('text-subtle', className)}>—</span>;
  const igual = Math.abs(valor) < 0.005;
  const Seta = valor < 0 ? ArrowDownRight : ArrowUpRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 whitespace-nowrap text-muted-foreground tabular', className)}>
      {!igual && <Seta className="h-3.5 w-3.5" aria-hidden="true" />}
      {igual ? '0%' : `${valor > 0 ? '+' : ''}${formatPercent(valor)}`}
    </span>
  );
}

function Quadro({ titulo, direita, children, className }: { titulo: string; direita?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('flex min-w-0 flex-col p-4 sm:p-5', className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="rotulo">{titulo}</h2>
        {direita}
      </div>
      {children}
    </Card>
  );
}

const Espera = ({ linhas }: { linhas: number }) => (
  <div className="space-y-3">{Array.from({ length: linhas }).map((_, i) => <Skeleton key={i} className="h-7 w-full" />)}</div>
);

const Ponto = ({ cor, children }: { cor: string; children: ReactNode }) => (
  <span className="flex items-center gap-1.5"><span className={cn('h-2 w-2 rounded-[2px]', cor)} />{children}</span>
);

function GraficoMeses({ meses, ano }: { meses: MesRecebimento[]; ano: number }) {
  const maior = Math.max(1, ...meses.map((m) => Math.max(m.confirmado + m.aberto, m.anterior)));
  const altura = (n: number) => `${(n / maior) * 100}%`;
  const mil = (n: number) => (n >= 1000 ? inteiro(n / 1000) : n > 0 ? '<1' : '');
  return (
    <div className="flex max-h-[440px] flex-1 gap-1 sm:gap-2.5">
      {meses.map((m) => {
        const total = m.confirmado + m.aberto;
        const agora = ano === ANO_ATUAL && m.mes === Number(INICIO.slice(4));
        return (
          <div
            key={m.mes}
            className="flex min-w-0 flex-1 flex-col text-center tabular"
            title={`${MESES[m.mes - 1]}/${ano}: ${inteiro(total)} peças${m.aberto ? `, ${inteiro(m.aberto)} em aberto` : ''}\n${MESES[m.mes - 1]}/${ano - 1}: ${inteiro(m.anterior)} peças`}
          >
            <p className="h-4 text-[10.5px] font-medium leading-4 sm:text-[11.5px]">{mil(total)}</p>
            <div className="relative min-h-36 flex-1 border-b border-border-forte sm:min-h-44">
              <div className="absolute inset-0 flex items-end justify-center gap-px sm:gap-0.5">
                <span className="w-[34%] max-w-4 rounded-t-[2px] bg-border-forte" style={{ height: altura(m.anterior) }} />
                <span className="flex h-full w-[52%] max-w-7 flex-col justify-end">
                  <span className="rounded-t-[2px] bg-sys/40 dark:bg-info/40" style={{ height: altura(m.aberto) }} />
                  <span className={cn('bg-sys dark:bg-info', !m.aberto && 'rounded-t-[2px]')} style={{ height: altura(m.confirmado) }} />
                </span>
              </div>
            </div>
            <p className={cn('mt-1 text-[10.5px] sm:text-[11.5px]', agora ? 'font-semibold text-foreground' : 'text-subtle')}>{MESES[m.mes - 1]}</p>
          </div>
        );
      })}
    </div>
  );
}

function TabelaAbertura({ linhas, ano, escolhido, aoEscolher }: { linhas: LinhaAbertura[]; ano: number; escolhido: string; aoEscolher: (nome: string) => void }) {
  const [todas, setTodas] = useState(false);
  const visiveis = todas ? linhas : linhas.slice(0, LINHAS_ABERTURA);
  const maior = linhas[0]?.pecas ?? 1;
  const TH = 'rotulo whitespace-nowrap pb-2 pl-3 text-right';
  const TD = 'whitespace-nowrap py-1.5 pl-3 text-right tabular';
  if (!linhas.length) return <p className="py-10 text-center text-[13.5px] text-muted-foreground">Nenhuma compra neste filtro.</p>;
  return (
    <>
      <table className="w-full text-[13px]">
        <thead>
          <tr>
            <th className="rotulo pb-2 text-left">Nome</th>
            <th className={TH}>Peças</th>
            <th className={TH}>Share</th>
            <th className={TH}>vs {ano - 1}</th>
            <th className={cn(TH, 'max-md:hidden')}>FOB total</th>
            <th className={cn(TH, 'max-sm:hidden')}>FOB médio</th>
            <th className={cn(TH, 'max-sm:hidden')}>PV médio</th>
          </tr>
        </thead>
        <tbody>
          {visiveis.map((l) => (
            <tr key={l.nome} className={cn('border-t', escolhido === l.nome && 'bg-muted')}>
              <td className="w-full max-w-0 py-1.5">
                <button type="button" aria-pressed={escolhido === l.nome} title={`${l.nome}: ${compras(l.compras)}. Clique para filtrar a página`} onClick={() => aoEscolher(l.nome)} className="block w-full text-left">
                  <span className="block truncate">{l.nome}</span>
                  <span className="mt-1 block h-1 rounded-full bg-accent"><span className="block h-full rounded-full bg-sys dark:bg-info" style={{ width: `${(l.pecas / maior) * 100}%` }} /></span>
                </button>
              </td>
              <td className={cn(TD, 'font-semibold')}><span className="sm:hidden">{formatCompacto(l.pecas)}</span><span className="max-sm:hidden">{inteiro(l.pecas)}</span></td>
              <td className={cn(TD, 'text-muted-foreground')}>{l.share > 0 && l.share < 0.005 ? '<1%' : formatPercent(l.share)}</td>
              <td className={TD}><Variacao valor={variacao(l.pecas, l.anterior)} /></td>
              <td className={cn(TD, 'max-md:hidden')}>US$ {formatCompacto(l.fob)}</td>
              <td className={cn(TD, 'max-sm:hidden')}>{dinheiro(l.fobMedio, 'US$')}</td>
              <td className={cn(TD, 'max-sm:hidden')}>{l.pvMedio == null ? '—' : `R$ ${inteiro(l.pvMedio)}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {linhas.length > LINHAS_ABERTURA && (
        <button type="button" onClick={() => setTodas((t) => !t)} className="mt-2 self-start text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground">
          {todas ? 'Ver menos' : `Ver todos (${linhas.length})`}
        </button>
      )}
    </>
  );
}

export default function Dashboard() {
  const { podeVer } = useAuth();
  const [tipo, setTipo] = useState<Tipo>('produtos');
  const [filtro, setFiltro] = useState(SEM_FILTRO);
  const [ano, setAno] = useState(ANO_INICIAL);
  const [campo, setCampo] = useState<Dimensao>('dc_grupo');
  const hoje = hojeISO();

  const { data: linhas, isLoading, error } = useQuery({
    queryKey: ['inicio_compras'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const desde = `${ANO_ATUAL - 1}-01-01`;
      const { count, error: falha } = await supabase.from('controle_compras').select('cd_compra', { count: 'exact', head: true }).neq('dc_status', 'EXCLUIDO').gte('dt_recebimento', desde);
      if (falha) throw falha;
      return fetchPaginasParalelo<CompraInicio>(
        (i, f) =>
          supabase
            .from('vw_controle_compras_lista')
            .select('cd_compra, dc_status, dc_canal, dc_grupo, dc_griffe, dc_fornecedor, nr_quantidade, fob_calc, nr_preco_varejo, dt_recebimento, dt_delivery, dt_revised_delivery, cd_pedido_sap, dc_fup_produto')
            .gte('dt_recebimento', desde)
            .order('cd_compra')
            .range(i, f),
        count ?? 0,
      );
    },
  });

  const { data: follows, isLoading: carregandoFollows } = useQuery({
    queryKey: ['inicio_follows'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const abertos = () => supabase.from('followup_fornecedor');
      const { count, error: falha } = await abertos().select('cd_follow_forn', { count: 'exact', head: true }).is('dt_fim_followup', null);
      if (falha) throw falha;
      return fetchPaginasParalelo<FollowAberto>(
        (i, f) => abertos().select('cd_compra, dc_status_fornecedor, dt_inicio_followup').is('dt_fim_followup', null).order('cd_follow_forn').range(i, f),
        count ?? 0,
      );
    },
  });

  const { base: importacao, isLoading: carregandoImportacao } = useAnaliseFup();

  const passa = useMemo(() => {
    const ativos = DIMENSOES.map(([c]) => c).filter((c) => filtro[c]);
    return (l: CompraInicio, ignorar?: Dimensao) => doTipo(l, tipo) && ativos.every((c) => c === ignorar || nomeDe(l, c) === filtro[c]);
  }, [filtro, tipo]);

  const filtradas = useMemo(() => (linhas ?? []).filter((l) => passa(l)), [linhas, passa]);
  // cada lista oferece o que existe com os outros filtros
  const opcoes = useMemo(
    () => Object.fromEntries(DIMENSOES.map(([c]) => [c, [...new Set((linhas ?? []).filter((l) => passa(l, c)).map((l) => nomeDe(l, c)))].sort((a, b) => a.localeCompare(b, 'pt-BR'))])) as Record<Dimensao, string[]>,
    [linhas, passa],
  );

  const carteira = useMemo(() => filtradas.filter((l) => l.dc_status === 'CARTEIRA'), [filtradas]);
  const topo = useMemo(() => {
    const emCarteira = totais(carteira);
    const aberto = totais(filtradas.filter((l) => l.dc_status === 'ABERTO'));
    // com só produtos na tela, o que ficou de fora aparece ao lado: o total bate com a Lista de Compras
    const fora = tipo === 'produtos' && !filtro.dc_grupo
      ? totais((linhas ?? []).filter((l) => consumivel(l) && l.dc_status === 'CARTEIRA' && DIMENSOES.every(([c]) => !filtro[c] || nomeDe(l, c) === filtro[c]))).pecas
      : 0;
    return { emCarteira, aberto, fora };
  }, [carteira, filtradas, linhas, filtro, tipo]);

  const etapas = useMemo(() => ondeEsta(carteira, new Map(importacao.map((r) => [r.cd_compra, r]))), [carteira, importacao]);
  const acoes = useMemo(() => {
    const visiveis = new Set(filtradas.map((l) => l.cd_compra));
    const noPeriodo = importacao.filter((r) => visiveis.has(r.cd_compra) && Number(r.nr_anomes) >= Number(INICIO) && Number(r.nr_anomes) <= Number(FIM));
    return precisaDeAcao(filtradas, follows ?? [], montarRelatorio(noPeriodo, SEM_ENTREGAS, hoje), hoje);
  }, [filtradas, follows, importacao, hoje]);

  const anos = useMemo(() => [...new Set((linhas ?? []).map((l) => Number(l.dt_recebimento.slice(0, 4))))].filter((a) => a >= ANO_ATUAL && a <= ANO_ATUAL + 2).sort(), [linhas]);
  const meses = useMemo(() => porMes(filtradas, ano), [filtradas, ano]);
  const abertura = useMemo(() => abrirPor(filtradas, campo, ano), [filtradas, campo, ano]);
  const [doAno, doAnterior] = useMemo(() => [ano, ano - 1].map((a) => totais(filtradas.filter((l) => Number(l.dt_recebimento.slice(0, 4)) === a))), [filtradas, ano]);
  const emAberto = meses.reduce((t, m) => t + m.aberto, 0);
  const tresMaiores = abertura.length > 3 ? abertura.slice(0, 3).reduce((t, l) => t + l.share, 0) : null;

  const maiorEtapa = Math.max(1, ...etapas.map((e) => e.pecas));
  const parte = (n: number) => (topo.emCarteira.pecas ? formatPercent(n / topo.emCarteira.pecas) : '—');
  const escolher = (c: Dimensao, nome: string) => setFiltro((f) => ({ ...f, [c]: f[c] === nome ? '' : nome }));
  const limpar = () => { setFiltro(SEM_FILTRO); setTipo('produtos'); };

  const faixa: { titulo: string; valor: string; nota: string }[] = [
    { titulo: 'Carteira a receber, em peças', valor: inteiro(topo.emCarteira.pecas), nota: compras(topo.emCarteira.compras) + (topo.fora ? ` · mais ${formatCompacto(topo.fora)} de consumíveis` : '') },
    { titulo: 'FOB da carteira', valor: `US$ ${formatCompacto(topo.emCarteira.fob)}`, nota: topo.emCarteira.fobMedio == null ? '—' : `${dinheiro(topo.emCarteira.fobMedio, 'US$')} por peça` },
    { titulo: 'Em aberto, em peças', valor: formatCompacto(topo.aberto.pecas), nota: compras(topo.aberto.compras) },
  ];
  const indicadores: { titulo: string; valor: string; antes: string; var: number | null }[] = [
    { titulo: 'Peças', valor: formatCompacto(doAno.pecas), antes: formatCompacto(doAnterior.pecas), var: variacao(doAno.pecas, doAnterior.pecas) },
    { titulo: 'FOB total', valor: `US$ ${formatCompacto(doAno.fob)}`, antes: `US$ ${formatCompacto(doAnterior.fob)}`, var: variacao(doAno.fob, doAnterior.fob) },
    { titulo: 'FOB médio', valor: dinheiro(doAno.fobMedio, 'US$'), antes: dinheiro(doAnterior.fobMedio, 'US$'), var: variacao(doAno.fobMedio, doAnterior.fobMedio) },
    { titulo: 'PV médio', valor: doAno.pvMedio == null ? '—' : `R$ ${inteiro(doAno.pvMedio)}`, antes: doAnterior.pvMedio == null ? '—' : `R$ ${inteiro(doAnterior.pvMedio)}`, var: variacao(doAno.pvMedio, doAnterior.pvMedio) },
  ];

  return (
    <div className="space-y-4 md:space-y-5">
      <Cabecalho titulo="Compras e importação" />

      <PainelFiltros
        busca={<Alternar rotulo="Tipo" valor={tipo} opcoes={TIPOS} aoTrocar={(t) => { setTipo(t); setFiltro((f) => ({ ...f, dc_grupo: '' })); }} />}
        ativos={Object.values(filtro).filter(Boolean).length + Number(tipo !== 'produtos')}
        aoLimpar={limpar}
      >
        {DIMENSOES.map(([c, nome]) => (
          <FiltroLista key={c} rotulo={nome} todos={c === 'dc_griffe' ? 'Todas' : 'Todos'} largura={130} value={filtro[c]} onChange={(v) => setFiltro((f) => ({ ...f, [c]: v }))} opcoes={opcoes[c]} />
        ))}
      </PainelFiltros>

      {error && <p className="rounded-xl bg-neg-soft px-4 py-3 text-[13.5px] text-neg">Não foi possível carregar as compras. Atualize a página para tentar de novo.</p>}

      <section className="grid grid-cols-2 overflow-hidden rounded-2xl bg-sys text-sys-fg shadow-card sm:grid-cols-[1.4fr_1fr_1fr]" aria-label="Carteira">
        {faixa.map((c, i) => (
          <div key={c.titulo} className={cn('min-w-0 border-sys-fg/15 p-4 sm:p-5', i === 0 ? 'max-sm:col-span-2 max-sm:border-b sm:border-r' : i === 1 && 'border-r')}>
            <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.08em] text-sys-fg/70">{c.titulo}</p>
            {isLoading ? <Skeleton className="mt-2 h-8 w-28 bg-sys-fg/15" /> : (
              <p className={cn('mt-2 whitespace-nowrap font-bold leading-none tracking-[-0.035em] tabular', i === 0 ? 'text-[32px] sm:text-[36px]' : 'text-[22px] sm:text-[28px]')}>{c.valor}</p>
            )}
            <p className="mt-2 text-[12.5px] leading-4 text-sys-fg/75 tabular">{isLoading ? ' ' : c.nota}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Quadro titulo="Precisa de ação">
          {isLoading || carregandoFollows || carregandoImportacao ? <Espera linhas={5} /> : acoes.length === 0 ? (
            <p className="py-8 text-center text-[13.5px] text-muted-foreground">Nada pendente neste filtro.</p>
          ) : (
            <ul>
              {acoes.map((a) => {
                const conteudo = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{a.nome}</span>
                      <span className="block text-[12.5px] leading-4 text-muted-foreground">{a.nota}</span>
                    </span>
                    <span className="shrink-0 text-right tabular">
                      <span className="block whitespace-nowrap text-[14px] font-semibold">{compras(a.compras)}</span>
                      <span className="block whitespace-nowrap text-[12.5px] leading-4 text-muted-foreground">{plural(a.pecas, 'peça', 'peças')}</span>
                    </span>
                  </>
                );
                const classe = 'flex w-full items-center gap-3 py-2.5';
                return (
                  <li key={a.nome} className="border-t first:border-t-0">
                    {podeVer(a.tela) ? (
                      <Link to={a.rota} className={cn(classe, '-mx-2 w-[calc(100%+16px)] rounded-lg px-2 transition-colors hover:bg-muted')}>
                        {conteudo}
                        <ChevronRight className="h-4 w-4 shrink-0 text-subtle" aria-hidden="true" />
                      </Link>
                    ) : <div className={classe}>{conteudo}</div>}
                  </li>
                );
              })}
            </ul>
          )}
        </Quadro>

        <Quadro titulo="Onde está a carteira">
          {isLoading || carregandoImportacao ? <Espera linhas={6} /> : (
            <ul className="flex flex-1 flex-col justify-between gap-3">
              {etapas.map((e) => (
                <li key={e.nome} className="text-[13px]" title={`${e.nome}: ${inteiro(e.pecas)} peças em ${compras(e.compras)}`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate">{e.nome}</span>
                    <span className="shrink-0 tabular"><b className="font-semibold">{e.pecas ? inteiro(e.pecas) : '—'}</b> <span className="ml-1 inline-block w-9 text-right text-muted-foreground">{e.pecas ? parte(e.pecas) : ''}</span></span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-accent"><div className="h-full rounded-full bg-sys dark:bg-info" style={{ width: `${(e.pecas / maiorEtapa) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Quadro>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
        <h2 className="text-[17px] font-semibold tracking-[-0.015em]">Recebimento em {ano}</h2>
        <Alternar rotulo="Ano" valor={ano} opcoes={(anos.length ? anos : [ANO_INICIAL]).map((a) => [a, String(a)])} aoTrocar={setAno} />
      </div>

      <Card className="grid grid-cols-2 lg:grid-cols-4">
        {indicadores.map((k, i) => (
          <div key={k.titulo} className={cn('min-w-0 p-4 sm:px-5', i % 2 === 1 && 'border-l', i > 1 && 'max-lg:border-t', i === 2 && 'lg:border-l')}>
            <p className="rotulo truncate">{k.titulo}</p>
            {isLoading ? <Skeleton className="mt-1.5 h-7 w-20" /> : (
              <>
                <p className="mt-1 flex items-baseline gap-x-2 whitespace-nowrap text-[21px] font-semibold leading-7 tracking-[-0.02em] tabular max-sm:flex-col">{k.valor}<Variacao valor={k.var} className="text-[12.5px] font-medium tracking-normal max-sm:leading-5" /></p>
                <p className="text-[12.5px] text-subtle tabular">{k.antes} em {ano - 1}</p>
              </>
            )}
          </div>
        ))}
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Quadro
          titulo="Por mês, em mil peças"
          direita={
            <div className="flex flex-wrap gap-x-3 text-[12px] text-muted-foreground">
              <Ponto cor="bg-border-forte">{ano - 1}</Ponto>
              <Ponto cor="bg-sys dark:bg-info">{ano}</Ponto>
              {emAberto > 0 && <Ponto cor="bg-sys/40 dark:bg-info/40">em aberto</Ponto>}
            </div>
          }
        >
          {isLoading ? <Skeleton className="h-52 w-full" /> : <GraficoMeses meses={meses} ano={ano} />}
        </Quadro>

        <Quadro
          titulo={tresMaiores == null ? 'Por' : `3 maiores: ${formatPercent(tresMaiores)} das peças`}
          direita={<Alternar rotulo="Abrir por" valor={campo} opcoes={DIMENSOES.map(([c, n]) => [c, n])} aoTrocar={setCampo} />}
        >
          {isLoading ? <Espera linhas={7} /> : <TabelaAbertura key={campo} linhas={abertura} ano={ano} escolhido={filtro[campo]} aoEscolher={(nome) => escolher(campo, nome)} />}
        </Quadro>
      </div>

      <details className="text-[13px] text-muted-foreground">
        <summary className="cursor-pointer font-medium">Como calculamos</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 leading-5">
          <li>Carteira é a compra confirmada e ainda não recebida; em aberto, a que ainda não foi fechada. Compra excluída não entra.</li>
          <li>O ano e o mês são os da data de recebimento. FOB em dólar: o do pedido SAP e, sem ele, o negociado. FOB médio e PV médio (preço de varejo) são ponderados pelas peças.</li>
          <li>Onde está a carteira: do embarque em diante vale a etapa do Controle de Importação; antes disso, o FUP produto da compra.</li>
          <li>Pendência de produto e embarque pendente são as listas do Controle de Importação, do mês atual a 100 dias à frente.</li>
          <li>Fornecedor sem responder: follow-up aberto há mais de {DIAS_SEM_RESPOSTA} dias. Em aberto para fechar: delivery vencido ou em até {DIAS_PARA_FECHAR} dias.</li>
        </ul>
      </details>
    </div>
  );
}
