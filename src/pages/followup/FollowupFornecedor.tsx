import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { FileDown, FileUp, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, fetchPaginasParalelo } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useCombos, useCompradores } from '@/services/combos';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { DataTable, type Coluna } from '@/components/DataTable';
import { FiltroLista, FiltroTexto } from '@/components/ui/filtro';
import { confirmar } from '@/components/ui/confirm';
import { formatDate } from '@/lib/utils';
import { abrirExcelJS, avisarFalhaExcel } from '@/lib/excel';
import { baixarBlob, gerarArquivoFollowup } from '@/lib/followup-excel';
import { prepararExportacaoFollow } from '@/lib/followup-regra';
import { AvaliacaoFollow } from './AvaliacaoFollow';

type StatusFiltro = '' | 'COM_RESPOSTA' | 'SEM_RESPOSTA';

interface LinhaFollow {
  cd_follow_forn: number;
  cd_compra: number;
  dt_inicio_followup: string | null;
  dc_fornecedor: string | null;
  produto: string;
  cd_pedido_fornecedor: string | null;
  cd_material_fornecedor: string | null;
  pedido_sap: string;
  dc_status_fornecedor: string | null;
  dt_revised_delivery_original: string | null;
  dt_revised_delivery_proposta: string | null;
  dc_avaliacao_comprador: string | null;
  dc_numero_bl: string | null;
  dt_novo_recebimento_comprador: string | null;
  dt_novo_delivery_comprador: string | null;
  dc_novo_modal_comprador: string | null;
  dc_grupo: string | null;
  dc_canal: string | null;
  dc_griffe: string | null;
  cd_material_pai: string | null;
}

