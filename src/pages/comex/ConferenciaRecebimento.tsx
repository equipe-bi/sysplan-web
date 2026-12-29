import { useMemo, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Alternar } from '@/components/ui/alternar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FiltroLista } from '@/components/ui/filtro';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/misc';
import { A_RESOLVER, CONSUMIVEIS, SITUACOES, chaveDe, correcaoDireta, explicar, mesDe, periodo, type Ajuste, type LinhaCheck, type Situacao } from '@/lib/check-recebimento';
import { cn, formatDate, formatNumber } from '@/lib/utils';
import type { Compra } from '@/types';
import { EdicaoCompra } from '../compras/EdicaoCompra';
import { Miniatura, useMapaFotos } from '../compras/FotoProduto';
import { DetalheRecebimento, type AlvoDetalhe } from './DetalheRecebimento';
import { ResumoConferencia } from './ResumoConferencia';
import { useAjustes, useConferencia } from './useConferencia';

const COM_TUDO = ['aguardando', 'ok', 'tudo'];
const VAZIO: LinhaCheck[] = [];
/** Dá para resolver várias de uma vez: as de data, menos o pedido dividido que já entrou, e as que chegaram sem compra */
const marcavel = (l: LinhaCheck) => l.status === 'so_mb51' || ((l.status === 'antecipar' || l.status === 'empurrar') && l.compras.length > 0 && !l.entrou);
const unicos = (valores: (string | undefined)[]) => [...new Set(valores.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
const pedidos = (n: number) => `${formatNumber(n, 0)} ${n === 1 ? 'pedido' : 'pedidos'}`;

/** Nova data direto na linha, para o que ainda não chegou */
function NovaData({ salvando, aoMudar }: { salvando: boolean; aoMudar: (data: string) => void }) {
  const [data, setData] = useState('');
  return (
    <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (data) aoMudar(data); }}>
      <Input type="date" aria-label="Novo recebimento" value={data} onChange={(e) => setData(e.target.value)} className="h-8 w-[132px] px-2 text-[12.5px]" />
      <Button type="submit" variant="outline" size="sm" className="px-2.5 text-[12.5px]" disabled={!data || salvando}>Mudar</Button>
    </form>
  );
}

/** Detalhe do recebimento e a janela da compra que se abre a partir dele; as outras abas também usam */
export function JanelaRecebimento({ alvo, aoFechar }: { alvo: AlvoDetalhe | null; aoFechar: () => void }) {
  const { podeVer, podeEditar } = useAuth();
  const { ajustar, tirar, salvando, atualizar } = useAjustes();
  const [compra, setCompra] = useState<{ cd: number; inicial?: Partial<Compra> } | null>(null);
  const editaLista = podeEditar('lista_compras');

  const abrir = async (cd: number) => {
    if (editaLista) {
      const { data, error } = await supabase.rpc('fn_bloquear_compra', { p_cd_compra: cd, p_bloquear: true });
      if (error) return void toast.error(error.message);
      if (data === false) return void toast.warning('Compra em edição por outra pessoa.');
    }
    setCompra({ cd });
  };

  if (compra) {
    return (
      <EdicaoCompra
        cdCompra={compra.cd}
        inicial={compra.inicial}
        somenteLeitura={!editaLista}
        onFechar={(salvou) => {
          setCompra(null);
          if (!salvou) return;
          atualizar();
          aoFechar();
        }}
      />
    );
  }
  if (!alvo) return null;
  return (
    <DetalheRecebimento
      key={chaveDe(alvo)}
      alvo={alvo}
      editavel={podeEditar('checks_recebimento')}
      salvando={salvando}
      aoSalvar={async (a) => (await ajustar(a)) && aoFechar()}
      aoTirar={alvo.status && alvo.status !== 'ok' ? async () => (await tirar([alvo.pedido.slice(0, 10)])) && aoFechar() : undefined}
      aoAbrirCompra={podeVer('lista_compras') ? abrir : undefined}
      aoCadastrar={editaLista ? () => setCompra({ cd: 0, inicial: { dc_status: 'ESTOQUE', dc_grupo: alvo.grupo, dc_canal: alvo.canal, dc_griffe: alvo.griffe, cd_pedido_sap: alvo.pedido, cd_material_pai: alvo.material, dt_recebimento: alvo.dt_sap, nr_quantidade: alvo.qtde_sap } }) : undefined}
      aoFechar={aoFechar}
    />
  );
}

