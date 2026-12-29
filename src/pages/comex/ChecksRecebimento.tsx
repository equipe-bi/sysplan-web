import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, FileUp } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { DataTable } from '@/components/DataTable';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { exportarExcel, lerPlanilha } from '@/lib/exportar';
import { formatDate } from '@/lib/utils';
import { CheckMB51 } from './CheckMB51';

/**
 * Checks de recebimento (consultas de auditoria do legado).
 * As entradas do SAP (MB51) vêm da carga do Napalma.
 */
const CHECKS = [
  { id: 'pi_duplicado', nome: 'PI Duplicado', view: 'vw_check_pi_duplicado' },
  { id: 'po_duplicado', nome: 'PO Duplicado', view: 'vw_check_po_duplicado' },
  { id: 'gp_nao_cadastrado', nome: 'GP não cadastrado', view: 'vw_check_gp_nao_cadastrado' },
  { id: 'volume_dif', nome: 'Diferença de Volume (MB51)', view: 'vw_check_volume_dif' },
  { id: 'fup_fora_sysplan', nome: 'FUP Comex fora do Sysplan', view: 'vw_check_fup_comex_fora_sysplan' },
  { id: 'fup_dif_volume', nome: 'Dif. Volume FUP Comex', view: 'vw_check_fup_comex_dif_volume' },
  { id: 'multiplos_pendentes', nome: 'Múltiplos embarques pendentes', view: 'vw_multiplos_embarques_pendentes' },
];

export default function ChecksRecebimento() {
  const { usuario, podeEditar, registraLog } = useAuth();
  const qc = useQueryClient();
  const [aba, setAba] = useState('mb51');
  const [importando, setImportando] = useState(false);
  const editavel = podeEditar('checks_recebimento');

  const consultas = CHECKS.map((c) =>
    useQuery({
      queryKey: ['check', c.id],
      queryFn: async () => {
        const { data, error } = await supabase.from(c.view).select('*').limit(5000);
        if (error) throw error;
        return data as any[];
      },
    }),
  );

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

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Checks de Recebimento" dica={mb51Ate ? `Entradas do SAP até ${formatDate(mb51Ate)}` : undefined}>
        {podeEditar('checks_recebimento') && (
          <>
            <Acao icone={FileUp} rotulo="Importar MB51" loading={importando} onClick={() => document.getElementById('imp-mb51')?.click()} />
            <input
              id="imp-mb51" type="file" accept=".xlsx,.xlsb,.xls,.csv" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) importarMB51(f); e.target.value = ''; }}
            />
          </>
        )}
      </Cabecalho>

      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          <TabsTrigger value="mb51">Divergências MB51</TabsTrigger>
          {CHECKS.map((c, i) => (
            <TabsTrigger key={c.id} value={c.id}>
              {c.nome} ({consultas[i].data?.length ?? '…'})
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="mb51">
          <CheckMB51 editavel={editavel} />
        </TabsContent>
        {CHECKS.map((c, i) => {
          const dados = consultas[i].data ?? [];
          const cols = dados.length > 0
            ? Object.keys(dados[0]).map((k) => ({ key: k, titulo: k }))
            : [{ key: 'x', titulo: '' }];
          return (
            <TabsContent key={c.id} value={c.id}>
              <div className="mb-2 flex justify-end">
                <Button
                  variant="outline" size="sm"
                  onClick={() => exportarExcel(cols, dados, `SysPlan_Check_${c.id}`)}
                >
                  <FileDown /> Exportar
                </Button>
              </div>
              <DataTable
                colunas={cols}
                dados={dados}
                carregando={consultas[i].isLoading}
                rowKey={(r) => JSON.stringify(r)}
              />
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
}
