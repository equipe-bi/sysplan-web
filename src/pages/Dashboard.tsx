import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase, fetchPaginasParalelo } from '@/lib/supabase';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label, Select } from '@/components/ui/input';
import { PainelFiltros } from '@/components/ui/painel-filtros';
import { Skeleton } from '@/components/ui/misc';
import { cn, formatCompacto, formatDate, formatNumber, hojeISO } from '@/lib/utils';

interface LinhaRec {
  dt_recebimento: string | null;
  nr_quantidade: number | null;
  dc_canal: string | null;
  dc_grupo: string | null;
  dc_griffe: string | null;
}

/** AAAA-MM -> 'set/26' */
function rotuloMes(anoMes: string): string {
  const [ano, mes] = anoMes.split('-').map(Number);
  return `${new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}/${String(ano).slice(2)}`;
}

const pecas = (n: number) => `${formatNumber(n, 0)} ${n === 1 ? 'peça' : 'peças'}`;

/**
 * Follow-ups sem resposta, com a mesma regra da tela de Follow-up: fora os de compra excluída ou que não existe mais.
 * Sem FK entre as duas tabelas (dados antigos órfãos), a junção é feita aqui.
 */
async function contaFollowsAguardando() {
  const { count } = await supabase
    .from('followup_fornecedor')
    .select('cd_follow_forn', { count: 'exact', head: true })
    .is('dt_fim_followup', null);
  const follows = await fetchPaginasParalelo<{ cd_compra: number }>(
    (i, f) => supabase.from('followup_fornecedor').select('cd_compra').is('dt_fim_followup', null).order('cd_follow_forn').range(i, f),
    count ?? 0,
  );
  const cds = [...new Set(follows.map((f) => f.cd_compra).filter((c) => c > 0))];
  const blocos: number[][] = [];
  for (let i = 0; i < cds.length; i += 300) blocos.push(cds.slice(i, i + 300));
  const validas = new Set<number>();
  for (let i = 0; i < blocos.length; i += 6) {
    const respostas = await Promise.all(
      blocos.slice(i, i + 6).map((ids) => supabase.from('controle_compras').select('cd_compra, dc_status').in('cd_compra', ids).limit(1000)),
    );
    for (const { data, error } of respostas) {
      if (error) throw error;
      for (const c of data ?? []) if (c.dc_status !== 'EXCLUIDO') validas.add(c.cd_compra);
    }
  }
  return follows.filter((f) => validas.has(f.cd_compra)).length;
}

