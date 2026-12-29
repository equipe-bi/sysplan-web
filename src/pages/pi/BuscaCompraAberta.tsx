import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FiltroLista } from '@/components/ui/filtro';
import { useAuth } from '@/context/AuthContext';
import { fetchAll, supabase } from '@/lib/supabase';
import { formatDate, formatNumber } from '@/lib/utils';
import type { CompraLista } from '@/types';

const CAMPOS =
  'cd_compra, dc_comprador, dc_canal, dc_grupo, dc_subgrupo, dc_formato, dc_sexo, dc_griffe, dc_linha, nr_quantidade, nr_fob_negociado, nr_preco_varejo, dt_recebimento, dc_fornecedor, cd_material_fornecedor, cd_pedido_fornecedor, dc_observacao';

type Aberta = Pick<
  CompraLista,
  | 'cd_compra' | 'dc_comprador' | 'dc_canal' | 'dc_grupo' | 'dc_subgrupo' | 'dc_formato' | 'dc_sexo' | 'dc_griffe' | 'dc_linha'
  | 'nr_quantidade' | 'nr_fob_negociado' | 'nr_preco_varejo' | 'dt_recebimento' | 'dc_fornecedor' | 'cd_material_fornecedor'
  | 'cd_pedido_fornecedor' | 'dc_observacao'
>;

const mes = (c: Aberta) => c.dt_recebimento?.slice(0, 7) ?? '';
const temPI = (c: Aberta) => (c.cd_pedido_fornecedor?.trim() ? 'com' : 'sem');

/** Filtros da janela: o que cada um compara. A lista de cada filtro só traz o que existe com os outros aplicados. */
const FILTROS = {
  comprador: (c: Aberta) => c.dc_comprador ?? '',
  canal: (c: Aberta) => c.dc_canal ?? '',
  grupo: (c: Aberta) => c.dc_grupo ?? '',
  subgrupo: (c: Aberta) => c.dc_subgrupo ?? '',
  formato: (c: Aberta) => c.dc_formato ?? '',
  sexo: (c: Aberta) => c.dc_sexo ?? '',
  griffe: (c: Aberta) => c.dc_griffe ?? '',
  recebimento: mes,
  pi: temPI,
};
type Filtro = keyof typeof FILTROS;
const NOMES = Object.keys(FILTROS) as Filtro[];
const VAZIOS = Object.fromEntries(NOMES.map((f) => [f, ''])) as Record<Filtro, string>;

