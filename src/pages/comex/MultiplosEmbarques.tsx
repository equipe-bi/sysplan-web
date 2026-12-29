import { useDeferredValue, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, fetchAll } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { SearchInput } from '@/components/ui/search-input';
import { exportarExcel } from '@/lib/exportar';
import { montarGrupos, type LinhaMultiplo, type Situacao } from '@/lib/multiplos-embarques';
import { cn, formatNumber } from '@/lib/utils';
import { COLUNAS_EMBARQUE, COLUNAS_GRUPO, GrupoEmbarques } from './GrupoEmbarques';

const SITUACOES: { id: Situacao; nome: string; dica: string; cheia: string; suave: string }[] = [
  { id: 'falta', nome: 'Falta preencher', dica: 'sem pedido ajustado', cheia: 'bg-warn', suave: 'bg-warn-soft text-warn' },
  { id: 'abrir', nome: 'Compra a abrir', dica: 'ajustado, sem compra', cheia: 'bg-info', suave: 'bg-info-soft text-info' },
  { id: 'aberta', nome: 'Compra aberta', dica: 'ajustado e com compra', cheia: 'bg-pos', suave: 'bg-pos-soft text-pos' },
  { id: 'antigo', nome: 'Antigos', dica: 'fora do FUP, sem compra', cheia: 'bg-subtle', suave: 'bg-accent text-foreground' },
];
const POR_VEZ = 30;
const CAMPOS_COMPRA = 'cd_compra, cd_pedido_sap, cd_material_pai, nr_quantidade, dt_recebimento, dc_fornecedor, dc_griffe, dc_status';

/** Consulta por lista de códigos em blocos, para o endereço não estourar */
async function porCodigos(codigos: string[], consultar: (bloco: string[]) => (inicio: number, fim: number) => PromiseLike<{ data: any[] | null; error: any }>) {
  const unicos = [...new Set(codigos.filter(Boolean))];
  const blocos: string[][] = [];
  for (let i = 0; i < unicos.length; i += 150) blocos.push(unicos.slice(i, i + 150));
  return (await Promise.all(blocos.map((b) => fetchAll<any>(consultar(b))))).flat();
}

const plural = (n: number, um: string, varios: string) => `${formatNumber(n, 0)} ${n === 1 ? um : varios}`;

