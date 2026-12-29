import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, FileDown, RefreshCw, X } from 'lucide-react';
import { supabase, fetchAll } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { FiltroLista } from '@/components/ui/filtro';
import { PainelFiltros } from '@/components/ui/painel-filtros';
import { DataTable } from '@/components/DataTable';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { COLUNAS_BASE, COLUNAS_COMEX, COLUNAS_PRODUTO, chavePedido, montarRelatorio, type LinhaImportacao } from '@/lib/controle-importacao';
import { gerarControleImportacao } from '@/lib/controle-importacao-excel';
import { avisarFalhaExcel } from '@/lib/excel';
import { baixarBlob } from '@/lib/followup-excel';
import { exportarExcel } from '@/lib/exportar';
import { formatMes, formatNumber, hojeISO } from '@/lib/utils';
import { ListaPendencias, ResumoImportacao, colunasTela } from './AbasImportacao';
import { FIM, INICIO, useAnaliseFup } from './useAnaliseFup';

const COLUNAS_TELA = colunasTela(COLUNAS_BASE);
const SEM_ENTREGAS = new Map<string, string>();
const distintos = (linhas: any[], campo: string) =>
  [...new Set(linhas.map((l) => l[campo]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR')) as string[];

export default function ControleImportacao() {
  const { registraLog } = useAuth();

  const [canal, setCanal] = useState('');
  const [grupo, setGrupo] = useState('');
  const [griffe, setGriffe] = useState('');
  const [inicioRec, setInicioRec] = useState(INICIO);
  const [fimRec, setFimRec] = useState(FIM);
  const [aba, setAba] = useState('resumo');
  const [escolha, setEscolha] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const [listaAberta, setListaAberta] = useState(false);

  const { base, isLoading, refetch } = useAnaliseFup();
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

  // o FUP Comex não traz a entrega na origem: a do que ainda vai embarcar vem do acompanhamento do despachante
  const pedidosAEmbarcar = useMemo(
    () => [...new Set(base.filter((r) => !r.entrega_calc && !r.embarque_calc && r.cd_pedido_sap).map((r) => r.cd_pedido_sap!))].sort(),
    [base],
  );
  const { data: entregas } = useQuery({
    queryKey: ['entregas_origem', pedidosAEmbarcar],
    enabled: pedidosAEmbarcar.length > 0,
    queryFn: async () => {
      const linhas = await fetchAll<any>((inicio, fim) =>
        supabase.from('vw_resumo_fup_despachante').select('cd_pedido_sap, cd_material_pai, dt_entrega_origem')
          .in('cd_pedido_sap', pedidosAEmbarcar).not('dt_entrega_origem', 'is', null).order('cd_pedido_sap').order('cd_material_pai').range(inicio, fim),
      );
      return new Map<string, string>(linhas.map((l) => [chavePedido(l), l.dt_entrega_origem]));
    },
  });

  const rel = useMemo(() => montarRelatorio(filtrados, entregas ?? SEM_ENTREGAS, hojeISO()), [filtrados, entregas]);

  // a escolha só vale enquanto a fase ou o status existir no que os filtros deixaram
  const ativo = rel.resumo.find((s) => s.fase === escolha || s.status === escolha);
  const detalhe = useMemo(
    () => (ativo ? filtrados.filter((r) => r.etapa.fase === escolha || (r.grupo_status ?? 'Sem status') === escolha) : filtrados),
    [filtrados, ativo, escolha],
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

  const exportarRelatorio = async () => {
    setGerando(true);
    try {
      const despachante = await fetchAll<any>((inicio, fim) =>
        supabase.from('acompanhamento_importacoes').select('*').order('dt_recebimento', { ascending: false }).order('id').range(inicio, fim),
      );
      const contexto = [
        `Recebimento: ${periodo.charAt(0).toLowerCase()}${periodo.slice(1)}`,
        ...([['Canal', canal], ['Grupo', grupo], ['Griffe', griffe]] as const).filter(([, v]) => v).map(([nome, v]) => `${nome}: ${v}`),
        `Gerado em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`,
      ].join('  ·  ');
      baixarBlob(await gerarControleImportacao(rel, despachante, contexto), `SysPlan_ControleImportacao_${hojeISO().replace(/-/g, '')}.xlsx`);
      registraLog('Comex - Relatorio - Exportacao');
    } catch (e) {
      avisarFalhaExcel('Não foi possível gerar o relatório', e);
    } finally {
      setGerando(false);
    }
  };

  const abrirNaBase = (valor: string) => {
    setEscolha(valor);
    setAba('base');
  };

  const pendencias = [...rel.produto, rel.comex];

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Controle de Importação">
        <Acao icone={RefreshCw} rotulo="Atualizar" soIcone onClick={() => refetch()} />
        <Acao icone={CalendarDays} rotulo="Lista de entrega" onClick={() => setListaAberta(true)} />
        <Acao icone={FileDown} rotulo="Relatório" loading={gerando} disabled={isLoading} onClick={exportarRelatorio} />
      </Cabecalho>

      <PainelFiltros
        ativos={[canal, grupo, griffe].filter(Boolean).length + Number(inicioRec !== INICIO) + Number(fimRec !== FIM)}
        aoLimpar={() => {
          for (const limpar of [setCanal, setGrupo, setGriffe]) limpar('');
          setInicioRec(INICIO);
          setFimRec(FIM);
        }}
      >
        <FiltroLista rotulo="Canal" value={canal} onChange={setCanal} opcoes={distintos(base, 'dc_canal')} />
        <FiltroLista rotulo="Grupo" value={grupo} onChange={setGrupo} opcoes={distintos(base, 'dc_grupo')} />
        <FiltroLista rotulo="Griffe" value={griffe} onChange={setGriffe} opcoes={distintos(base, 'dc_griffe')} />
        <FiltroLista rotulo="Recebimento de" largura={118} value={inicioRec} onChange={setInicioRec} opcoes={meses} />
        <FiltroLista rotulo="Recebimento até" largura={118} value={fimRec} onChange={setFimRec} opcoes={meses} />
      </PainelFiltros>

      <Tabs value={aba} onValueChange={setAba}>
        <TabsList aria-label="Partes do relatório">
          <TabsTrigger value="resumo">Resumo</TabsTrigger>
          {pendencias.map((p) => (
            <TabsTrigger key={p.id} value={p.id}>
              {p.nome} <span className="text-[12px] text-subtle tabular">{isLoading ? '' : p.linhas.length}</span>
            </TabsTrigger>
          ))}
          <TabsTrigger value="base">Base</TabsTrigger>
        </TabsList>
        <TabsContent value="resumo">
          <ResumoImportacao rel={rel} periodo={periodo} aoEscolher={abrirNaBase} carregando={isLoading} />
        </TabsContent>
        {pendencias.map((p) => (
          <TabsContent key={p.id} value={p.id}>
            <ListaPendencias aba={p} colunas={p === rel.comex ? COLUNAS_COMEX : COLUNAS_PRODUTO} consolidacao={p === rel.comex ? rel.consolidacao : undefined} carregando={isLoading} />
          </TabsContent>
        ))}
        <TabsContent value="base">
          <DataTable
            faixa={
              ativo && (
                <button type="button" onClick={() => setEscolha(null)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-[13px] font-medium shadow-card transition-colors hover:bg-muted">
                  {ativo.fase === escolha ? ativo.fase : ativo.nome} <X className="h-3.5 w-3.5 text-subtle" aria-label="Tirar o filtro" />
                </button>
              )
            }
            colunas={COLUNAS_TELA}
            dados={detalhe}
            carregando={isLoading}
            rowKey={(r) => r.cd_compra}
            autofiltro
          />
        </TabsContent>
      </Tabs>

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