export function ConferenciaRecebimento({ editavel, consumivel, aoTrocar }: { editavel: boolean; consumivel: boolean; aoTrocar: (consumivel: boolean) => void }) {
  const [situacao, setSituacao] = useState<string>('');
  const [filtros, setFiltros] = useState({ grupo: '', canal: '', griffe: '', mes: '' });
  const [marcadas, setMarcadas] = useState<Set<string | number>>(new Set());
  const [dataLote, setDataLote] = useState('');
  const [aberta, setAberta] = useState<LinhaCheck | null>(null);
  const [verFora, setVerFora] = useState(false);

  const { data, isLoading, isPlaceholderData, error } = useConferencia(COM_TUDO.includes(situacao));
  const { ajustar, tirar, devolver, salvando } = useAjustes();
  const mapaFotos = useMapaFotos();

  const doTipo = useMemo(() => (data?.linhas ?? VAZIO).filter((l) => (l.grupo === CONSUMIVEIS) === consumivel), [data, consumivel]);
  const daSituacao = useMemo(
    () =>
      doTipo.filter((l) => {
        if (situacao === 'tudo') return true;
        if (situacao === 'parcial') return (l.meses_sap ?? 0) > 1;
        if (situacao === 'repetida') return l.compras.length > 1;
        return situacao ? l.status === situacao : A_RESOLVER.includes(l.status);
      }),
    [doTipo, situacao],
  );
  const linhas = useMemo(
    () =>
      daSituacao.filter(
        (l) =>
          (!filtros.grupo || l.grupo === filtros.grupo) && (!filtros.canal || l.canal === filtros.canal) && (!filtros.griffe || l.griffe === filtros.griffe) &&
          (!filtros.mes || l.dt_compra?.startsWith(filtros.mes) || l.dt_sap?.startsWith(filtros.mes)),
      ),
    [daSituacao, filtros],
  );
  const meses = useMemo(() => [...new Set(daSituacao.flatMap((l) => [l.dt_compra?.slice(0, 7), l.dt_sap?.slice(0, 7)]).filter((m): m is string => !!m))].sort().reverse(), [daSituacao]);

  const escolher = (s: string) => {
    setSituacao(s);
    setMarcadas(new Set());
  };
  const filtrar = (campo: keyof typeof filtros) => (valor: string) => setFiltros((f) => ({ ...f, [campo]: valor }));

  // só vale o que ainda está na tela: a linha resolvida sai da lista e da marcação
  const selecao = linhas.filter((l) => marcadas.has(chaveDe(l)) && marcavel(l));
  const comData = selecao.filter((l) => l.status !== 'so_mb51');
  const diretas = comData.flatMap((l) => correcaoDireta(l)?.ajuste ?? []);
  const semCompra = unicos(selecao.filter((l) => l.status === 'so_mb51').map((l) => l.pedido.slice(0, 10)));
  const emLote = async (acao: Promise<boolean>) => {
    if (!(await acao)) return;
    setMarcadas(new Set());
    setDataLote('');
  };

  const acao = (l: LinhaCheck) => {
    if (!editavel) return null;
    const direta = correcaoDireta(l);
    const botao = (rotulo: string, aoClicar: () => void, variant: 'outline' | 'ghost' = 'outline') => (
      <Button variant={variant} size="sm" className="px-2.5 text-[12.5px]" disabled={salvando} onClick={aoClicar}>{rotulo}</Button>
    );
    if (direta) return botao(direta.rotulo, () => ajustar([direta.ajuste]));
    if (l.status === 'empurrar' && !l.entrou && l.compras.length === 1) return <NovaData salvando={salvando} aoMudar={(dt) => ajustar([{ cd_compra: l.compras[0].cd_compra, dt_recebimento: dt }])} />;
    if (l.status === 'so_mb51') return botao(l.soltas ? 'Ligar a uma compra' : 'Resolver', () => setAberta(l), l.soltas ? 'outline' : 'ghost');
    return A_RESOLVER.includes(l.status) ? botao(l.entrou ? 'Ver entrada' : 'Resolver', () => setAberta(l), 'ghost') : null;
  };

  const colunas: Coluna<LinhaCheck>[] = [
    { key: '__foto', titulo: 'Foto', ordenavel: false, render: (l) => <Miniatura materialPai={l.material} guardada={mapaFotos?.get(l.compras[0]?.cd_material_fornecedor ?? '') ?? mapaFotos?.get(l.material)} /> },
    { key: 'pedido', titulo: 'Pedido SAP', className: 'font-semibold', abaixo: [{ key: 'material', titulo: 'Material' }] },
    {
      key: 'status', titulo: 'Situação', className: 'max-w-[230px]', valor: (l) => SITUACOES[l.status].nome,
      render: (l) => <Badge className={SITUACOES[l.status].selo}>{SITUACOES[l.status].nome}</Badge>,
      abaixo: [{ key: 'explica', titulo: 'O que houve', valor: explicar, render: explicar }],
    },
    {
      key: 'mes_compra', titulo: 'Previsto', className: 'font-medium', valor: (l) => l.dt_compra?.slice(0, 7), render: (l) => mesDe(l.dt_compra),
      abaixo: [{ key: 'dt_compra', titulo: 'Data', render: (l) => formatDate(l.dt_compra) }],
    },
    {
      key: 'mes_sap', titulo: 'Chegou', className: 'font-medium', valor: (l) => l.dt_sap?.slice(0, 7),
      render: (l) => (
        <span className={cn('inline-flex items-center gap-1', l.status === 'antecipar' && 'text-info', l.status === 'empurrar' && 'text-warn')}>
          {l.dt_compra && <ArrowRight className="h-3 w-3 text-subtle" aria-hidden="true" />}
          {mesDe(l.dt_sap)}
        </span>
      ),
      abaixo: [{ key: 'dt_sap', titulo: 'Data', render: (l) => periodo(l.dt_sap, l.dt_sap_ultima) }],
    },
    { key: 'qtde_compra', titulo: 'Qtde compra', render: (l) => formatNumber(l.qtde_compra, 0), abaixo: [{ key: 'qtde_sap', titulo: 'SAP', render: (l) => formatNumber(l.qtde_sap, 0) }] },
    // antes do que só identifica: em tela estreita o ajuste aparece sem correr a tabela
    ...(editavel && !['ok', 'aguardando'].includes(situacao)
      ? [{ key: '__acoes', titulo: 'Ajuste', ordenavel: false, className: 'max-w-none', render: (l: LinhaCheck) => <div onClick={(e) => e.stopPropagation()} className="flex">{acao(l)}</div> }]
      : []),
    { key: 'gp', titulo: 'GP', className: 'max-w-[210px]', valor: (l) => l.gp ?? l.descricao, render: (l) => l.gp ?? l.descricao, abaixo: [{ key: 'grupo', titulo: 'Grupo' }] },
    { key: 'griffe', titulo: 'Griffe', className: 'font-medium max-w-[170px]', abaixo: [{ key: 'canal', titulo: 'Canal' }] },
    {
      key: 'cd_compra', titulo: 'Compra', valor: (l) => l.compras.map((c) => c.cd_compra).join(', '), render: (l) => l.compras.map((c) => c.cd_compra).join(', '),
      abaixo: [{ key: 'fornecedor', titulo: 'Fornecedor', valor: (l) => l.compras[0]?.dc_fornecedor, render: (l) => l.compras[0]?.dc_fornecedor }],
    },
  ];

  const faixa = selecao.length > 0 && (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 text-[13px] shadow-card">
      <span className="mr-1 font-medium">{pedidos(selecao.length)}</span>
      {diretas.length > 0 && (
        <Button size="sm" loading={salvando} onClick={() => emLote(ajustar(diretas))}>Usar o mês do SAP ({diretas.length})</Button>
      )}
      {comData.length > 0 && (
        <span className="flex items-center gap-1.5">
          <Input type="date" aria-label="Recebimento para todas" value={dataLote} onChange={(e) => setDataLote(e.target.value)} className="h-8 w-[136px] px-2 text-[12.5px]" />
          <Button variant="outline" size="sm" disabled={!dataLote || salvando} onClick={() => emLote(ajustar(comData.flatMap((l) => l.compras.map((c): Ajuste => ({ cd_compra: c.cd_compra, dt_recebimento: dataLote })))))}>
            Mudar a data ({comData.length})
          </Button>
        </span>
      )}
      {semCompra.length > 0 && (
        <Button variant="outline" size="sm" disabled={salvando} onClick={() => emLote(tirar(semCompra))}>Tirar da conferência ({pedidos(semCompra.length)})</Button>
      )}
      <button type="button" aria-label="Desmarcar" onClick={() => setMarcadas(new Set())} className="ml-auto rounded p-1 text-subtle transition-colors hover:text-foreground"><X className="h-4 w-4" /></button>
    </div>
  );

  if (error) return <p className="rounded-2xl border bg-card px-4 py-10 text-center text-[13.5px] text-muted-foreground shadow-card">A conferência não abriu: {(error as Error).message}</p>;

  return (
    <div className="space-y-3">
      <div className="flex">
        <Alternar rotulo="Tipo" valor={consumivel ? 'consumiveis' : 'produtos'} opcoes={[['produtos', 'Produtos'], ['consumiveis', 'Consumíveis']]} aoTrocar={(v) => { aoTrocar(v === 'consumiveis'); escolher(''); setFiltros({ grupo: '', canal: '', griffe: '', mes: '' }); }} />
      </div>
      <ResumoConferencia resumo={(data?.resumo ?? []).filter((r) => r.consumivel === consumivel)} situacao={situacao} aoEscolher={escolher} carregando={isLoading} />
      <DataTable
        key={`${consumivel}|${situacao}`}
        colunas={colunas}
        dados={linhas}
        carregando={isLoading || (isPlaceholderData && COM_TUDO.includes(situacao))}
        rowKey={chaveDe}
        paginacao={100}
        autofiltro
        principais={['status', 'explica', 'mes_compra', 'mes_sap', 'qtde_compra', 'qtde_sap', 'griffe', 'gp']}
        onRowClick={(l) => setAberta(l)}
        marcacao={editavel && linhas.some(marcavel) ? { marcadas, aoMudar: setMarcadas, podeMarcar: marcavel } : undefined}
        faixa={faixa || undefined}
        filtrosAtivos={Object.values(filtros).filter(Boolean).length + (situacao ? 1 : 0)}
        aoLimparFiltros={() => { setFiltros({ grupo: '', canal: '', griffe: '', mes: '' }); escolher(''); }}
        filtros={
          <>
            <FiltroLista rotulo="Situação" value={situacao} onChange={escolher} largura={128} todos="A resolver" opcoes={[...(Object.keys(SITUACOES) as Situacao[]).map((s): [string, string] => [s, SITUACOES[s].nome]), ['parcial', 'Chegou em mais de um mês'], ['repetida', 'Repetida na lista'], ['tudo', 'Tudo']]} />
            {!consumivel && <FiltroLista rotulo="Grupo" value={filtros.grupo} onChange={filtrar('grupo')} opcoes={unicos(daSituacao.map((l) => l.grupo))} />}
            <FiltroLista rotulo="Canal" value={filtros.canal} onChange={filtrar('canal')} opcoes={unicos(daSituacao.map((l) => l.canal))} />
            <FiltroLista rotulo="Griffe" value={filtros.griffe} onChange={filtrar('griffe')} largura={120} opcoes={unicos(daSituacao.map((l) => l.griffe))} />
            <FiltroLista rotulo="Mês" value={filtros.mes} onChange={filtrar('mes')} opcoes={meses.map((m) => [m, mesDe(`${m}-01`)])} />
          </>
        }
        rodape={
          data && data.fora.length > 0 && (
            <button type="button" className="ml-3 underline underline-offset-2 hover:text-foreground" onClick={() => setVerFora(true)}>{pedidos(data.fora.length)} fora da conferência</button>
          )
        }
      />

      <JanelaRecebimento alvo={aberta} aoFechar={() => setAberta(null)} />

      {verFora && data && (
        <Dialog open onOpenChange={setVerFora}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Fora da conferência</DialogTitle>
              <DialogDescription>Pedidos que esta tela não confere.</DialogDescription>
            </DialogHeader>
            <ul className="max-h-[60dvh] divide-y overflow-y-auto text-[13px] scrollbar-thin tabular">
              {data.fora.map((f) => (
                <li key={f.pedido} className="flex items-center justify-between gap-3 py-1.5">
                  <span>{f.pedido} <span className="text-[12px] text-muted-foreground">desde {formatDate(f.em)}</span></span>
                  {editavel && <Button variant="ghost" size="sm" className="h-7 px-2 text-[12.5px]" disabled={salvando} onClick={() => devolver([f.pedido])}>Voltar a conferir</Button>}
                </li>
              ))}
              {!data.fora.length && <li className="py-3 text-muted-foreground">Nenhum.</li>}
            </ul>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
