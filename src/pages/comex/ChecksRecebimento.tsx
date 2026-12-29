import { useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, FileUp } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { CONSUMIVEIS, type Conferencia } from '@/lib/check-recebimento';
import { gerarCheckRecebimento } from '@/lib/check-recebimento-excel';
import { avisarFalhaExcel } from '@/lib/excel';
import { exportarExcel, lerPlanilha } from '@/lib/exportar';
import { baixarBlob } from '@/lib/followup-excel';
import { formatDate, formatNumber, hojeISO } from '@/lib/utils';
import { ConferenciaRecebimento, JanelaRecebimento } from './ConferenciaRecebimento';
import type { AlvoDetalhe } from './DetalheRecebimento';

type Linha = Record<string, any>;
interface Check {
  id: string;
  nome: string;
  view: string;
  colunas: Coluna<Linha>[];
  /** o pedido + material da linha, para abrir as entradas ao lado da compra */
  alvo?: (r: Linha) => AlvoDetalhe;
}

const c = (key: string, titulo: string): Coluna<Linha> => ({ key, titulo });
const data = (key: string, titulo: string): Coluna<Linha> => ({ key, titulo, render: (r) => formatDate(r[key]) });
const qtde = (key: string, titulo: string): Coluna<Linha> => ({ key, titulo, render: (r) => formatNumber(r[key], 0) });
const PEDIDO: Coluna<Linha> = { key: 'cd_pedido_sap', titulo: 'Pedido SAP', className: 'font-semibold' };
const MATERIAL = c('cd_material_pai', 'Material');
const doPedido = (r: Linha): AlvoDetalhe => ({ pedido: String(r.cd_pedido_sap ?? r.po), material: r.cd_material_pai ?? r.material_pai ?? r.material });
/** O canal da primeira e da última compra repetida; iguais, aparece um só */
const CANAIS: Coluna<Linha> = { key: 'canal1', titulo: 'Canal', valor: (r) => [...new Set([r.canal2, r.canal1])].filter(Boolean).join(' e '), render: (r) => [...new Set([r.canal2, r.canal1])].filter(Boolean).join(' e ') };

/** As outras auditorias da compra e do acompanhamento, uma view por aba */
const CHECKS: Check[] = [
  { id: 'volume_dif', nome: 'Volume MB51', view: 'vw_check_volume_dif', alvo: doPedido, colunas: [
    PEDIDO, c('material_pai', 'Material'), qtde('qtd_sysplan', 'Qtde compra'), qtde('qtd_mb51', 'Qtde SAP'),
    { key: 'diferenca', titulo: 'Diferença', valor: (r) => r.qtd_mb51 - r.qtd_sysplan, render: (r) => <span className="font-medium">{formatNumber(r.qtd_mb51 - r.qtd_sysplan, 0)}</span> },
    { key: 'dif_volume', titulo: 'Dif %', valor: (r) => Math.round(-r.dif_volume * 100), render: (r) => `${r.dif_volume < 0 ? '+' : ''}${formatNumber(-r.dif_volume * 100, 0)}%` },
    data('dt_sysplan', 'Previsto'), data('dt_mb51', 'Chegou'),
  ] },
  { id: 'fup_dif_volume', nome: 'Volume FUP Comex', view: 'vw_check_fup_comex_dif_volume', alvo: doPedido, colunas: [
    PEDIDO, MATERIAL, c('cd_embarque', 'Embarque'), c('dc_grupo', 'Grupo'), c('dc_canal', 'Canal'), qtde('qtde_sysplan', 'Qtde compra'), qtde('qtde_fup', 'Qtde FUP'),
    { key: 'dif_qtde', titulo: 'Diferença', render: (r) => <span className="font-medium">{formatNumber(r.dif_qtde, 0)}</span> }, data('ult_recebimento', 'Recebimento'),
  ] },
  { id: 'fup_fora_sysplan', nome: 'FUP fora do Sysplan', view: 'vw_check_fup_comex_fora_sysplan', colunas: [
    PEDIDO, MATERIAL, c('cd_embarque', 'Embarque'), c('dc_status_comex', 'Status Comex'), qtde('nr_quantidade', 'Quantidade'), qtde('nr_fob_total', 'FOB total'),
    data('dt_embarque_real', 'Embarque real'), data('dt_atraque_real', 'Atraque real'), data('dt_chegada_cb', 'Chegada CB'),
  ] },
  { id: 'po_duplicado', nome: 'PO duplicado', view: 'vw_check_po_duplicado', alvo: doPedido, colunas: [
    { key: 'po', titulo: 'Pedido SAP', className: 'font-semibold' }, c('material', 'Material'), c('grupo', 'Grupo'), qtde('qtd_linhas', 'Compras'), CANAIS, data('rec', 'Último recebimento'),
  ] },
  { id: 'pi_duplicado', nome: 'PI duplicada', view: 'vw_check_pi_duplicado', colunas: [
    { key: 'pi', titulo: 'PI', className: 'font-semibold' }, c('material', 'Ref. fornecedor'), c('grupo', 'Grupo'), qtde('qtd_linhas', 'Compras'), CANAIS, data('rec', 'Último recebimento'),
  ] },
  { id: 'multiplos_pendentes', nome: 'Múltiplos embarques', view: 'vw_multiplos_embarques_pendentes', colunas: [
    PEDIDO, MATERIAL, c('cd_pedido_sap_ajuste', 'Pedido dividido'), c('cd_embarque', 'Embarque'), c('dc_status_comex', 'Status Comex'), qtde('qtde_fup', 'Qtde FUP'),
    data('rec_fup', 'Chegada FUP'), data('rec_compra', 'Recebimento'), c('dc_comprador', 'Comprador'), c('dc_comprador_grupo', 'Equipe'),
  ] },
  { id: 'gp_nao_cadastrado', nome: 'GP sem cadastro', view: 'vw_check_gp_nao_cadastrado', colunas: [
    c('dc_grupo', 'Grupo'), c('dc_subgrupo', 'Subgrupo'), c('dc_formato', 'Formato'), c('dc_sexo', 'Sexo'),
  ] },
];

