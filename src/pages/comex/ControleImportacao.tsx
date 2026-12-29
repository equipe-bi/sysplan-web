import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, FileDown, RefreshCw } from 'lucide-react';
import { supabase, fetchAll } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { FiltroLista } from '@/components/ui/filtro';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/misc';
import { exportarExcel } from '@/lib/exportar';
import { etapaImportacao } from '@/lib/etapas-importacao';
import { anoMes, formatDate, formatMes, formatNumber } from '@/lib/utils';
import { COR_FASE, QuadroEtapas, type ResumoStatus } from './QuadroEtapas';

const INICIO = String(anoMes());
const FIM = String(anoMes(100));
const distintos = (linhas: any[], campo: string) =>
  [...new Set(linhas.map((l) => l[campo]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR')) as string[];

export default function ControleImportacao() {
  const { registraLog } = useAuth();

  const [canal, setCanal] = useState('');
  const [grupo, setGrupo] = useState('');
  const [griffe, setGriffe] = useState('');
  const [inicioRec, setInicioRec] = useState(INICIO);
  const [fimRec, setFimRec] = useState(FIM);
  const [escolha, setEscolha] = useState<string | null>(null);
  const [listaAberta, setListaAberta] = useState(false);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['analise_fup'],
    queryFn: async () =>
      fetchAll<any>((inicio, fim) =>
        supabase.from('vw_analise_fup_comex').select('*').order('cd_compra').range(inicio, fim),
      ),
  });

  const base = useMemo(
    () =>
      (data ?? [])
        .filter((x) => x.info_usar != null)
        .map((x) => ({ ...x, etapa: etapaImportacao(x.grupo_status, x.info_usar) })),
    [data],
  );
  const filtrados = useMemo(
    () =>
      base.filter(
        (x) =>
          (!canal || x.dc_canal === canal) &&
          (!grupo || x.dc_grupo === grupo) &&
          (!griffe || x.dc_griffe === griffe) &&
          (!inicioRec || Number(x.nr_anomes) >= Number(inicioRec)) &&
          (!fimRec || Number(x.nr_anomes) <= Number(fimRec)),
      ),
    [base, canal, grupo, griffe, inicioRec, fimRec],
  );

  const resumo = useMemo(() => {
    const mapa = new Map<string, ResumoStatus & { ordem: number }>();
    for (const r of filtrados) {
      const status = r.grupo_status ?? 'Sem status';
      const s = mapa.get(status) ?? { status, ...r.etapa, pecas: 0, compras: 0 };
      s.pecas += r.nr_quantidade ?? 0;
      s.compras += 1;
      mapa.set(status, s);
    }
    return [...mapa.values()].sort((x, y) => x.ordem - y.ordem);
  }, [filtrados]);

  // a escolha só vale enquanto a fase ou o status existir no que os filtros deixaram
  const ativa = resumo.some((s) => s.fase === escolha || s.status === escolha) ? escolha : null;
  const detalhe = useMemo(
    () => (ativa ? filtrados.filter((r) => r.etapa.fase === ativa || (r.grupo_status ?? 'Sem status') === ativa) : filtrados),
    [filtrados, ativa],
  );

  const meses = useMemo(
    () => [...new Set([...base.map((x) => String(x.nr_anomes)), INICIO, FIM])].sort().map((m) => [m, formatMes(m)] as [string, string]),
    [base],
  );
  const periodo = !inicioRec && !fimRec
    ? 'Todos os meses'
    : !fimRec ? `A partir de ${formatMes(inicioRec)}`
    : !inicioRec ? `Até ${formatMes(fimRec)}`
    : inicioRec === fimRec ? formatMes(inicioRec)
    : `${formatMes(inicioRec)} a ${formatMes(fimRec)}`;

  const { data: listaEntrega } = useQuery({
    queryKey: ['lista_entrega'],
    queryFn: async () =>
      fetchAll<any>((inicio, fim) =>
        supabase.from('vw_lista_entrega_origem').select('*').order('cd_pedido_sap').range(inicio, fim),
      ),
  });

  const mesesDelivery = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const l of listaEntrega ?? []) if (l.anomes_delivery) mapa.set(l.anomes_delivery, (mapa.get(l.anomes_delivery) ?? 0) + 1);
    return [...mapa.entries()].sort((x, y) => y[0].localeCompare(x[0]));
  }, [listaEntrega]);

  const exportarListaEntrega = (mesLista: string) => {
    const linhas = (listaEntrega ?? []).filter((l) => l.anomes_delivery === mesLista);
    exportarExcel(
      [
        { key: 'grupo', titulo: 'Grupo' }, { key: 'dc_linha', titulo: 'Linha' },
        { key: 'dc_griffe', titulo: 'Griffe' }, { key: 'dc_canal', titulo: 'Canal' },
        { key: 'dc_fornecedor', titulo: 'Fornecedor' }, { key: 'cd_material_pai', titulo: 'Material Pai' },
        { key: 'cd_pedido_fornecedor', titulo: 'PI' }, { key: 'cd_pedido_sap', titulo: 'Pedido SAP' },
        { key: 'nr_quantidade', titulo: 'Quantidade' }, { key: 'dt_recebimento', titulo: 'Recebimento' },
        { key: 'dc_modal', titulo: 'Modal' }, { key: 'dt_revised_delivery', titulo: 'Revised Delivery' },
        { key: 'lead_time', titulo: 'Lead Time' }, { key: 'avaliacao', titulo: 'Avaliação' },
      ],
      linhas,
      `SysPlan_ListaEntrega_${mesLista}`,
    );
    registraLog(`Comex - Lista Embarque ${mesLista} - Exportacao`);
    setListaAberta(false);
  };

  const exportarRelatorio = () => {
    exportarExcel(
      [
        { key: 'cd_compra', titulo: 'CD' }, { key: 'dc_canal', titulo: 'Canal' },
        { key: 'dc_grupo', titulo: 'Grupo' }, { key: 'dc_linha', titulo: 'Linha' },
        { key: 'dc_griffe', titulo: 'Griffe' }, { key: 'cd_material_pai', titulo: 'Material Pai' },
        { key: 'cd_pedido_sap', titulo: 'Pedido SAP' }, { key: 'nr_quantidade', titulo: 'Qtde' },
        { key: 'dt_recebimento', titulo: 'Recebimento' }, { key: 'dt_revised_delivery', titulo: 'Revised Delivery' },
        { key: 'dc_modal', titulo: 'Modal' }, { key: 'processo_calc', titulo: 'Processo' },
        { key: 'status_calc', titulo: 'Status' }, { key: 'grupo_status', titulo: 'Grupo Status' },
      ],
      filtrados,
      `SysPlan_ControleImportacao_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      'Base',
    );
    registraLog('Comex - Relatorio - Exportacao');
  };

  const colunas: Coluna<any>[] = [
    {
      key: 'etapa',
      titulo: 'Etapa',
      valor: (r) => `${r.etapa.nome} ${r.status_calc ?? ''}`,
      render: (r) => <Badge title={r.status_calc ?? undefined} className={COR_FASE[r.etapa.fase as keyof typeof COR_FASE].suave}>{r.etapa.nome}</Badge>,
    },
    { key: 'cd_compra', titulo: 'CD' },
    { key: 'dc_canal', titulo: 'Canal' },
    { key: 'dc_grupo', titulo: 'Grupo' },
    { key: 'dc_linha', titulo: 'Linha' },
    { key: 'dc_griffe', titulo: 'Griffe' },
    { key: 'cd_material_pai', titulo: 'Material Pai' },
    { key: 'cd_pedido_sap', titulo: 'Pedido SAP' },
    { key: 'nr_quantidade', titulo: 'Qtde', render: (r) => <span className="font-medium">{formatNumber(r.nr_quantidade, 0)}</span> },
    { key: 'dt_revised_delivery', titulo: 'Delivery', render: (r) => formatDate(r.dt_revised_delivery) },
    { key: 'dt_recebimento', titulo: 'Recebimento', render: (r) => formatDate(r.dt_recebimento) },
    { key: 'dc_modal', titulo: 'Modal' },
    { key: 'processo_calc', titulo: 'Processo' },
    // o que o fornecedor respondeu; nas outras etapas o status já é a própria etapa
    { key: 'status_calc', titulo: 'Status fornecedor', valor: (r) => (r.info_usar === 1 ? r.status_calc : ''), render: (r) => (r.info_usar === 1 ? r.status_calc : '') },
  ];

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Controle de Importação">
        <Acao icone={RefreshCw} rotulo="Atualizar" soIcone onClick={() => refetch()} />
        <Acao icone={CalendarDays} rotulo="Lista de entrega" onClick={() => setListaAberta(true)} />
        <Acao icone={FileDown} rotulo="Relatório" onClick={exportarRelatorio} />
      </Cabecalho>

      <DataTable
        filtros={
          <>
            <FiltroLista rotulo="Canal" value={canal} onChange={setCanal} opcoes={distintos(base, 'dc_canal')} />
            <FiltroLista rotulo="Grupo" value={grupo} onChange={setGrupo} opcoes={distintos(base, 'dc_grupo')} />
            <FiltroLista rotulo="Griffe" value={griffe} onChange={setGriffe} opcoes={distintos(base, 'dc_griffe')} />
            <FiltroLista rotulo="Recebimento de" largura={118} value={inicioRec} onChange={setInicioRec} opcoes={meses} />
            <FiltroLista rotulo="Recebimento até" largura={118} value={fimRec} onChange={setFimRec} opcoes={meses} />
          </>
        }
        filtrosAtivos={[canal, grupo, griffe, ativa].filter(Boolean).length + Number(inicioRec !== INICIO) + Number(fimRec !== FIM)}
        aoLimparFiltros={() => {
          for (const limpar of [setCanal, setGrupo, setGriffe]) limpar('');
          setEscolha(null);
          setInicioRec(INICIO);
          setFimRec(FIM);
        }}
        faixa={<QuadroEtapas resumo={resumo} periodo={periodo} escolha={ativa} aoEscolher={setEscolha} carregando={isLoading} />}
        colunas={colunas}
        dados={detalhe}
        carregando={isLoading}
        rowKey={(r) => r.cd_compra}
      />

      <Dialog open={listaAberta} onOpenChange={setListaAberta}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Lista de entrega na origem</DialogTitle></DialogHeader>
          <p className="text-[13.5px] text-muted-foreground">{mesesDelivery.length ? 'Escolha o mês do delivery para baixar a planilha.' : 'Nenhuma entrega na lista.'}</p>
          <div className="grid grid-cols-3 gap-2">
            {mesesDelivery.map(([mes, n]) => (
              <button key={mes} type="button" onClick={() => exportarListaEntrega(mes)} className="rounded-[10px] border bg-card px-3 py-2 text-left transition-colors hover:bg-muted">
                <span className="block text-[13.5px] font-medium">{formatMes(mes)}</span>
                <span className="block text-[12px] text-muted-foreground tabular">{formatNumber(n, 0)} {n === 1 ? 'linha' : 'linhas'}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
