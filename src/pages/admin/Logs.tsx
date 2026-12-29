import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileDown, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { FiltroLista, FiltroTexto } from '@/components/ui/filtro';
import { DataTable, type Coluna } from '@/components/DataTable';
import { exportarExcel } from '@/lib/exportar';
import { formatDateTime } from '@/lib/utils';
import type { LogTransacao } from '@/types';

const TIPOS = [
  'Entrada', 'Saida', 'EdicaoCompra - Criacao', 'EdicaoCompra - Alteracao', 'EdicaoCompra - Excluir', 'EdicaoCompra - Desfazer Exclusao',
  'EdicaoCompra - Consulta', 'EdicaoCompra - IMPORT PI', 'FollowFornecedor - Importacao',
  'FollowFornecedor - Exportacao', 'FollowFornecedor - Avaliacao',
  'ListaCompras - Alteracao Massa - Importacao', 'ListaCompras - Alteracao Massa - Exportacao',
];

export default function AdminLogs() {
  const [tipo, setTipo] = useState('');
  const [item, setItem] = useState('');
  const [dataInicio, setDataInicio] = useState('');

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['logs', tipo, item, dataInicio],
    queryFn: async () => {
      let q = supabase
        .from('log_transacoes')
        .select('*, usuario:usuarios(nome, email)')
        .order('dt_transacao', { ascending: false })
        .limit(2000);
      if (tipo) q = q.ilike('transacao', `${tipo}%`);
      if (item) q = q.eq('cd_item_transacao', Number(item));
      if (dataInicio) q = q.gte('dt_transacao', dataInicio);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []).map((l: any) => ({
        ...l,
        usuario_nome: l.usuario?.nome ?? (l.cd_usuario_legado ? `Legado #${l.cd_usuario_legado}` : ''),
      }));
    },
  });

  const colunas: Coluna<LogTransacao & { usuario_nome: string }>[] = [
    { key: 'cd_transacao', titulo: 'ID' },
    { key: 'dt_transacao', titulo: 'Data/Hora', render: (l) => formatDateTime(l.dt_transacao) },
    { key: 'usuario_nome', titulo: 'Usuário' },
    { key: 'transacao', titulo: 'Transação' },
    { key: 'cd_item_transacao', titulo: 'Item' },
    { key: 'campo_editado', titulo: 'Campo' },
    { key: 'info_anterior', titulo: 'Anterior' },
    { key: 'info_atual', titulo: 'Atual' },
  ];

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Logs">
        <Acao icone={RefreshCw} rotulo="Atualizar" soIcone onClick={() => refetch()} />
        <Acao icone={FileDown} rotulo="Exportar" onClick={() => exportarExcel(colunas.map((c) => ({ key: c.key, titulo: c.titulo })), data ?? [], 'SysPlan_Logs')} />
      </Cabecalho>

      <DataTable
        colunas={colunas}
        dados={data ?? []}
        carregando={isLoading}
        rowKey={(l) => l.cd_transacao}
        paginacao={100}
        filtros={
          <>
            <FiltroLista rotulo="Tipo de transação" todos="Todas" largura={170} value={tipo} onChange={setTipo} opcoes={TIPOS} />
            <FiltroTexto rotulo="Item (CD)" numero value={item} onChange={setItem} />
            <FiltroTexto rotulo="A partir de" tipo="date" largura={130} value={dataInicio} onChange={setDataInicio} />
          </>
        }
        filtrosAtivos={[tipo, item, dataInicio].filter(Boolean).length}
        aoLimparFiltros={() => { setTipo(''); setItem(''); setDataInicio(''); }}
      />
    </div>
  );
}
