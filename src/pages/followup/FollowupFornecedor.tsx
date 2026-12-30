import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { FileDown, FileUp, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Alternar } from '@/components/ui/alternar';
import { FiltroLista, FiltroTexto } from '@/components/ui/filtro';
import { confirmar } from '@/components/ui/confirm';
import { cn, formatDate, formatNumber } from '@/lib/utils';
import { abrirExcelJS, avisarFalhaExcel } from '@/lib/excel';
import { baixarBlob, gerarArquivoFollowup } from '@/lib/followup-excel';
import { prepararExportacaoFollow } from '@/lib/followup-regra';
import {
  PRAZOS, RESPOSTAS, buscarFollowups, diasEntre, mudancaTexto, pendente, prazoTexto, produtoCurto, respostaTexto, semPi, situacaoDe, ultimaResposta, visualDe,
  type LinhaFollow, type Modo, type SituacaoFollow,
} from '@/lib/followup';
import { Miniatura, useMapaFotos } from '../compras/FotoProduto';
import { AvaliacaoFollow } from './AvaliacaoFollow';
import { ResumoFollow } from './ResumoFollow';

const VAZIO: LinhaFollow[] = [];
const SEM_FILTRO = { fornecedor: '', canal: '', grupo: '', pi: '', materialPai: '' };
const COR_PRAZO: Record<string, string> = { vencido: 'text-neg', d30: 'text-warn', d60: 'text-info' };
const unicos = (valores: (string | undefined)[]) => [...new Set(valores.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
const contem = (valor: string | undefined, busca: string) => !busca || (valor ?? '').toLowerCase().includes(busca.toLowerCase());

export default function FollowupFornecedor() {
  const { usuario, podeEditar, registraLog } = useAuth();
  const editavel = podeEditar('followup_fornecedor');
  const qc = useQueryClient();
  const mapaFotos = useMapaFotos();

  const [modo, setModo] = useState<Modo>('aguardando');
  const [situacao, setSituacao] = useState('');
  const [filtros, setFiltros] = useState(SEM_FILTRO);
  const { fornecedor, canal, grupo, pi, materialPai } = filtros;
  const [avaliacao, setAvaliacao] = useState<LinhaFollow | null>(null);

  const { data = VAZIO, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['followups', modo], staleTime: 60_000, queryFn: () => buscarFollowups(modo) });

  const situacoes = useMemo(() => new Map<number, SituacaoFollow>(data.map((l) => [l.cd_compra, situacaoDe(l, modo)])), [data, modo]);
  // o resumo segue os filtros; a situação escolhida nele só recorta a lista
  const filtrados = useMemo(
    () =>
      data.filter(
        (l) =>
          (!fornecedor || l.dc_fornecedor === fornecedor) && (!canal || l.dc_canal === canal) && (!grupo || l.dc_grupo === grupo) &&
          contem(l.cd_pedido_fornecedor, pi) && contem(l.cd_material_pai, materialPai),
      ),
    [data, fornecedor, canal, grupo, pi, materialPai],
  );
  const linhas = useMemo(() => {
    const daSituacao = filtrados.filter((l) => !situacao || (situacao === 'sem_pi' ? !l.embarcado && semPi(l) : situacoes.get(l.cd_compra) === situacao));
    const encerrada = (l: LinhaFollow) => ['embarcada', 'recebida'].indexOf(situacoes.get(l.cd_compra)!) + 1;
    // em aberto, o que vence primeiro; respondido, o que ainda está com o fornecedor e o mais recente
    return modo === 'aguardando'
      ? daSituacao.sort((a, b) => Number(!!a.embarcado) - Number(!!b.embarcado) || (a.dt_delivery ?? '9').localeCompare(b.dt_delivery ?? '9') || a.cd_compra - b.cd_compra)
      : daSituacao.sort((a, b) => encerrada(a) - encerrada(b) || b.cd_follow_forn - a.cd_follow_forn);
  }, [filtrados, situacao, situacoes, modo]);
  const filtrar = (campo: keyof typeof filtros) => (valor: string) => setFiltros((f) => ({ ...f, [campo]: valor }));

  const [exportando, setExportando] = useState(false);

  /**
   * Um clique: baixa o que já embarcou, gera a necessidade das compras futuras e baixa o arquivo com as linhas
   * aguardando resposta do filtro da tela, todos os fornecedores em um arquivo só.
   */
  const exportar = async () => {
    setExportando(true);
    try {
      await abrirExcelJS(); // sem o gerador nem começa: nada muda no banco
      const preparado = await prepararExportacaoFollow({ fornecedor, canal, grupo, pi, materialPai });
      const { baixados, gerados } = preparado;
      // com uma situação escolhida, o arquivo leva só ela
      const linhas = situacao && modo === 'aguardando' ? preparado.linhas.filter((l) => situacaoDe({ dt_delivery: l.deliveryDate ?? undefined }, modo) === situacao) : preparado.linhas;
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

  const respondidos = modo === 'respondidos';
  const selo = (l: LinhaFollow) => visualDe(situacoes.get(l.cd_compra) ?? situacaoDe(l, modo));
  const colunas: Coluna<LinhaFollow>[] = [
    { key: '__foto', titulo: 'Foto', ordenavel: false, render: (l) => <Miniatura materialPai={l.cd_material_pai} guardada={mapaFotos?.get(l.cd_material_fornecedor ?? '') ?? mapaFotos?.get(l.cd_material_pai ?? '')} /> },
    { key: 'cd_compra', titulo: 'Compra', className: 'font-semibold', abaixo: [{ key: 'cd_follow_forn', titulo: 'Follow' }] },
    {
      key: 'dc_fornecedor', titulo: 'Fornecedor', className: 'font-medium max-w-[126px] 2xl:max-w-[200px]',
      abaixo: [{ key: 'cd_pedido_fornecedor', titulo: 'PI', valor: (l) => l.cd_pedido_fornecedor ?? 'Sem PI', render: (l) => (semPi(l) ? <span className="font-medium text-warn">Sem PI</span> : l.cd_pedido_fornecedor!) }],
    },
    {
      key: 'cd_material_fornecedor', titulo: 'Ref. fornecedor', className: 'max-w-[148px] 2xl:max-w-[230px]',
      abaixo: [{ key: 'produto', titulo: 'Produto', valor: produtoCurto, render: produtoCurto }],
    },
    { key: 'cd_material_pai', titulo: 'Material', className: 'max-w-[110px]', abaixo: [{ key: 'cd_pedido_sap', titulo: 'Pedido SAP' }] },
    { key: 'nr_quantidade', titulo: 'Qtde', className: 'font-semibold', render: (l) => formatNumber(l.nr_quantidade, 0) },
    ...(respondidos
      ? ([
          {
            key: 'dt_proposta', titulo: 'Delivery', className: 'font-medium',
            valor: (l) => l.dt_proposta ?? l.dt_delivery, render: (l) => formatDate(l.dt_proposta ?? l.dt_delivery),
            abaixo: [{
              key: 'mudanca', titulo: 'Mudança', valor: (l) => diasEntre(l.dt_delivery, l.dt_proposta),
              render: (l) => { const n = diasEntre(l.dt_delivery, l.dt_proposta) ?? 0; return <span className={cn(n > 0 && 'text-neg', n < 0 && 'text-pos')} title={`Antes: ${formatDate(l.dt_delivery)}`}>{mudancaTexto(l.dt_delivery, l.dt_proposta)}</span>; },
            }],
          },
        ] satisfies Coluna<LinhaFollow>[])
      : ([
          {
            key: 'dt_delivery', titulo: 'Delivery', className: 'font-medium', render: (l) => formatDate(l.dt_delivery),
            abaixo: [{ key: 'prazo', titulo: 'Prazo', valor: (l) => prazoTexto(l, true), render: (l) => <span className={cn('font-medium', COR_PRAZO[situacoes.get(l.cd_compra) ?? ''])}>{prazoTexto(l, true)}</span> }],
          },
        ] satisfies Coluna<LinhaFollow>[])),
    {
      key: 'dt_recebimento', titulo: 'Recebimento', className: respondidos ? 'max-2xl:hidden' : undefined, valor: (l) => l.dt_novo_recebimento ?? l.dt_recebimento, render: (l) => formatDate(l.dt_novo_recebimento ?? l.dt_recebimento),
      abaixo: [{ key: 'dc_modal', titulo: 'Modal', valor: (l) => l.dc_novo_modal ?? l.dc_modal, render: (l) => l.dc_novo_modal ?? l.dc_modal }],
    },
    {
      key: 'resposta', titulo: respondidos ? 'Resposta' : 'Última resposta', className: 'max-w-[166px] 2xl:max-w-[420px]', valor: (l) => ultimaResposta(l)?.status,
      render: (l) => (respondidos ? <span title={l.dc_status_fornecedor}><span className={cn('mr-1.5 inline-block h-2 w-2 rounded-full align-[1px]', selo(l).barra)} />{ultimaResposta(l)?.status}</span> : ultimaResposta(l)?.status),
      abaixo: [{ key: 'resposta_obs', titulo: 'Observação', valor: respostaTexto, render: respostaTexto }],
    },
    ...(respondidos
      ? ([{
          key: 'dc_avaliacao_comprador', titulo: 'Avaliação', className: 'max-w-[140px] 2xl:max-w-[280px]', valor: (l) => (pendente(l.dc_avaliacao_comprador) ? '' : l.dc_avaliacao_comprador), render: (l) => l.dc_avaliacao_comprador,
          abaixo: [{ key: 'dc_observacao_avaliacao', titulo: 'Observação' }],
        }] satisfies Coluna<LinhaFollow>[])
      : ([{ key: 'dt_inicio', titulo: 'Aberto em', className: 'max-2xl:hidden', render: (l) => formatDate(l.dt_inicio) }] satisfies Coluna<LinhaFollow>[])),
  ];

  return (
    <div className="tela-larga space-y-4">
      <Cabecalho titulo="Follow-up Fornecedor">
          <Acao icone={RefreshCw} rotulo="Atualizar" soIcone loading={isFetching && !isLoading} onClick={() => refetch()} />
          {editavel && (
            <>
              <Acao icone={FileDown} variant="default" rotulo="Exportar" loading={exportando} onClick={exportar} />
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

      <div className="space-y-3">
        <div className="flex">
          <Alternar rotulo="Respostas" valor={modo} opcoes={[['aguardando', 'Aguardando resposta'], ['respondidos', 'Com resposta']]} aoTrocar={(m) => { setModo(m); setSituacao(''); }} />
        </div>
        <ResumoFollow linhas={filtrados} modo={modo} situacoes={situacoes} situacao={situacao} aoEscolher={setSituacao} carregando={isLoading} />
        {error ? (
          <p className="rounded-2xl border bg-card px-4 py-10 text-center text-[13.5px] text-muted-foreground shadow-card">A lista não abriu: {(error as Error).message}</p>
        ) : (
          <DataTable
            key={modo}
            colunas={colunas}
            dados={linhas}
            carregando={isLoading}
            rowKey={(l) => l.cd_follow_forn}
            autofiltro
            principais={respondidos ? ['dc_fornecedor', 'cd_pedido_fornecedor', 'dt_proposta', 'mudanca', 'resposta', 'produto'] : ['dc_fornecedor', 'cd_pedido_fornecedor', 'dt_delivery', 'prazo', 'resposta', 'produto']}
            onRowClick={(l) => setAvaliacao(l)}
            filtros={
              <>
                <FiltroLista
                  rotulo="Situação" largura={140} value={situacao} onChange={setSituacao} todos="Todas"
                  opcoes={[...Object.entries(respondidos ? RESPOSTAS : PRAZOS).map(([s, v]): [string, string] => [s, v.nome]), ...(respondidos ? [] : [['sem_pi', 'Sem PI'] as [string, string]])]}
                />
                <FiltroLista rotulo="Fornecedor" largura={130} value={fornecedor} onChange={filtrar('fornecedor')} opcoes={unicos(data.map((l) => l.dc_fornecedor))} />
                <FiltroLista rotulo="Canal" value={canal} onChange={filtrar('canal')} opcoes={unicos(data.map((l) => l.dc_canal))} />
                <FiltroLista rotulo="Grupo" value={grupo} onChange={filtrar('grupo')} opcoes={unicos(data.map((l) => l.dc_grupo))} />
                <FiltroTexto rotulo="PI" value={pi} onChange={filtrar('pi')} />
                <FiltroTexto rotulo="Material Pai" value={materialPai} onChange={filtrar('materialPai')} />
              </>
            }
            filtrosAtivos={Object.values(filtros).filter(Boolean).length + (situacao ? 1 : 0)}
            aoLimparFiltros={() => { setFiltros(SEM_FILTRO); setSituacao(''); }}
          />
        )}
      </div>

      {avaliacao && (
        <AvaliacaoFollow
          follow={avaliacao}
          modo={modo}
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