export default function MultiplosEmbarques() {
  const { podeEditar, registraLog } = useAuth();
  const editavel = podeEditar('multiplos_embarques');
  const qc = useQueryClient();
  const [escolha, setEscolha] = useState<Situacao | null>(null);
  const [busca, setBusca] = useState('');
  const [mostrar, setMostrar] = useState(POR_VEZ);
  const [salvando, setSalvando] = useState<number[]>([]);
  const procurado = useDeferredValue(busca.trim().toUpperCase());

  // toda abertura da tela identifica os novos antes de ler; quem só vê recebe o que já foi identificado
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['multiplos_depara'],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async () => {
      if (editavel) {
        const { data: novos, error } = await supabase.rpc('fn_alimentar_depara_multiplos_embarques');
        if (error) toast.error(`Não deu para identificar os novos: ${error.message}`);
        else if (novos > 0) {
          toast.success(plural(novos, 'embarque novo identificado.', 'embarques novos identificados.'));
          registraLog('Comex - Multiplos Embarques - Identificar', 0, '', `${novos} inseridos`);
        }
      }
      const depara = await fetchAll<any>((i, f) => supabase.from('prm_depara_pedido_multiplos_embarques').select('*').order('codigo').range(i, f));
      const semAjuste = depara.filter((d) => !String(d.cd_pedido_sap_ajuste ?? '').trim()).map((d) => String(d.cd_pedido_sap ?? '')).filter((p) => /^\w+$/.test(p));
      const [fup, ajustadas, candidatas] = await Promise.all([
        porCodigos(depara.map((d) => d.cd_pedido_sap), (b) => (i, f) =>
          supabase
            .from('ext_fup_comex')
            .select('cd_pedido_sap, cd_material_pai, cd_embarque, nr_quantidade, dc_status_comex, dt_previsao_embarque, dt_embarque_real, dt_previsao_atraque, dt_atraque_real')
            .in('cd_pedido_sap', b).order('id').range(i, f)),
        porCodigos(depara.map((d) => String(d.cd_pedido_sap_ajuste ?? '').trim()), (b) => (i, f) =>
          supabase.from('controle_compras').select(CAMPOS_COMPRA).in('cd_pedido_sap', b).order('cd_compra').range(i, f)),
        // compras já abertas com alguma letra do pedido, para sugerir o ajuste
        porCodigos(semAjuste, (b) => (i, f) =>
          supabase.from('controle_compras').select(CAMPOS_COMPRA).or(b.map((p) => `cd_pedido_sap.like.${p}*`).join(',')).order('cd_compra').range(i, f)),
      ]);
      const compras = [...new Map([...ajustadas, ...candidatas].map((c) => [c.cd_compra, c])).values()].filter((c) => c.dc_status !== 'EXCLUIDO');
      return montarGrupos(depara, fup, compras);
    },
  });

  const grupos = useMemo(() => data ?? [], [data]);
  const linhas = useMemo(() => grupos.flatMap((g) => g.linhas), [grupos]);
  const quantos = (s: Situacao) => linhas.filter((l) => l.situacao === s).length;
  const ativa = escolha && linhas.some((l) => l.situacao === escolha) ? escolha : null;

  const filtrados = useMemo(
    () =>
      grupos.filter(
        (g) =>
          (!ativa || g.linhas.some((l) => l.situacao === ativa)) &&
          (!procurado ||
            [g.pedido, g.material, g.fornecedor, g.griffe, ...g.linhas.flatMap((l) => [l.cd_embarque, l.cd_pedido_sap_ajuste, l.compra?.cd_compra])]
              .some((v) => String(v ?? '').toUpperCase().includes(procurado))),
      ),
    [grupos, ativa, procurado],
  );

  const gravar = useMutation({
    mutationFn: async (ajustes: { linha: LinhaMultiplo; valor: string }[]) => {
      const novos = new Map(ajustes.map((a) => [a.linha.codigo, a.valor.trim()]));
      for (const { linha, valor } of ajustes) {
        const igual = valor.trim() && linhas.find((l) => l.codigo !== linha.codigo && l.cd_material_pai === linha.cd_material_pai && (novos.get(l.codigo) ?? l.cd_pedido_sap_ajuste) === valor.trim());
        if (igual) throw new Error(`O pedido ${valor.trim()} já está no embarque ${igual.cd_embarque}.`);
      }
      setSalvando([...novos.keys()]);
      for (const { linha } of ajustes) {
        const valor = novos.get(linha.codigo)!;
        const { data: gravadas, error } = await supabase
          .from('prm_depara_pedido_multiplos_embarques')
          .update({ cd_pedido_sap_ajuste: valor || null })
          .eq('codigo', linha.codigo)
          .select('codigo');
        if (error) throw error;
        if (!gravadas?.length) throw new Error(`O embarque ${linha.cd_embarque} não está mais na lista. Atualize a tela.`);
        registraLog('Comex - Multiplos Embarques - Ajuste', linha.codigo, linha.cd_pedido_sap_ajuste ?? '', valor, 'cd_pedido_sap_ajuste');
      }
      return ajustes.length === 1 && !ajustes[0].valor.trim();
    },
    onSuccess: (removido, ajustes) =>
      toast.success(removido ? 'Pedido ajustado removido.' : plural(ajustes.length, 'pedido ajustado salvo.', 'pedidos ajustados salvos.')),
    onError: (e: any) => toast.error(e?.message ?? String(e)),
    onSettled: async () => {
      qc.invalidateQueries({ queryKey: ['analise_fup'] });
      await qc.invalidateQueries({ queryKey: ['multiplos_depara'] });
      setSalvando([]);
    },
  });

  const exportarPendentes = async () => {
    const { data: pend, error } = await supabase.from('vw_multiplos_embarques_pendentes').select('*');
    if (error) {
      toast.error(error.message);
      return;
    }
    exportarExcel(
      [
        { key: 'cd_pedido_sap', titulo: 'Pedido SAP' }, { key: 'cd_material_pai', titulo: 'Material Pai' },
        { key: 'cd_pedido_sap_ajuste', titulo: 'Pedido Ajuste' }, { key: 'cd_embarque', titulo: 'Embarque' },
        { key: 'dc_status_comex', titulo: 'Status Comex' }, { key: 'rec_fup', titulo: 'Rec FUP' },
        { key: 'qtde_fup', titulo: 'Qtde FUP' }, { key: 'dc_comprador', titulo: 'Comprador' },
        { key: 'rec_compra', titulo: 'Rec Compra' },
      ],
      pend ?? [],
      `SysPlan_MultiplosEmbarques_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
    );
    registraLog('Comex - Multiplos Embarques - Exportacao');
  };

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Múltiplos Embarques" dica="Pedidos SAP que vieram em mais de um embarque">
        <Acao icone={RefreshCw} rotulo="Atualizar" soIcone loading={isFetching && !isLoading} onClick={() => refetch()} />
        <Acao icone={FileDown} rotulo="Pendentes de abertura" onClick={exportarPendentes} />
      </Cabecalho>

      <section className="grid gap-3 lg:grid-cols-[216px_minmax(0,1fr)]" aria-label="Situação dos embarques">
        <div className="flex items-end justify-between gap-3 rounded-2xl bg-sys p-4 text-sys-fg shadow-card sm:px-5 lg:flex-col lg:items-start lg:justify-center lg:gap-1.5">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-sys-fg/70">Pedidos divididos</p>
            {isLoading ? <Skeleton className="mt-2 h-8 w-16 bg-sys-fg/15" /> : <p className="mt-2 text-[30px] font-bold leading-none tracking-[-0.035em] tabular">{formatNumber(grupos.length, 0)}</p>}
          </div>
          <p className="text-[12.5px] leading-[18px] text-sys-fg/75 tabular">{isLoading ? ' ' : `em ${plural(linhas.length, 'embarque', 'embarques')}`}</p>
        </div>

        <div className="grid min-w-0 grid-cols-2 gap-1 rounded-2xl border bg-card p-2 shadow-card md:grid-cols-4 md:gap-0 md:p-3">
          {SITUACOES.map((s, i) => {
            const n = quantos(s.id);
            return (
              <div key={s.id} className={cn('min-w-0', i > 0 && 'md:border-l md:pl-2', i < 3 && 'md:pr-2')}>
                <button
                  type="button"
                  disabled={!n}
                  aria-pressed={ativa === s.id}
                  onClick={() => {
                    setEscolha(ativa === s.id ? null : s.id);
                    setMostrar(POR_VEZ);
                  }}
                  className={cn('h-full w-full rounded-lg px-2.5 py-2 text-left transition-colors', ativa === s.id ? s.suave : 'enabled:hover:bg-muted')}
                >
                  <span className="flex items-center gap-1.5">
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', s.cheia)} />
                    <span className={cn('rotulo truncate', ativa === s.id && 'text-current')}>{s.nome}</span>
                  </span>
                  {isLoading ? <Skeleton className="mt-1.5 h-6 w-12" /> : <span className={cn('mt-1 block text-[20px] font-semibold leading-6 tracking-[-0.02em] tabular', !n && 'text-subtle')}>{formatNumber(n, 0)}</span>}
                  <span className={cn('mt-0.5 block truncate text-[12px] leading-4', ativa !== s.id && 'text-muted-foreground')}>{s.dica}</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="w-full sm:w-[340px]">
          <SearchInput
            aria-label="Pesquisar"
            placeholder="Pedido, material, embarque ou CD"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setMostrar(POR_VEZ);
            }}
            onClear={() => setBusca('')}
          />
        </div>
        {!isLoading && (
          <p className="text-[12.5px] text-muted-foreground tabular">
            {plural(filtrados.length, 'pedido', 'pedidos')}, {plural(filtrados.reduce((t, g) => t + g.linhas.length, 0), 'embarque', 'embarques')}
          </p>
        )}
      </div>

      <div className="rounded-2xl border bg-card shadow-card max-lg:overflow-hidden">
        <div className={cn('sticky top-0 z-10 hidden rounded-t-2xl bg-card lg:grid [.topo-unico_&]:top-16', COLUNAS_GRUPO)} aria-hidden="true">
          <span className="rotulo px-4 py-2.5">Pedido SAP original</span>
          <div className={cn('grid gap-x-3 px-4 py-2.5', COLUNAS_EMBARQUE)}>
            <span className="rotulo">Processo</span>
            <span className="rotulo">Comex</span>
            <span className="rotulo">Embarque</span>
            <span className="rotulo">Atraque</span>
            <span className="rotulo text-right">Peças</span>
            <span className="rotulo pl-3">Pedido ajustado</span>
            <span className="rotulo">Compra</span>
          </div>
        </div>
        {isLoading && Array.from({ length: 5 }, (_, i) => <div key={i} className="border-t p-4 first:border-t-0"><Skeleton className="h-14" /></div>)}
        {!isLoading && !filtrados.length && (
          <p className="border-t px-4 py-12 text-center text-[13.5px] text-muted-foreground">{grupos.length ? 'Nenhum pedido com essa pesquisa.' : 'Nenhum pedido com mais de um embarque.'}</p>
        )}
        {filtrados.slice(0, mostrar).map((g) => (
          <GrupoEmbarques
            key={g.chave}
            grupo={g}
            escolha={ativa}
            editavel={editavel}
            salvando={salvando}
            aoSalvar={(linha, valor) => gravar.mutateAsync([{ linha, valor }])}
            aoSalvarTodos={(faltam) => gravar.mutate(faltam.map((linha) => ({ linha, valor: linha.sugestao })))}
          />
        ))}
        {filtrados.length > mostrar && (
          <div className="border-t p-3 text-center">
            <Button variant="ghost" onClick={() => setMostrar((m) => m + POR_VEZ)}>Mostrar mais {Math.min(POR_VEZ, filtrados.length - mostrar)}</Button>
          </div>
        )}
      </div>
    </div>
  );
}