export default function Dashboard() {
  const [fCanal, setFCanal] = useState('');
  const [fGrupo, setFGrupo] = useState('');
  const [fGriffe, setFGriffe] = useState('');
  const hoje = hojeISO();
  const mesAtual = hoje.slice(0, 7);

  const { data: resumo } = useQuery({
    queryKey: ['dashboard_resumo'],
    queryFn: async () => {
      const [compras, abertas, followsAbertos] = await Promise.all([
        supabase.from('controle_compras').select('cd_compra', { count: 'exact', head: true }).neq('dc_status', 'EXCLUIDO'),
        supabase.from('controle_compras').select('cd_compra', { count: 'exact', head: true }).eq('dc_status', 'ABERTO'),
        contaFollowsAguardando(),
      ]);
      return {
        totalCompras: compras.count ?? 0,
        pedidosAbertos: abertas.count ?? 0,
        followsAbertos,
      };
    },
  });

  // Base de recebimento (para os gráficos): carregada uma vez e guardada
  const { data: linhas, isLoading: carregandoRec } = useQuery({
    queryKey: ['dashboard_recebimento'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { count } = await supabase
        .from('controle_compras')
        .select('cd_compra', { count: 'exact', head: true })
        .neq('dc_status', 'EXCLUIDO')
        .not('dt_recebimento', 'is', null);
      return fetchPaginasParalelo<LinhaRec>(
        (i, f) =>
          supabase
            .from('controle_compras')
            .select('dt_recebimento, nr_quantidade, dc_canal, dc_grupo, dc_griffe')
            .neq('dc_status', 'EXCLUIDO')
            .not('dt_recebimento', 'is', null)
            .order('dt_recebimento')
            .order('cd_compra')
            .range(i, f),
        count ?? 0,
      );
    },
  });

  const opcoes = (campo: keyof LinhaRec) =>
    [...new Set((linhas ?? []).map((l) => l[campo]).filter(Boolean))].sort() as string[];

  const filtradas = useMemo(() => {
    let r = linhas ?? [];
    if (fCanal) r = r.filter((l) => l.dc_canal === fCanal);
    if (fGrupo) r = r.filter((l) => l.dc_grupo === fGrupo);
    if (fGriffe) r = r.filter((l) => l.dc_griffe === fGriffe);
    return r;
  }, [linhas, fCanal, fGrupo, fGriffe]);

  // A receber = recebimento previsto de hoje em diante; o que já chegou só aparece nos gráficos
  const aReceber = (base: LinhaRec[]) => {
    let qtde = 0;
    let ultima = '';
    for (const l of base) {
      if (!l.dt_recebimento || l.dt_recebimento < hoje) continue;
      qtde += l.nr_quantidade ?? 0;
      if (l.dt_recebimento > ultima) ultima = l.dt_recebimento;
    }
    return { qtde, ultima };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const total = useMemo(() => aReceber(linhas ?? []), [linhas]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const noFiltro = useMemo(() => aReceber(filtradas), [filtradas]);

  const porMes = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of filtradas) {
      if (!l.dt_recebimento) continue;
      const chave = l.dt_recebimento.slice(0, 7);
      m.set(chave, (m.get(chave) ?? 0) + (l.nr_quantidade ?? 0));
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([mes, qtde]) => ({ mes, qtde }));
  }, [filtradas]);

  const porGriffe = useMemo(() => {
    const m = new Map<string, { qtde: number; ultima: string }>();
    for (const l of filtradas) {
      const g = l.dc_griffe || '(sem griffe)';
      const atual = m.get(g) ?? { qtde: 0, ultima: '' };
      atual.qtde += l.nr_quantidade ?? 0;
      if (l.dt_recebimento && l.dt_recebimento > atual.ultima) atual.ultima = l.dt_recebimento;
      m.set(g, atual);
    }
    return [...m.entries()]
      .map(([griffe, v]) => ({ griffe, ...v }))
      .sort((a, b) => b.qtde - a.qtde)
      .slice(0, 12);
  }, [filtradas]);

  const maxMes = Math.max(1, ...porMes.map((x) => x.qtde));
  const maxGriffe = Math.max(1, ...porGriffe.map((x) => x.qtde));

  // são anos de histórico: o gráfico abre no mês atual, com os últimos meses à esquerda
  const rolagem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const caixa = rolagem.current;
    const barra = caixa?.querySelector<HTMLElement>('[data-agora]');
    if (caixa) caixa.scrollLeft = barra ? barra.offsetLeft - caixa.clientWidth / 2 : caixa.scrollWidth;
  }, [porMes]);
  const mesAgora = porMes.find((x) => x.mes >= mesAtual)?.mes;

  const celulas = [
    { titulo: 'Peças a receber', valor: linhas && formatCompacto(total.qtde), linha: total.ultima ? `última chegada em ${formatDate(total.ultima)}` : 'nenhuma prevista' },
    { titulo: 'Pedidos em aberto', valor: resumo && formatNumber(resumo.pedidosAbertos, 0), linha: resumo && `de ${formatNumber(resumo.totalCompras, 0)} compras` },
    { titulo: 'Follow-ups', valor: resumo && formatNumber(resumo.followsAbertos, 0), linha: 'aguardando resposta' },
  ];

  return (
    <div className="space-y-4 md:space-y-5">
      <h1 className="titulo">Compras e importação</h1>

      <section className="grid grid-cols-2 overflow-hidden rounded-2xl bg-sys text-sys-fg shadow-card sm:grid-cols-3">
        {celulas.map((c, i) => (
          <div
            key={c.titulo}
            className={cn('flex min-w-0 flex-col border-sys-fg/15 p-4 sm:p-5', i === 0 ? 'col-span-2 border-b sm:col-span-1 sm:border-b-0 sm:border-r' : i === 1 && 'border-r')}
          >
            <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.1em] text-sys-fg/70 sm:text-[11px]">{c.titulo}</p>
            {c.valor === undefined ? (
              <Skeleton className="mt-2 h-8 w-24 bg-sys-fg/15" />
            ) : (
              <p className={cn('mt-2 whitespace-nowrap font-bold leading-none tracking-[-0.04em] tabular sm:text-[34px]', i === 0 ? 'text-[30px]' : 'text-[22px]')}>{c.valor}</p>
            )}
            <p className="mt-1.5 text-[12px] text-sys-fg/75 tabular">{c.valor === undefined ? '' : c.linha}</p>
          </div>
        ))}
      </section>

      <PainelFiltros titulo="Filtros do recebimento">
        <div className="w-48">
          <Label>Canal</Label>
          <Select value={fCanal} onChange={(e) => setFCanal(e.target.value)} placeholder="Todos" options={opcoes('dc_canal')} />
        </div>
        <div className="w-48">
          <Label>Grupo</Label>
          <Select value={fGrupo} onChange={(e) => setFGrupo(e.target.value)} placeholder="Todos" options={opcoes('dc_grupo')} />
        </div>
        <div className="w-48">
          <Label>Griffe</Label>
          <Select value={fGriffe} onChange={(e) => setFGriffe(e.target.value)} placeholder="Todas" options={opcoes('dc_griffe')} />
        </div>
      </PainelFiltros>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Recebimento por mês, em peças</CardTitle>
            <CardDescription>
              {noFiltro.qtde > 0 ? `${pecas(noFiltro.qtde)} a receber até ${formatDate(noFiltro.ultima)}, em destaque` : 'Nada a receber daqui para a frente'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {carregandoRec ? (
              <Skeleton className="h-72 w-full" />
            ) : porMes.length === 0 ? (
              <p className="py-20 text-center text-[13.5px] text-muted-foreground">Sem dados no filtro atual.</p>
            ) : (
              <div ref={rolagem} className="relative overflow-x-auto pb-2 scrollbar-thin">
                <div className="flex h-72 items-end gap-1.5" style={{ minWidth: porMes.length * 46 }}>
                  {porMes.map((x) => (
                    <div
                      key={x.mes}
                      data-agora={x.mes === mesAgora || undefined}
                      className="flex min-w-[40px] flex-1 flex-col items-center justify-end gap-1 tabular"
                      title={`${rotuloMes(x.mes)}: ${pecas(x.qtde)}`}
                    >
                      <span className="text-[10px] text-muted-foreground">{formatCompacto(x.qtde)}</span>
                      <div
                        className={cn('w-full rounded-t-[3px]', x.mes >= mesAtual ? 'bg-ink' : 'bg-border-forte')}
                        style={{ height: `${Math.max(2, (x.qtde / maxMes) * 236)}px` }}
                      />
                      <span className={cn('whitespace-nowrap text-[10px]', x.mes === mesAtual ? 'font-semibold text-foreground' : 'text-subtle')}>{rotuloMes(x.mes)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Recebimento por griffe, em peças</CardTitle>
            <CardDescription>As 12 maiores no histórico, com a última chegada</CardDescription>
          </CardHeader>
          <CardContent>
            {carregandoRec ? (
              <Skeleton className="h-72 w-full" />
            ) : porGriffe.length === 0 ? (
              <p className="py-20 text-center text-[13.5px] text-muted-foreground">Sem dados no filtro atual.</p>
            ) : (
              <ul className="space-y-2">
                {porGriffe.map((x) => (
                  <li key={x.griffe} className="flex items-center gap-3 text-[13px]" title={`${x.griffe}: ${pecas(x.qtde)}`}>
                    <span className="w-24 shrink-0 truncate sm:w-32">{x.griffe}</span>
                    <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-accent">
                      <span className="block h-full rounded-full bg-ink" style={{ width: `${(x.qtde / maxGriffe) * 100}%` }} />
                    </span>
                    <span className="w-14 shrink-0 text-right font-semibold tabular">{formatCompacto(x.qtde)}</span>
                    <span className="w-[70px] shrink-0 text-right text-[12px] text-subtle tabular">{x.ultima ? formatDate(x.ultima) : '—'}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
