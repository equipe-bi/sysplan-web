import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarSearch, FileDown, RefreshCw, Ship } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, fetchAll } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/ui/confirm';
import { FiltroTexto } from '@/components/ui/filtro';
import { Badge } from '@/components/ui/misc';
import { exportarExcel } from '@/lib/exportar';
import { formatDate, formatNumber, anoMes, cn } from '@/lib/utils';

/**
 * Lançar no Acompanhamento (Followup Agente de Carga)
 * ----------------------------------------------------
 * Alimenta o Followup Agente de Carga a partir da lista de compras Web.
 * Regra (check chave MaterialPai + Pedido SAP):
 *  - "Já lançado": a chave (pedido_sap + material_pai) já existe no acompanhamento.
 *  - "Erro de Preenchimento": Material Pai (8 caracteres) ou Pedido SAP (10 dígitos)
 *    fora do padrão — não pode ser lançado.
 *  - "A lançar": preenchido corretamente, modal marcado para lançar e ainda não lançado.
 *  - "Modal não lançável": válido mas o modal não está marcado no parâmetro.
 * Só vão as linhas "A lançar" que a pessoa marcar.
 * Os modais a lançar são configuráveis em Administração → Parâmetros (Modais a Lançar).
 */

type StatusPreench = 'Já lançado' | 'A lançar' | 'Erro de Preenchimento' | 'Modal não lançável';

const CORES: Record<StatusPreench, 'success' | 'default' | 'destructive' | 'secondary'> = {
  'Já lançado': 'secondary',
  'A lançar': 'success',
  'Erro de Preenchimento': 'destructive',
  'Modal não lançável': 'default',
};

const materialOk = (v: string | null) => !!v && /^[A-Za-z0-9]{8}$/.test(v.trim());
const pedidoOk = (v: string | null) => !!v && /^\d{10}$/.test(v.trim());