/** Compras com status ABERTO, para escolher a que recebe a PI. Escolher só preenche a tela; quem grava é o Salvar de lá. */
export function BuscaCompraAberta({
  resumoPI,
  aoEscolher,
  aoFechar,
}: {
  resumoPI: string;
  /** Traz a compra para a tela; falso quando não deu certo e a janela deve continuar aberta */
  aoEscolher: (cdCompra: number) => Promise<boolean>;
  aoFechar: () => void;
}) {
  const { usuario } = useAuth();
  // como na Lista de Compras, começa no comprador da pessoa
  const [valores, setValores] = useState<Record<Filtro, string>>({
    ...VAZIOS,
    comprador: usuario?.filtro_comprador && usuario.filtro_comprador !== 'GERAL' ? usuario.filtro_comprador : '',
  });
  const [abrindo, setAbrindo] = useState<number | null>(null);

  const { data: abertas, isLoading, error } = useQuery({
    queryKey: ['compras_abertas_pi'],
    staleTime: 0,
    queryFn: () =>
      fetchAll<Aberta>((inicio, fim) =>
        supabase
          .from('vw_controle_compras_lista')
          .select(CAMPOS)
          .eq('dc_status', 'ABERTO')
          .order('dt_recebimento')
          .order('cd_compra')
          .range(inicio, fim) as unknown as PromiseLike<{ data: Aberta[] | null; error: any }>,
      ),
  });

  const { filtradas, opcoes } = useMemo(() => {
    const passa = (c: Aberta, menos?: Filtro) => NOMES.every((f) => f === menos || !valores[f] || FILTROS[f](c) === valores[f]);
    const todas = abertas ?? [];
    return {
      filtradas: todas.filter((c) => passa(c)),
      opcoes: Object.fromEntries(
        NOMES.map((f) => [f, [...new Set([...todas.filter((c) => passa(c, f)).map(FILTROS[f]), valores[f]])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR'))]),
      ) as Record<Filtro, string[]>,
    };
  }, [abertas, valores]);

  const escolher = async (cd: number) => {
    if (abrindo) return;
    setAbrindo(cd);
    if (await aoEscolher(cd)) aoFechar();
    else setAbrindo(null);
  };

  const filtro = (f: Filtro) => ({ value: valores[f], onChange: (v: string) => setValores((x) => ({ ...x, [f]: v })) });

  const colunas: Coluna<Aberta>[] = [
    { key: 'cd_compra', titulo: 'CD', render: (c) => <b className="font-semibold">{c.cd_compra}</b> },
    { key: 'dc_griffe', titulo: 'Griffe', className: 'max-w-[190px]' },
    { key: 'dc_canal', titulo: 'Canal' },
    { key: 'dc_grupo', titulo: 'Grupo' },
    { key: 'dc_subgrupo', titulo: 'Sub Grupo' },
    { key: 'dc_formato', titulo: 'Formato' },
    { key: 'dc_sexo', titulo: 'Sexo' },
    { key: 'nr_quantidade', titulo: 'Qtde', render: (c) => formatNumber(c.nr_quantidade, 0) },
    { key: 'nr_fob_negociado', titulo: 'Fob', render: (c) => formatNumber(c.nr_fob_negociado) },
    { key: 'nr_preco_varejo', titulo: 'Preço', render: (c) => formatNumber(c.nr_preco_varejo) },
    { key: 'dt_recebimento', titulo: 'Recebimento', render: (c) => formatDate(c.dt_recebimento) },
    { key: 'dc_fornecedor', titulo: 'Fornecedor' },
    { key: 'cd_material_fornecedor', titulo: 'Ref' },
    { key: 'cd_pedido_fornecedor', titulo: 'PI' },
    { key: 'dc_linha', titulo: 'Linha' },
    { key: 'dc_observacao', titulo: 'Observação' },
    {
      key: '__acoes',
      titulo: '',
      ordenavel: false,
      className: 'sticky right-0 bg-card',
      render: (c) => (
        <Button size="sm" variant="outline" className="h-7" loading={abrindo === c.cd_compra} disabled={!!abrindo} onClick={(e) => { e.stopPropagation(); escolher(c.cd_compra); }}>
          Escolher
        </Button>
      ),
    },
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && aoFechar()}>
      <DialogContent className="w-[97vw] max-w-[1340px]" aria-describedby={resumoPI ? undefined : ''}>
        <DialogHeader>
          <DialogTitle>Compras em aberto</DialogTitle>
          {resumoPI && <DialogDescription>{resumoPI}</DialogDescription>}
        </DialogHeader>
        <div className="min-w-0">
          {error ? (
            <p className="py-12 text-center text-[13.5px] text-neg">Não foi possível carregar as compras: {(error as Error).message}</p>
          ) : (
            <DataTable
              colunas={colunas}
              dados={filtradas}
              carregando={isLoading}
              rowKey={(c) => c.cd_compra}
              onRowClick={(c) => escolher(c.cd_compra)}
              altura="max(240px, calc(94dvh - 250px))"
              filtrosAtivos={NOMES.filter((f) => valores[f]).length}
              aoLimparFiltros={() => setValores(VAZIOS)}
              filtros={
                <>
                  <FiltroLista rotulo="Comprador" largura={104} opcoes={opcoes.comprador} {...filtro('comprador')} />
                  <FiltroLista rotulo="Canal" largura={82} opcoes={opcoes.canal} {...filtro('canal')} />
                  <FiltroLista rotulo="Grupo" largura={86} opcoes={opcoes.grupo} {...filtro('grupo')} />
                  <FiltroLista rotulo="Sub Grupo" largura={100} opcoes={opcoes.subgrupo} {...filtro('subgrupo')} />
                  <FiltroLista rotulo="Formato" largura={92} opcoes={opcoes.formato} {...filtro('formato')} />
                  <FiltroLista rotulo="Sexo" largura={80} opcoes={opcoes.sexo} {...filtro('sexo')} />
                  <FiltroLista rotulo="Griffe" todos="Todas" largura={96} opcoes={opcoes.griffe} {...filtro('griffe')} />
                  <FiltroLista rotulo="Recebimento" largura={112} opcoes={opcoes.recebimento.map((m): [string, string] => [m, m.split('-').reverse().join('/')])} {...filtro('recebimento')} />
                  <FiltroLista rotulo="PI" todos="Todas" largura={70} opcoes={opcoes.pi.map((v): [string, string] => [v, v === 'com' ? 'Com PI' : 'Sem PI'])} {...filtro('pi')} />
                </>
              }
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