export default function ChecksRecebimento() {
  const { usuario, podeEditar, registraLog } = useAuth();
  const qc = useQueryClient();
  const [aba, setAba] = useState('conferencia');
  const [importando, setImportando] = useState(false);
  const editavel = podeEditar('checks_recebimento');

  const [consumivel, setConsumivel] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [alvo, setAlvo] = useState<AlvoDetalhe | null>(null);
  const [visiveis, setVisiveis] = useState<Linha[]>([]);

  const consultas = useQueries({
    queries: CHECKS.map((k) => ({
      queryKey: ['check', k.id],
      queryFn: async () => {
        const { data, error } = await supabase.from(k.view).select('*').limit(5000);
        if (error) throw error;
        return data as Linha[];
      },
    })),
  });

  const { data: mb51Ate } = useQuery({
    queryKey: ['mb51_ate'],
    queryFn: async () => {
      const { data } = await supabase.from('stg_entrada_sap_mb51').select('dt_lancamento').not('dt_lancamento', 'is', null).order('dt_lancamento', { ascending: false }).limit(1);
      return (data?.[0]?.dt_lancamento as string) ?? null;
    },
  });

  // As entradas chegam pela carga da madrugada; o arquivo serve para os dias que ela ainda não tem. Troca só do primeiro dia
  // do arquivo em diante: o histórico fica.
  const importarMB51 = async (file: File) => {
    setImportando(true);
    try {
      const linhas = await lerPlanilha(file);
      const texto = (v: any) => (v == null || v === '' ? null : String(v).trim());
      const dt = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
      // o SAP escreve "Qtd.  UM registro", com ponto e dois espaços; a comparação ignora os dois
      const registros = linhas
        .map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k.replace(/\./g, ' ').replace(/\s+/g, ' ').trim(), v])))
        .map((l) => ({
          material: texto(l['Material']),
          centro: texto(l['Centro']),
          deposito: texto(l['Depósito']) ?? '',
          tipo_movimento: texto(l['Tipo de movimento']),
          dt_lancamento: dt(l['Data de lançamento']),
          qtd_um_registro: Number(l['Qtd UM registro']) || 0,
          referencia: texto(l['Referência']),
          fornecedor: texto(l['Fornecedor']),
          pedido: texto(l['Pedido']),
          texto_breve_material: texto(l['Texto breve material']),
        }))
        .filter((r) => r.material && /^\d{4}-\d{2}-\d{2}$/.test(r.dt_lancamento ?? ''));
      if (!registros.length) throw new Error('Nenhuma entrada no arquivo: confira as colunas Material e Data de lançamento.');
      const datas = registros.map((r) => r.dt_lancamento!).sort();
      const { error: eDel } = await supabase.from('stg_entrada_sap_mb51').delete().gte('dt_lancamento', datas[0]);
      if (eDel) throw eDel;
      for (let i = 0; i < registros.length; i += 1000) {
        const { error } = await supabase.from('stg_entrada_sap_mb51').insert(registros.slice(i, i + 1000));
        if (error) throw error;
      }
      registraLog('Checks - Importacao MB51', 0, '', `${registros.length} linhas`);
      await supabase.from('importacoes').insert({
        usuario_id: usuario?.id, tipo: 'mb51', nome_arquivo: file.name,
        total_linhas: linhas.length, linhas_validas: registros.length, linhas_erro: linhas.length - registros.length,
        status: 'aplicado', aplicado_em: new Date().toISOString(),
      });
      toast.success(`MB51 de ${formatDate(datas[0])} a ${formatDate(datas.at(-1))}: ${registros.length} linha(s).`);
      qc.invalidateQueries();
    } catch (e: any) {
      toast.error(e.message ?? String(e));
    } finally {
      setImportando(false);
    }
  };

  const exportar = async () => {
    const check = CHECKS.find((k) => k.id === aba);
    // nas outras abas sai o que está na tela, com a pesquisa e os funis
    if (check) {
      const dados = visiveis.map((r) => Object.fromEntries(check.colunas.map((k) => [k.key, k.valor ? k.valor(r) : r[k.key]])));
      return exportarExcel(check.colunas, dados, `SysPlan_Check_${check.id}`);
    }
    setGerando(true);
    try {
      const { data, error } = await supabase.rpc('fn_check_recebimento', { p_tudo: true });
      if (error) throw error;
      const conf = data as Conferencia;
      const tipo = consumivel ? 'Consumíveis' : 'Produtos';
      const contexto = [tipo, `Entradas do SAP até ${formatDate(conf.ate)}`, `Gerado em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`].join('  ·  ');
      const linhas = conf.linhas.filter((l) => (l.grupo === CONSUMIVEIS) === consumivel);
      baixarBlob(await gerarCheckRecebimento(conf, linhas, 'Checks de Recebimento', contexto), `SysPlan_CheckRecebimento_${consumivel ? 'Consumiveis' : 'Produtos'}_${hojeISO().replace(/-/g, '')}.xlsx`);
      registraLog('Checks - Conferencia - Exportacao');
    } catch (e) {
      avisarFalhaExcel('Não foi possível gerar a planilha', e);
    } finally {
      setGerando(false);
    }
  };

  return (
    <div className="tela-larga space-y-4">
      <Cabecalho titulo="Checks de Recebimento" dica={mb51Ate ? `Entradas do SAP até ${formatDate(mb51Ate)}` : undefined}>
        {editavel && (
          <>
            <Acao icone={FileUp} rotulo="Importar MB51" loading={importando} onClick={() => document.getElementById('imp-mb51')?.click()} />
            <input
              id="imp-mb51" type="file" accept=".xlsx,.xlsb,.xls,.csv" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) importarMB51(f); e.target.value = ''; }}
            />
          </>
        )}
        <Acao icone={FileSpreadsheet} rotulo="Excel" loading={gerando} onClick={exportar} />
      </Cabecalho>

      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          <TabsTrigger value="conferencia">Conferência</TabsTrigger>
          {CHECKS.map((k, i) => (
            <TabsTrigger key={k.id} value={k.id}>
              {k.nome} <span className="text-[12px] font-normal text-subtle tabular">{consultas[i].data ? formatNumber(consultas[i].data.length, 0) : '…'}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="conferencia">
          <ConferenciaRecebimento editavel={editavel} consumivel={consumivel} aoTrocar={setConsumivel} />
        </TabsContent>
        {CHECKS.map((k, i) => {
          const dados = consultas[i].data ?? [];
          return (
            <TabsContent key={k.id} value={k.id}>
              <DataTable
                colunas={k.colunas}
                dados={dados}
                carregando={consultas[i].isLoading}
                rowKey={(r) => JSON.stringify(r)}
                paginacao={100}
                autofiltro
                onRowClick={k.alvo && ((r) => setAlvo(k.alvo!(r)))}
                aoFiltrar={k.id === aba ? setVisiveis : undefined}
              />
            </TabsContent>
          );
        })}
      </Tabs>
      {aba !== 'conferencia' && <JanelaRecebimento alvo={alvo} aoFechar={() => setAlvo(null)} />}
    </div>
  );
}