export default function LancarAcompanhamento() {
  const { podeEditar, registraLog } = useAuth();
  const editavel = podeEditar('lancar_acompanhamento');
  const qc = useQueryClient();

  const [anoMesBusca, setAnoMesBusca] = useState(String(anoMes(0)));
  const [buscado, setBuscado] = useState(false);
  const [kpiSel, setKpiSel] = useState<StatusPreench | ''>('');
  const [marcadas, setMarcadas] = useState<Set<number | string>>(new Set());

  // Parâmetro de modais a lançar (se a tabela ainda não existir, cai no fallback)
  const { data: modais } = useQuery({
    queryKey: ['prm_modal_lancamento'],
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from('prm_modal_lancamento').select('*');
      if (error) return null; // tabela ausente → fallback
      return data as { dc_modal: string; lancar: boolean }[];
    },
  });
  const modalLanca = (m: string | null) => {
    const modal = (m ?? '').toUpperCase().trim();
    if (!modais) return !modal.startsWith('ROAD'); // fallback: tudo menos ROAD
    return modais.find((x) => x.dc_modal === modal)?.lancar ?? false;
  };

  // Responsável por grupo+canal (cluster comprador)
  const { data: clusters } = useQuery({
    queryKey: ['prm_cluster_comprador'],
    queryFn: async () => {
      const { data, error } = await supabase.from('prm_cluster_comprador').select('dc_grupo, dc_canal, dc_comprador');
      if (error) throw error;
      return data as { dc_grupo: string; dc_canal: string; dc_comprador: string }[];
    },
  });
  const responsavelDe = (grupo: string | null, canal: string | null) =>
    (clusters ?? []).find((c) => c.dc_grupo === grupo && c.dc_canal === canal)?.dc_comprador ?? '';

  const { data: preview, isLoading, refetch } = useQuery({
    queryKey: ['lancar_preview', anoMesBusca],
    enabled: buscado,
    queryFn: async () => {
      const ini = `${anoMesBusca.slice(0, 4)}-${anoMesBusca.slice(4, 6)}-01`;
      const y = Number(anoMesBusca.slice(0, 4));
      const m = Number(anoMesBusca.slice(4, 6));
      const fim = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;

      const compras = await fetchAll<any>((i, f) =>
        supabase
          .from('controle_compras')
          .select('cd_compra, dc_grupo, dc_canal, dc_fornecedor, cd_material_pai, cd_pedido_fornecedor, cd_pedido_sap, nr_quantidade, dc_modal, dt_revised_delivery, dt_recebimento')
          .neq('dc_status', 'EXCLUIDO')
          .gte('dt_revised_delivery', ini)
          .lt('dt_revised_delivery', fim)
          .order('dt_revised_delivery')
          .range(i, f),
      );

      // Chaves já no acompanhamento (check MaterialPai + Pedido SAP)
      const jaSet = new Set<string>();
      const chaves = [...new Set(compras.map((c) => `${c.cd_pedido_sap ?? ''}${c.cd_material_pai ?? ''}`).filter((k) => k))];
      for (let i = 0; i < chaves.length; i += 300) {
        const { data: bloco } = await supabase
          .from('acompanhamento_importacoes')
          .select('chave')
          .in('chave', chaves.slice(i, i + 300));
        for (const r of bloco ?? []) jaSet.add(r.chave);
      }

      return compras.map((c) => {
        const chave = `${c.cd_pedido_sap ?? ''}${c.cd_material_pai ?? ''}`;
        const preenchOk = materialOk(c.cd_material_pai) && pedidoOk(c.cd_pedido_sap);
        let status: StatusPreench;
        if (jaSet.has(chave)) status = 'Já lançado';
        else if (!preenchOk) status = 'Erro de Preenchimento';
        else if (!modalLanca(c.dc_modal)) status = 'Modal não lançável';
        else status = 'A lançar';
        return {
          ...c,
          status_preenchimento: status,
          lancar: status === 'A lançar' ? 'Sim' : 'Não',
          responsavel: responsavelDe(c.dc_grupo, c.dc_canal),
        };
      });
    },
  });

  const kpis = useMemo(() => {
    const m = new Map<StatusPreench, number>();
    for (const r of preview ?? []) m.set(r.status_preenchimento, (m.get(r.status_preenchimento) ?? 0) + 1);
    return m;
  }, [preview]);

  const filtrados = useMemo(
    () => (kpiSel ? (preview ?? []).filter((r) => r.status_preenchimento === kpiSel) : preview ?? []),
    [preview, kpiSel],
  );
  const aLancar = useMemo(() => (preview ?? []).filter((r) => r.status_preenchimento === 'A lançar'), [preview]);

  const escolhidas = useMemo(() => aLancar.filter((r) => marcadas.has(r.cd_compra)), [aLancar, marcadas]);

  const lancar = useMutation({
    mutationFn: async () => {
      // a lista pode estar aberta há um tempo: o que outra pessoa lançou nesse meio-tempo não vai de novo
      const jaLancadas = new Set<string>();
      for (let i = 0; i < escolhidas.length; i += 300) {
        const { data, error } = await supabase
          .from('acompanhamento_importacoes')
          .select('chave')
          .in('chave', escolhidas.slice(i, i + 300).map((c) => `${c.cd_pedido_sap}${c.cd_material_pai}`));
        if (error) throw error;
        for (const r of data ?? []) jaLancadas.add(r.chave);
      }
      const aEnviar = escolhidas.filter((c) => !jaLancadas.has(`${c.cd_pedido_sap}${c.cd_material_pai}`));
      if (aEnviar.length === 0) throw new Error('O que está marcado já foi lançado.');
      const registros = aEnviar.map((c) => ({
        cd_compra: c.cd_compra,
        dc_grupo: c.dc_grupo === 'MATERIAIS CONSUMIVEIS' ? c.dc_grupo : c.dc_grupo,
        dc_canal: c.dc_canal,
        dc_fornecedor: c.dc_fornecedor,
        cd_ref_fornecedor: null,
        cd_material_pai: c.cd_material_pai,
        cd_pedido_fornecedor: c.cd_pedido_fornecedor,
        cd_pedido_sap: c.cd_pedido_sap,
        nr_quantidade: c.nr_quantidade ?? 0,
        dt_recebimento: c.dt_recebimento,
        dc_modal: c.dc_modal,
        dt_delivery: c.dt_revised_delivery,
      }));
      for (let i = 0; i < registros.length; i += 500) {
        const { error } = await supabase.from('acompanhamento_importacoes').insert(registros.slice(i, i + 500));
        if (error) throw error;
      }
      registraLog('LancarAcompanhamento - Lancamento', 0, '', `AnoMes ${anoMesBusca} → ${registros.length} registros`);
      return registros.length;
    },
    onSuccess: (qtd) => {
      toast.success(`${qtd} registro(s) lançado(s) no Follow-up Agente de Carga!`);
      qc.invalidateQueries({ queryKey: ['acompanhamento_importacoes'] });
    },
    onError: (e: any) => toast.error(e.message ?? String(e)),
    // também quando dá erro: parte pode ter ido, e a lista precisa mostrar o que falta
    onSettled: () => {
      setMarcadas(new Set());
      refetch();
    },
  });

  const colunas: Coluna<any>[] = [
    {
      key: 'status_preenchimento', titulo: 'Status Preenchimento',
      valor: (r) => r.status_preenchimento,
      render: (r) => <Badge variant={CORES[r.status_preenchimento as StatusPreench] ?? 'secondary'}>{r.status_preenchimento}</Badge>,
    },
    { key: 'lancar', titulo: 'Lançar' },
    { key: 'responsavel', titulo: 'Responsável' },
    { key: 'cd_compra', titulo: 'CD Compra' },
    { key: 'dc_grupo', titulo: 'Grupo' },
    { key: 'dc_canal', titulo: 'Canal' },
    { key: 'dc_fornecedor', titulo: 'Fornecedor' },
    { key: 'cd_material_pai', titulo: 'Material Pai' },
    { key: 'cd_pedido_fornecedor', titulo: 'PI' },
    { key: 'cd_pedido_sap', titulo: 'Pedido SAP' },
    { key: 'nr_quantidade', titulo: 'Qtde', valor: (r) => r.nr_quantidade, render: (r) => formatNumber(r.nr_quantidade, 0) },
    { key: 'dc_modal', titulo: 'Modal' },
    { key: 'dt_revised_delivery', titulo: 'Revised Delivery', valor: (r) => r.dt_revised_delivery, render: (r) => formatDate(r.dt_revised_delivery) },
    { key: 'dt_recebimento', titulo: 'Recebimento', valor: (r) => r.dt_recebimento, render: (r) => formatDate(r.dt_recebimento) },
  ];

  const isValido = /^\d{6}$/.test(anoMesBusca);

  const kpiCard = (label: StatusPreench) => (
    <button key={label} onClick={() => setKpiSel(kpiSel === label ? '' : label)}>
      <div className={cn('h-full rounded-2xl border bg-card px-4 py-3 text-left shadow-card transition-colors hover:border-border-forte', kpiSel === label && 'border-foreground hover:border-foreground')}>
        <p className="rotulo truncate">{label}</p>
        <p className="mt-1 text-[22px] font-bold leading-7 tracking-[-0.03em] tabular">{formatNumber(kpis.get(label) ?? 0, 0)}</p>
      </div>
    </button>
  );

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Lançar no Follow-up Agente de Carga" dica="A conferência é por Material Pai e Pedido SAP, pelo mês do Revised Delivery">
        {buscado && (
          <>
            <Acao icone={RefreshCw} rotulo="Atualizar" soIcone onClick={() => refetch()} />
            <Acao
              icone={FileDown}
              rotulo={'Exportar "a lançar"'}
              onClick={() => {
                exportarExcel(colunas.map((c) => ({ key: c.key, titulo: c.titulo })), aLancar, `SysPlan_ALancar_${anoMesBusca}`);
                registraLog('LancarAcompanhamento - Exportacao A Lancar', 0, '', `${aLancar.length} linhas`);
              }}
            />
          </>
        )}
      </Cabecalho>

      <form
        className="flex max-w-[360px] items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!isValido) { toast.error('Informe o AnoMês no formato YYYYMM.'); return; }
          setBuscado(true);
          setMarcadas(new Set());
          refetch();
        }}
      >
        <FiltroTexto rotulo="AnoMês (Revised Delivery)" numero largura={180} value={anoMesBusca} onChange={(v) => { setAnoMesBusca(v.slice(0, 6)); setBuscado(false); }} />
        <Button type="submit" className="sm:h-8 sm:rounded-lg">
          <CalendarSearch /> Buscar
        </Button>
      </form>

      {buscado && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
            {kpiCard('A lançar')}
            {kpiCard('Erro de Preenchimento')}
            {kpiCard('Já lançado')}
            {kpiCard('Modal não lançável')}
            {editavel && aLancar.length > 0 && (
              <Button
                className="col-span-2 self-center sm:ml-auto"
                size="lg"
                loading={lancar.isPending}
                disabled={escolhidas.length === 0}
                onClick={async () => {
                  const cds = escolhidas.slice(0, 10).map((c) => c.cd_compra).join(', ');
                  const resto = escolhidas.length - 10;
                  if (
                    await confirmar({
                      titulo: 'Lançar no Follow-up Agente de Carga',
                      mensagem: `Lançar ${escolhidas.length} de ${aLancar.length} registro(s) "A lançar" do AnoMês ${anoMesBusca}? CD ${cds}${resto > 0 ? ` e mais ${resto}` : ''}.`,
                      textoConfirmar: 'Lançar',
                    })
                  )
                    lancar.mutate();
                }}
              >
                <Ship /> {escolhidas.length ? `Lançar ${escolhidas.length} de ${aLancar.length}` : 'Marque o que lançar'}
              </Button>
            )}
          </div>

          <DataTable
            colunas={colunas}
            dados={filtrados}
            carregando={isLoading}
            rowKey={(r) => r.cd_compra}
            autofiltro
            paginacao={200}
            marcacao={editavel ? { marcadas, aoMudar: setMarcadas, podeMarcar: (r) => r.status_preenchimento === 'A lançar' } : undefined}
          />
        </>
      )}

      {!buscado && (
        <div className="flex h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
          <p className="text-[13.5px]">Informe o ano e mês e toque em Buscar.</p>
        </div>
      )}
    </div>
  );
}