export default function FollowupFornecedor() {
  const { usuario, podeEditar, registraLog } = useAuth();
  const editavel = podeEditar('followup_fornecedor');
  const qc = useQueryClient();
  const { opcoes } = useCombos();
  const { data: compradores } = useCompradores();

  const [status, setStatus] = useState<StatusFiltro>('SEM_RESPOSTA');
  const [fornecedor, setFornecedor] = useState('');
  const [canal, setCanal] = useState('');
  const [grupo, setGrupo] = useState('');
  const [pi, setPi] = useState('');
  const [materialPai, setMaterialPai] = useState('');
  const [avaliacao, setAvaliacao] = useState<LinhaFollow | null>(null);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['followups', status],
    staleTime: 60_000,
    queryFn: async () => {
      // followup_fornecedor não tem FK para controle_compras (dados legados órfãos),
      // então o join é feito manualmente em duas consultas
      const aplicaStatus = (q: any) => {
        if (status === 'SEM_RESPOSTA') q = q.is('dt_fim_followup', null);
        if (status === 'COM_RESPOSTA') q = q.not('dt_fim_followup', 'is', null);
        return q;
      };
      const seleciona = (inicio: number, fim: number) =>
        aplicaStatus(supabase.from('followup_fornecedor').select('*'))
          .order('cd_follow_forn', { ascending: false })
          .range(inicio, fim);
      // limita a 5000 follow-ups mais recentes; páginas em paralelo (mais rápido)
      const { count } = await aplicaStatus(
        supabase.from('followup_fornecedor').select('cd_follow_forn', { count: 'exact', head: true }),
      );
      let rows = await fetchPaginasParalelo<any>(seleciona, Math.min(count ?? 0, 5000));
      if (status === 'COM_RESPOSTA') {
        // mantém apenas o último follow respondido de cada compra
        const vistos = new Set<number>();
        rows = rows.filter((r) => {
          if (vistos.has(r.cd_compra)) return false;
          vistos.add(r.cd_compra);
          return true;
        });
      }

      // Busca as compras dos follows em blocos (em paralelo) e junta client-side
      const cds = [...new Set(rows.map((r) => r.cd_compra).filter((c) => c > 0))];
      const comprasPorCd = new Map<number, any>();
      const blocosCds: number[][] = [];
      for (let i = 0; i < cds.length; i += 300) blocosCds.push(cds.slice(i, i + 300));
      for (let i = 0; i < blocosCds.length; i += 6) {
        const lote = blocosCds.slice(i, i + 6);
        const resultados = await Promise.all(
          lote.map((ids) =>
            supabase
              .from('controle_compras')
              .select('cd_compra, dc_fornecedor, dc_grupo, dc_canal, dc_linha, dc_griffe, cd_pedido_fornecedor, cd_material_fornecedor, cd_pedido_sap, cd_material_pai, dc_status')
              .in('cd_compra', ids)
              .limit(1000),
          ),
        );
        for (const { data: bloco, error } of resultados) {
          if (error) throw error;
          for (const c of bloco ?? []) comprasPorCd.set(c.cd_compra, c);
        }
      }

      rows = rows
        .map((r) => ({ ...r, compra: comprasPorCd.get(r.cd_compra) }))
        .filter((r) => r.compra && r.compra.dc_status !== 'EXCLUIDO');

      return (rows ?? []).map((r: any): LinhaFollow => ({
        ...r,
        dc_fornecedor: r.compra?.dc_fornecedor,
        dc_grupo: r.compra?.dc_grupo,
        dc_canal: r.compra?.dc_canal,
        dc_griffe: r.compra?.dc_griffe,
        cd_pedido_fornecedor: r.compra?.cd_pedido_fornecedor,
        cd_material_fornecedor: r.compra?.cd_material_fornecedor,
        cd_material_pai: r.compra?.cd_material_pai,
        produto: `${r.compra?.dc_grupo ?? ''} ${(r.compra?.dc_canal ?? '').slice(0, 3)} | ${['ESSENTIAL', 'CHILLI BEANS', 'PREMIUM'].includes(r.compra?.dc_linha) ? r.compra?.dc_linha : r.compra?.dc_griffe ?? ''}`,
        pedido_sap: `${r.compra?.cd_pedido_sap ?? ''} - ${r.compra?.cd_material_pai ?? ''}`,
      }));
    },
  });

  const filtrados = useMemo(() => {
    let r = data ?? [];
    if (fornecedor) r = r.filter((x) => x.dc_fornecedor === fornecedor);
    if (canal) r = r.filter((x) => x.dc_canal === canal);
    if (grupo) r = r.filter((x) => x.dc_grupo === grupo);
    if (pi) r = r.filter((x) => (x.cd_pedido_fornecedor ?? '').toLowerCase().includes(pi.toLowerCase()));
    if (materialPai) r = r.filter((x) => (x.cd_material_pai ?? '').toLowerCase().includes(materialPai.toLowerCase()));
    return r;
  }, [data, fornecedor, canal, grupo, pi, materialPai]);

  const [exportando, setExportando] = useState(false);

  /**
   * Um clique: baixa o que já embarcou, gera a necessidade das compras futuras e baixa o arquivo com as linhas
   * aguardando resposta do filtro da tela, todos os fornecedores em um arquivo só.
   */
  const exportar = async () => {
    setExportando(true);
    try {
      await abrirExcelJS(); // sem o gerador nem começa: nada muda no banco
      const { baixados, gerados, linhas } = await prepararExportacaoFollow({ fornecedor, canal, grupo, pi, materialPai });
      qc.invalidateQueries({ queryKey: ['followups'] });
      const resumo = `${gerados} gerado(s), ${baixados} com baixa por embarque`;
      if (linhas.length === 0) {
        toast.info(`Nada aguardando resposta neste filtro: ${resumo}.`);
        return;
      }
      const blob = await gerarArquivoFollowup(linhas);
      const sufixo = fornecedor ? ` - ${fornecedor.replace(/[\\/]/g, '')}` : '';
      baixarBlob(blob, `Followup_Fornecedor_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}${sufixo}.xlsx`);
      registraLog('FollowFornecedor - Exportacao', 0, '', `${linhas.length} linhas (baixa=${baixados}, gerados=${gerados})`);
      toast.success(`Arquivo com ${linhas.length} linha(s): ${resumo}. Senha Plan8.`, { duration: 9000 });
    } catch (e) {
      avisarFalhaExcel('O arquivo não foi gerado', e);
    } finally {
      setExportando(false);
    }
  };

  const [importando, setImportando] = useState(false);

  /**
   * Importa o arquivo devolvido pelo fornecedor (aba Orders) e aplica:
   *  - no follow-up: Production Status, Supplier Comments, Revised Delivery proposta,
   *    BL, Status fornecedor, Avaliação/Observação do comprador, Novo Recebimento/
   *    Delivery/Modal, Avaliação Final e datas de avaliação/fim do follow;
   *  - na compra: Revised Delivery (se o Novo Delivery difere do Delivery Date),
   *    Modal (se o Novo Modal difere) e Recebimento (se o Novo Recebimento difere
   *    e a compra ainda está com o recebimento original do arquivo).
   */
  const importarRespostas = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { cellDates: true });
    const aba = wb.SheetNames.includes('Orders') ? 'Orders' : wb.SheetNames[0];
    const linhas = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[aba], { defval: null });
    if (linhas.length === 0) {
      toast.error(`A aba "${aba}" está vazia ou não tem o cabeçalho esperado.`);
      return;
    }
    if (!('CD Follow' in linhas[0])) {
      toast.error(`A aba "${aba}" não tem a coluna "CD Follow" — confira se o arquivo é o exportado pelo SysPlan.`);
      return;
    }
    // datas: fórmulas zeradas viram 1899/1900 no Excel — tratadas como vazio
    const dt = (v: any) => {
      if (v instanceof Date) return v.getFullYear() < 1990 ? null : v.toISOString().slice(0, 10);
      if (v == null || v === 0 || v === '') return null;
      return String(v).slice(0, 10);
    };

    const erros: string[] = [];
    const validas: Record<string, any>[] = [];
    for (const [i, l] of linhas.entries()) {
      const cd = Number(l['CD Follow']);
      if (!cd) continue;
      if (!l['Production Status'] || !dt(l['Revised Delivery Date'])) {
        erros.push(`Linha ${i + 2} (Follow ${cd}): resposta do fornecedor incompleta (Production Status / Revised Delivery)`);
        continue;
      }
      if (
        !l['Avaliação Comprador'] || !dt(l['Novo Recebimento']) || !dt(l['Novo Delivery']) || !l['Novo Modal'] ||
        ['Pendencia fornecedor - Detalhar ação no campo obs', 'Proposta Recusada - detalhar campo observação', 'Avaliação Pendente'].includes(l['Avaliação Final'])
      ) {
        erros.push(`Linha ${i + 2} (Follow ${cd}): avaliação do comprador incompleta (coluna R/S ou Avaliação Final pendente)`);
        continue;
      }
      validas.push(l);
    }
    if (erros.length > 0) {
      toast.error(`Erro importação, campos não preenchidos (${erros.length} linha(s)).`, {
        description: erros.slice(0, 5).join(' | '),
        duration: 10000,
      });
      return;
    }
    // Confirmação com a quantidade de linhas que serão aplicadas
    const ok = await confirmar({
      titulo: 'Confirmar importação',
      mensagem: `${validas.length.toLocaleString('pt-BR')} resposta(s) de follow-up serão aplicadas (e as compras correspondentes atualizadas).\n\nDeseja executar a importação?`,
      textoConfirmar: 'Executar importação',
    });
    if (!ok) return;
    let aplicadas = 0;
    let comprasAlteradas = 0;
    for (const l of validas) {
      const cd = Number(l['CD Follow']);
      const cdCompra = Number(l['CD Compra']);
      const resposta = {
        dc_status_fornecedor: l['Production Status'],
        dc_observacao_fornecedor: l['Supplier Comments'],
        dt_revised_delivery_proposta: dt(l['Revised Delivery Date']),
        dc_numero_bl: l['BL - bill of lading Number'],
        dc_avaliacao_fornecedor: l['Status fornecedor'],
        dc_avaliacao_comprador: l['Avaliação Comprador'],
        dc_observacao_avaliacao: l['Observação Comprador'],
        dt_novo_recebimento_comprador: dt(l['Novo Recebimento']),
        dt_novo_delivery_comprador: dt(l['Novo Delivery']),
        dc_novo_modal_comprador: l['Novo Modal'],
        dc_avaliacao_final: l['Avaliação Final'],
        dt_avaliacao_comprador: new Date().toISOString().slice(0, 10),
        dt_fim_followup: new Date().toISOString().slice(0, 10),
      };
      // o número só vale junto com a compra: o Access e o app já deram o mesmo número a compras diferentes
      let alvo = supabase.from('followup_fornecedor').update(resposta).eq('cd_follow_forn', cd);
      if (cdCompra) alvo = alvo.eq('cd_compra', cdCompra);
      const { data: achado, error: e1 } = await alvo.select('cd_follow_forn');
      // número que não é desta compra: a resposta vale para o follow em aberto dela
      if (!e1 && !achado?.length && cdCompra) {
        await supabase.from('followup_fornecedor').update(resposta).eq('cd_compra', cdCompra).is('dt_fim_followup', null);
      }
      if (e1) {
        toast.error(`Follow ${cd}: ${e1.message}`);
        continue;
      }
      // aplica na compra: delivery sempre que difere; modal se difere; recebimento só se ainda era o original
      const { data: compra } = await supabase
        .from('controle_compras')
        .select('dt_recebimento, dt_revised_delivery, dc_modal')
        .eq('cd_compra', cdCompra)
        .maybeSingle();
      if (compra) {
        const upd: Record<string, any> = {};
        const novoDelivery = dt(l['Novo Delivery']);
        const novoModal = l['Novo Modal'];
        const novoRec = dt(l['Novo Recebimento']);
        if (novoDelivery && novoDelivery !== dt(l['Delivery Date'])) upd.dt_revised_delivery = novoDelivery;
        if (novoModal && novoModal !== l['Modal']) upd.dc_modal = novoModal;
        if (novoRec && novoRec !== dt(l['CB Arrival Date']) && compra.dt_recebimento === dt(l['CB Arrival Date'])) {
          upd.dt_recebimento = novoRec;
        }
        if (Object.keys(upd).length > 0) {
          const { error: e2 } = await supabase.from('controle_compras').update(upd).eq('cd_compra', cdCompra);
          if (e2) toast.error(`Compra ${cdCompra}: ${e2.message}`);
          else comprasAlteradas++;
        }
      }
      aplicadas++;
    }
    registraLog('FollowFornecedor - Importacao', 0, '', `${aplicadas} respostas`);
    await supabase.from('importacoes').insert({
      usuario_id: usuario?.id,
      tipo: 'followup_fornecedor',
      nome_arquivo: file.name,
      total_linhas: linhas.length,
      linhas_validas: aplicadas,
      linhas_erro: erros.length,
      status: 'aplicado',
      aplicado_em: new Date().toISOString(),
    });
    toast.success(
      `Importação concluída: ${aplicadas} follow-up(s) atualizados · ${comprasAlteradas} compra(s) alteradas (delivery/modal/recebimento).`,
      { duration: 10000 },
    );
    qc.invalidateQueries({ queryKey: ['followups'] });
    qc.invalidateQueries({ queryKey: ['compras_lista'] });
  };

  const colunas: Coluna<LinhaFollow>[] = [
    { key: 'cd_follow_forn', titulo: 'Follow' },
    { key: 'cd_compra', titulo: 'CD' },
    { key: 'dt_inicio_followup', titulo: 'Início', render: (r) => formatDate(r.dt_inicio_followup) },
    { key: 'dc_fornecedor', titulo: 'Fornecedor' },
    { key: 'produto', titulo: 'Produto' },
    { key: 'cd_pedido_fornecedor', titulo: 'PI' },
    { key: 'cd_material_fornecedor', titulo: 'Ref Fornecedor' },
    { key: 'pedido_sap', titulo: 'Pedido SAP' },
    { key: 'dc_status_fornecedor', titulo: 'Status Fornecedor' },
    { key: 'dt_revised_delivery_original', titulo: 'Delivery Atual', render: (r) => formatDate(r.dt_revised_delivery_original) },
    { key: 'dt_revised_delivery_proposta', titulo: 'Delivery Proposta', render: (r) => formatDate(r.dt_revised_delivery_proposta) },
    { key: 'dc_avaliacao_comprador', titulo: 'Avaliação' },
    { key: 'dc_numero_bl', titulo: 'BL' },
    { key: 'dt_novo_recebimento_comprador', titulo: 'Rec Revisado', render: (r) => formatDate(r.dt_novo_recebimento_comprador) },
    { key: 'dt_novo_delivery_comprador', titulo: 'Delivery Revisado', render: (r) => formatDate(r.dt_novo_delivery_comprador) },
    { key: 'dc_novo_modal_comprador', titulo: 'Modal Revisado' },
  ];

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Follow-up Fornecedor">
          <Acao icone={RefreshCw} rotulo="Atualizar" soIcone onClick={() => refetch()} />
          {editavel && (
            <>
              <Acao icone={FileDown} rotulo="Exportar" loading={exportando} onClick={exportar} />
              <label>
                <Acao icone={FileUp} rotulo="Importar respostas" loading={importando} onClick={() => document.getElementById('imp-follow')?.click()} />
                <input
                  id="imp-follow"
                  type="file"
                  accept=".xlsx,.xlsb,.xls,.csv"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    setImportando(true);
                    try {
                      await importarRespostas(f);
                    } catch (err: any) {
                      // sem isto, uma falha na leitura do arquivo passava em silêncio
                      toast.error(`Falha na importação: ${err.message ?? String(err)}`);
                    } finally {
                      setImportando(false);
                    }
                  }}
                />
              </label>
            </>
          )}
      </Cabecalho>

      <DataTable
        filtros={
          <>
            <FiltroLista rotulo="Situação" largura={150} value={status} onChange={(v) => setStatus(v as StatusFiltro)} opcoes={[['SEM_RESPOSTA', 'Aguardando resposta'], ['COM_RESPOSTA', 'Com resposta']]} />
            <FiltroLista rotulo="Fornecedor" largura={130} value={fornecedor} onChange={setFornecedor} opcoes={opcoes('FORNECEDOR')} />
            <FiltroLista rotulo="Canal" value={canal} onChange={setCanal} opcoes={opcoes('CANAL')} />
            <FiltroLista rotulo="Grupo" value={grupo} onChange={setGrupo} opcoes={[...new Set((compradores ?? []).map((c: any) => c.dc_grupo).filter(Boolean))] as string[]} />
            <FiltroTexto rotulo="PI" value={pi} onChange={setPi} />
            <FiltroTexto rotulo="Material Pai" value={materialPai} onChange={setMaterialPai} />
          </>
        }
        filtrosAtivos={[fornecedor, canal, grupo, pi, materialPai].filter(Boolean).length + Number(status !== 'SEM_RESPOSTA')}
        aoLimparFiltros={() => {
          setStatus('SEM_RESPOSTA');
          for (const limpar of [setFornecedor, setCanal, setGrupo, setPi, setMaterialPai]) limpar('');
        }}
        colunas={colunas}
        dados={filtrados}
        carregando={isLoading}
        rowKey={(r) => r.cd_follow_forn}
        onRowDoubleClick={(r) => setAvaliacao(r)}
        rodape={<span className="ml-2 max-sm:hidden">Duplo clique avalia</span>}
      />

      {avaliacao && (
        <AvaliacaoFollow
          follow={avaliacao}
          somenteLeitura={!editavel}
          onFechar={(mudou) => {
            setAvaliacao(null);
            if (mudou) qc.invalidateQueries({ queryKey: ['followups'] });
          }}
        />
      )}
    </div>
  );
}
