import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { Cabecalho } from '@/components/layout/Cabecalho';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Card } from '@/components/ui/card';
import { Badge, Skeleton } from '@/components/ui/misc';
import { cn, formatDate, formatDateTime, formatNumber } from '@/lib/utils';

/** Bases que a carga do Napalma traz do SQL Server toda madrugada (etapa "sysplan" do ETL); ninguém importa arquivo */
const BASES: [string, string][] = [
  ['pedido_sap', 'Pedidos do SAP'],
  ['fup_comex', 'FUP Comex'],
  ['mb51', 'Entradas do SAP (MB51)'],
  ['ajuste_dia', 'Entradas do SAP: dia que conta no mês anterior'],
  ['material', 'Cadastro de material'],
  ['pdv_loja', 'PDV: lojas do SAP'],
  ['pdv_movimento', 'PDV: movimento das lojas'],
  ['pdv', 'PDV: cadastro'],
  ['pdv_depara', 'PDV: vínculo com o SAP'],
];

/** O que só existe em arquivo, e a tela que recebe */
const POR_ARQUIVO: [string, string][] = [
  ['PI do fornecedor', 'Cadastro de PI'],
  ['Resposta do follow-up', 'Follow-up Fornecedor'],
  ['MB51 mais novo que o da carga', 'Checks de Recebimento'],
];
const TIPOS: Record<string, string> = { mb51: 'MB51', followup_fornecedor: 'Resposta do follow-up' };
const DOIS_DIAS = 2 * 24 * 60 * 60_000;

interface Carga {
  base: string;
  linhas: number;
  dados_ate: string | null;
  conferido_em: string | null;
}

function Bases() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['cargas'],
    queryFn: async () => {
      const { data, error } = await supabase.from('cargas').select('base, linhas, dados_ate, conferido_em');
      if (error) throw error;
      return new Map((data as Carga[]).map((c) => [c.base, c]));
    },
    retry: false,
  });

  return (
    <Card className="overflow-hidden">
      <table className="w-full text-[13.5px] tabular">
        <thead>
          <tr className="border-b text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            <th className="px-4 py-2.5 sm:px-5">Base</th>
            <th className="px-3 py-2.5 text-right max-sm:hidden">Linhas</th>
            <th className="px-3 py-2.5 max-sm:hidden">Dados até</th>
            <th className="px-4 py-2.5 text-right sm:px-5">Conferida em</th>
          </tr>
        </thead>
        <tbody>
          {BASES.map(([id, nome]) => {
            const c = data?.get(id);
            const atrasada = !!c?.conferido_em && Date.now() - new Date(c.conferido_em).getTime() > DOIS_DIAS;
            return (
              <tr key={id} className="border-b last:border-0">
                <td className="px-4 py-2.5 sm:px-5">
                  {nome}
                  {c && (
                    <span className="block text-[12px] text-muted-foreground sm:hidden">
                      {formatNumber(c.linhas, 0)} linhas{c.dados_ate && ` · até ${formatDate(c.dados_ate)}`}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right max-sm:hidden">{c ? formatNumber(c.linhas, 0) : '—'}</td>
                <td className="px-3 py-2.5 max-sm:hidden">{formatDate(c?.dados_ate) || '—'}</td>
                <td className={cn('whitespace-nowrap px-4 py-2.5 text-right sm:px-5', atrasada && 'font-medium text-warn')}>
                  {isLoading ? <Skeleton className="ml-auto h-4 w-24" /> : formatDateTime(c?.conferido_em).slice(0, -3) || '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {isError && <p className="border-t px-4 py-2.5 text-[13px] text-muted-foreground sm:px-5">Ainda sem a primeira carga.</p>}
    </Card>
  );
}

export default function AdminImportacoes() {
  const { data: historico, isLoading } = useQuery({
    queryKey: ['importacoes'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('importacoes')
        .select('*, usuario:usuarios(nome)')
        .order('criado_em', { ascending: false })
        .limit(200);
      if (error) throw error;
      return data as any[];
    },
  });

  const colunas: Coluna<any>[] = [
    { key: 'criado_em', titulo: 'Data', render: (r) => formatDateTime(r.criado_em) },
    { key: 'tipo', titulo: 'Tipo', render: (r) => TIPOS[r.tipo] ?? r.tipo },
    { key: 'nome_arquivo', titulo: 'Arquivo' },
    { key: 'total_linhas', titulo: 'Linhas' },
    { key: 'linhas_validas', titulo: 'Válidas' },
    { key: 'linhas_erro', titulo: 'Erros' },
    {
      key: 'status', titulo: 'Status',
      render: (r) => <Badge variant={r.status === 'aplicado' ? 'success' : 'secondary'}>{r.status}</Badge>,
    },
    { key: 'usuario', titulo: 'Usuário', render: (r) => r.usuario?.nome ?? '' },
  ];

  return (
    <div className="space-y-6">
      <Cabecalho titulo="Importações" />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="space-y-3">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em]">Automáticas, toda madrugada</h2>
          <Bases />
        </section>
        <section className="space-y-3">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em]">Ainda por arquivo</h2>
          <Card className="divide-y">
            {POR_ARQUIVO.map(([oQue, onde]) => (
              <p key={oQue} className="px-4 py-2.5 text-[13.5px] sm:px-5">
                {oQue}
                <span className="block text-[12px] text-muted-foreground">{onde}</span>
              </p>
            ))}
          </Card>
        </section>
      </div>

      <section className="space-y-3">
        <h2 className="text-[17px] font-semibold tracking-[-0.015em]">Arquivos importados</h2>
        <DataTable colunas={colunas} dados={historico ?? []} carregando={isLoading} rowKey={(r) => r.id} busca={false} paginacao={20} altura="400px" />
      </section>
    </div>
  );
}
