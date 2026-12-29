import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Columns3,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase, fetchAll, fetchPaginasParalelo } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useCombos, useCompradores } from '@/services/combos';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { FiltroLista, FiltroTexto } from '@/components/ui/filtro';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/misc';
import { exportarExcel, exportarPdf, type ColunaExport } from '@/lib/exportar';
import { anoMes, cn, formatDateTime, formatNumber, formatPercent, hojeISO } from '@/lib/utils';
import type { CompraLista, ConfigColuna } from '@/types';
import { campoParaColuna, renderizador } from './colunas';
import { CadastroMassa } from './CadastroMassa';
import { EdicaoCompra } from './EdicaoCompra';
import { EdicaoMassaCampo } from './EdicaoMassaCampo';
import type { FotoGuardada } from '@/lib/fotos';
import { Miniatura } from './FotoProduto';
import { useExcluirCompras } from './useExcluirCompras';

interface FiltroAvancado {
  campo: string;
  operador: string;
  valor: string;
}

export default function ListaCompras() {
  const { usuario, podeEditar, registraLog } = useAuth();
  const qc = useQueryClient();
  const editavel = podeEditar('lista_compras');

  const filtroInicial = usuario?.filtro_comprador && usuario.filtro_comprador !== 'GERAL'
    ? usuario.filtro_comprador
    : '';
  const [fPO, setFPO] = useState(filtroInicial);
  const [fPI, setFPI] = useState('');
  const [anoMesInicio, setAnoMesInicio] = useState(String(anoMes(-10)));
  const [filtrosAvancados, setFiltrosAvancados] = useState<FiltroAvancado[]>([]);
  const [dialogFiltros, setDialogFiltros] = useState(false);
  const [cdEdicao, setCdEdicao] = useState<number | null>(null);
  const [cadastroMassa, setCadastroMassa] = useState(false);
  const [selecionadas, setSelecionadas] = useState<Set<number>>(new Set());
  const ultimoClicado = useRef<number | null>(null);
  // Filtros rápidos
  const [fGriffe, setFGriffe] = useState('');
  const [fMaterialPai, setFMaterialPai] = useState('');
  const [fProcesso, setFProcesso] = useState('');
  const [fRefFornecedor, setFRefFornecedor] = useState('');
  const [fPedidoSap, setFPedidoSap] = useState('');
  const [fPINum, setFPINum] = useState('');

  // Column visibility (persistido por usuário)
  const [colsModalOpen, setColsModalOpen] = useState(false);
  const [visibleCols, setVisibleCols] = useState<string[] | null>(null);

  const { data: configCols } = useQuery({
    queryKey: ['prm_lista_compras'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('prm_lista_compras')
        .select('*')
        .eq('exibir', 'SIM')
        .order('ordem');
      if (error) throw error;
      return data as ConfigColuna[];
    },
  });

  // All available columns from backend (used in the columns modal). This returns every column
  // configured in prm_lista_compras, not only those currently marked 'exibir'.
  const { data: configColsAll } = useQuery({
    queryKey: ['prm_lista_compras_all'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('prm_lista_compras')
        .select('*')
        .order('ordem');
      if (error) throw error;
      return data as ConfigColuna[];
    },
  });

  const { data: compras, isLoading, refetch } = useQuery({
    queryKey: ['compras_lista', fPO, fPI, anoMesInicio],
    staleTime: 60_000,
    queryFn: async () => {
      const aplicaFiltros = (q: any) => {
        if (anoMesInicio) q = q.gte('nr_anomes', Number(anoMesInicio));
        if (fPO) q = q.eq('dc_comprador', fPO);
        if (fPI) q = q.eq('dc_comprador_grupo', fPI);
        return q;
      };
      // conta primeiro e busca as páginas em paralelo (bem mais rápido que sequencial)
      const { count } = await aplicaFiltros(
        supabase.from('vw_controle_compras_lista').select('cd_compra', { count: 'exact', head: true }),
      );
      return fetchPaginasParalelo<CompraLista>(
        (inicio, fim) =>
          aplicaFiltros(supabase.from('vw_controle_compras_lista').select('*'))
            .order('dt_recebimento', { ascending: true })
            .order('cd_compra')
            .range(inicio, fim),
        count ?? 0,
      );
    },
  });

  const { data: compradores } = useCompradores();
  useCombos();

  const listaCompradores = useMemo(
    () => [...new Set((compradores ?? []).map((c: any) => c.dc_comprador).filter(Boolean))].sort() as string[],
    [compradores],
  );
  const listaCompradorGrupos = useMemo(
    () => [...new Set((compradores ?? []).map((c: any) => c.dc_comprador_grupo).filter(Boolean))].sort() as string[],
    [compradores],
  );

  // Base com os filtros avançados aplicados (antes dos filtros rápidos)
  const baseFiltrada = useMemo(() => {
    let r = compras ?? [];
    for (const f of filtrosAvancados) {
      if (!f.valor) continue;
      const col = campoParaColuna(f.campo);
      const v = f.valor.toLowerCase();
      r = r.filter((row: any) => {
        const cell = row[col];
        if (cell == null) return f.operador === '<>';
        const s = String(cell).toLowerCase();
        switch (f.operador) {
          case '=': return s === v;
          case '<>': return s !== v;
          case 'Like': return s.includes(v);
          case '>=': return Number(cell) >= Number(f.valor) || s >= v;
          case '<=': return Number(cell) <= Number(f.valor) || s <= v;
          default: return true;
        }
      });
    }
    return r;
  }, [compras, filtrosAvancados]);

  const filtrosRapidos = { fGriffe, fMaterialPai, fProcesso, fRefFornecedor, fPedidoSap, fPINum };

  const aplicaRapidos = (dados: CompraLista[], ignorar?: keyof typeof filtrosRapidos) => {
    let r = dados;
    if (fGriffe && ignorar !== 'fGriffe') r = r.filter((x) => x.dc_griffe === fGriffe);
    if (fMaterialPai && ignorar !== 'fMaterialPai') {
      const v = fMaterialPai.toLowerCase();
      r = r.filter((x) => (x.cd_material_pai ?? '').toLowerCase().includes(v));
    }
    if (fProcesso && ignorar !== 'fProcesso') {
      const v = fProcesso.toLowerCase();
      r = r.filter((x) => (x.cd_embarque ?? '').toLowerCase().includes(v));
    }
    if (fRefFornecedor && ignorar !== 'fRefFornecedor') {
      const v = fRefFornecedor.toLowerCase();
      r = r.filter((x) => (x.cd_material_fornecedor ?? '').toLowerCase().includes(v));
    }
    if (fPedidoSap && ignorar !== 'fPedidoSap') {
      const v = fPedidoSap.toLowerCase();
      r = r.filter((x) => (x.cd_pedido_sap ?? '').toLowerCase().includes(v));
    }
    if (fPINum && ignorar !== 'fPINum') {
      const v = fPINum.toLowerCase();
      r = r.filter((x) => (x.cd_pedido_fornecedor ?? '').toLowerCase().includes(v));
    }
    return r;
  };

  const filtrados = useMemo(
    () => aplicaRapidos(baseFiltrada),
    [baseFiltrada, fGriffe, fMaterialPai, fProcesso, fRefFornecedor, fPedidoSap, fPINum],
  );

  // Opções em cascata: cada combo lista os valores existentes considerando os OUTROS filtros
  const opcoesRapidas = (campo: keyof CompraLista, ignorar: keyof typeof filtrosRapidos): string[] =>
    [...new Set(aplicaRapidos(baseFiltrada, ignorar).map((x) => x[campo]).filter(Boolean))].sort() as string[];

  // Grupos distintos das linhas selecionadas (edição em massa exige grupo único)
  const gruposSelecionados = useMemo(
    () =>
      [...new Set(
        (compras ?? [])
          .filter((c) => selecionadas.has(c.cd_compra))
          .map((c) => c.dc_grupo ?? ''),
      )],
    [compras, selecionadas],
  );

  const opcoesGriffe = useMemo(() => opcoesRapidas('dc_griffe', 'fGriffe'), [baseFiltrada, fMaterialPai, fProcesso, fPedidoSap, fPINum]);

  // Miniaturas: mapa ref fornecedor (ou material pai) -> foto do depósito, carregado uma vez. A da extranet vem antes dela
  const { data: mapaFotos } = useQuery({
    queryKey: ['fotos_produto_mapa'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { count } = await supabase.from('fotos_produto').select('cd_ref_fornecedor', { count: 'exact', head: true });
      const linhas = await fetchPaginasParalelo<{ cd_ref_fornecedor: string; url: string; atualizado_por: string | null }>(
        (i, f) => supabase.from('fotos_produto').select('cd_ref_fornecedor, url, atualizado_por').order('cd_ref_fornecedor').range(i, f),
        count ?? 0,
      );
      return new Map<string, FotoGuardada>(linhas.map((l) => [l.cd_ref_fornecedor, { url: l.url, enviada: !!l.atualizado_por }]));
    },
  });

  const colunas: Coluna<CompraLista>[] = useMemo(() => {
    // determine base keys from config (default visible) and load saved visible columns
    const baseKeys = (configCols ?? []).map((c) => campoParaColuna(c.campo));
    if (visibleCols === null && configCols) {
      const key = `lista_compras_cols_${usuario?.id ?? 'anon'}`;
      const saved = typeof window !== 'undefined' ? localStorage.getItem(key) : null;
      if (saved) {
        try { setVisibleCols(JSON.parse(saved)); } catch { setVisibleCols(baseKeys); }
      } else {
        setVisibleCols(baseKeys);
      }
    }

    // Use complete set of columns from backend when available so newly-selected columns
    // (that were not marked exibir) can still be rendered with proper label and renderer.
    const allCols = (configColsAll ?? configCols ?? []);

    const colFoto: Coluna<CompraLista> = {
      key: '__foto',
      titulo: 'Foto',
      ordenavel: false,
      render: (row) => <Miniatura materialPai={row.cd_material_pai} guardada={mapaFotos?.get(row.cd_material_fornecedor ?? '') ?? mapaFotos?.get(row.cd_material_pai ?? '')} />,
    };
    const colUltAlteracao: Coluna<CompraLista> = {
      key: 'ult_alteracao_em',
      titulo: 'Últ. Alteração',
      render: (row) =>
        row.ult_alteracao_em ? (
          <span>
            {formatDateTime(row.ult_alteracao_em)}
            <span className="text-muted-foreground"> · {row.ult_alteracao_usuario || '—'}</span>
          </span>
        ) : (
          ''
        ),
    };
    const colUltMudanca: Coluna<CompraLista> = {
      key: 'ult_alteracao_campo',
      titulo: 'Última Mudança',
      render: (row) =>
        row.ult_alteracao_campo ? (
          <span title={`${row.ult_alteracao_de ?? ''} → ${row.ult_alteracao_para ?? ''}`}>
            <b>{row.ult_alteracao_campo}</b>: {(row.ult_alteracao_de ?? '—') || '—'} → {(row.ult_alteracao_para ?? '—') || '—'}
          </span>
        ) : (
          ''
        ),
    };

    const base: Coluna<CompraLista>[] = allCols.map((c) => ({
      key: campoParaColuna(c.campo),
      titulo: c.legenda_exibicao ?? c.campo,
      render: renderizador(c),
    }));

    const meio = base.length > 0
      ? base
      : [
          { key: 'cd_compra', titulo: 'CD' },
          { key: 'dc_status', titulo: 'Status' },
          { key: 'dc_canal', titulo: 'Canal' },
          { key: 'dc_grupo', titulo: 'Grupo' },
        ];

    // Apply visibleCols filter if initialized
    let visibleSet: Set<string> | null = null;
    if (visibleCols) visibleSet = new Set(visibleCols);
    const filteredBase = visibleSet ? meio.filter((c) => visibleSet!.has(c.key)) : meio;

    return [colFoto, ...filteredBase, colUltAlteracao, colUltMudanca];
  }, [configCols, configColsAll, mapaFotos, visibleCols]);

  // o que sobra na tabela depois da pesquisa e dos funis das colunas: totais, exclusão, Excel e PDF valem para essas linhas
  const [naTela, setNaTela] = useState<CompraLista[]>([]);
  const resumo = useMemo(() => {
    const soma = (linhas: CompraLista[], valor: (r: CompraLista) => number) => linhas.reduce((s, r) => s + (r.nr_quantidade ?? 0) * valor(r), 0);
    const qtde = soma(naTela, () => 1);
    // sem parâmetro de custo do mês a compra não tem margem: fica fora da média, e sem nenhuma aparece —
    const comMargem = naTela.filter((r) => r.margem_calc != null);
    const qtdeMargem = soma(comMargem, () => 1);
    return {
      qtde,
      fobMedio: qtde ? soma(naTela, (r) => r.fob_calc ?? r.nr_fob_negociado ?? 0) / qtde : 0,
      pvMedio: qtde ? soma(naTela, (r) => r.nr_preco_varejo ?? 0) / qtde : 0,
      margem: qtdeMargem ? soma(comMargem, (r) => r.margem_calc ?? 0) / qtdeMargem : null,
    };
  }, [naTela]);

  // linha marcada que a pesquisa ou o filtro escondeu não entra na exclusão
  const marcadas = useMemo(() => naTela.filter((c) => selecionadas.has(c.cd_compra)), [naTela, selecionadas]);
  const { excluir, excluindo } = useExcluirCompras(marcadas, editavel, () => setSelecionadas(new Set()));

  const colunasExport: ColunaExport[] = colunas.map((c) => ({ key: c.key, titulo: c.titulo }));
  const dadosExport = () => naTela.map((r: any) => {
    const o: Record<string, any> = {};
    for (const c of colunas) o[c.key] = r[c.key];
    return o;
  });

  const abrirEdicao = async (row: CompraLista) => {
    // quem só vê abre com os campos travados, sem marcar a compra como em uso
    if (!editavel) {
      setCdEdicao(row.cd_compra);
      return;
    }
    const { data, error } = await supabase.rpc('fn_bloquear_compra', {
      p_cd_compra: row.cd_compra,
      p_bloquear: true,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    if (data === false) {
      const { data: c } = await supabase
        .from('controle_compras')
        .select('usuario_bloqueio, usuarios:usuario_bloqueio(nome)')
        .eq('cd_compra', row.cd_compra)
        .single();
      toast.warning(`Linha bloqueada para edição | Usuário: ${(c as any)?.usuarios?.nome ?? 'desconhecido'}`);
      return;
    }
    registraLog('EdicaoCompra - Consulta', row.cd_compra);
    setCdEdicao(row.cd_compra);
  };

  // o que já vem filtrado (comprador da pessoa e mês inicial) só conta quando muda
  const mesInicialPadrao = String(anoMes(-10));
  const filtrosAtivos =
    [fPI, fGriffe, fMaterialPai, fProcesso, fRefFornecedor, fPedidoSap, fPINum].filter(Boolean).length +
    Number(fPO !== filtroInicial) + Number(anoMesInicio !== mesInicialPadrao) + filtrosAvancados.length;
  const limparFiltros = () => {
    setFPO(filtroInicial);
    setAnoMesInicio(mesInicialPadrao);
    setFiltrosAvancados([]);
    for (const limpar of [setFPI, setFGriffe, setFMaterialPai, setFProcesso, setFRefFornecedor, setFPedidoSap, setFPINum]) limpar('');
  };

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Lista de Compras">
        {editavel && (
          <>
            <Acao variant="default" icone={Plus} rotulo="Novo Registro" onClick={() => setCdEdicao(0)} />
            <Acao icone={Columns3} rotulo="Colunas" onClick={() => setColsModalOpen(true)} />
            <Acao icone={Layers} rotulo="Cadastro em Massa" onClick={() => setCadastroMassa(true)} />
            <Acao
              icone={Trash2}
              rotulo={marcadas.length > 1 ? `Excluir (${marcadas.length})` : 'Excluir'}
              title={marcadas.length ? 'Excluir a linha marcada (Delete)' : 'Clique em uma linha para marcar e aperte Delete'}
              className={cn(marcadas.length > 0 && 'text-neg')}
              disabled={!marcadas.length}
              loading={excluindo}
              onClick={() => excluir(marcadas)}
            />
          </>
        )}
        <Acao icone={Filter} rotulo="Mais filtros" onClick={() => setDialogFiltros(true)}>
          {filtrosAvancados.length > 0 && <Badge>{filtrosAvancados.length}</Badge>}
        </Acao>
        <Acao icone={RefreshCw} rotulo="Atualizar" soIcone onClick={() => refetch()} />
        <Acao icone={FileSpreadsheet} rotulo="Excel" onClick={() => { exportarExcel(colunasExport, dadosExport(), 'SysPlan_ListaCompras'); registraLog('ListaCompras - Exportacao Excel'); }} />
        <Acao icone={FileText} rotulo="PDF" onClick={() => { exportarPdf(colunasExport, dadosExport(), 'SysPlan_ListaCompras', 'SysPlan - Lista de Compras'); registraLog('ListaCompras - Exportacao PDF'); }} />
      </Cabecalho>

      <DataTable
        filtros={
          <>
            <FiltroLista rotulo="Comprador" largura={112} value={fPO} onChange={setFPO} opcoes={listaCompradores} />
            <FiltroLista rotulo="Grupo" largura={84} value={fPI} onChange={setFPI} opcoes={listaCompradorGrupos} />
            <FiltroTexto rotulo="AnoMês início" numero largura={106} value={anoMesInicio} onChange={setAnoMesInicio} />
            <FiltroTexto rotulo="Pedido SAP" largura={96} value={fPedidoSap} onChange={setFPedidoSap} />
            <FiltroTexto rotulo="PI" largura={64} value={fPINum} onChange={setFPINum} />
            <FiltroLista rotulo="Griffe" todos="Todas" largura={82} value={fGriffe} onChange={setFGriffe} opcoes={opcoesGriffe} />
            <FiltroTexto rotulo="Material Pai" largura={98} value={fMaterialPai} onChange={setFMaterialPai} />
            <FiltroTexto rotulo="Processo FUP" largura={108} value={fProcesso} onChange={setFProcesso} />
            <FiltroTexto rotulo="Ref Fornecedor" largura={114} value={fRefFornecedor} onChange={setFRefFornecedor} />
          </>
        }
        filtrosAtivos={filtrosAtivos}
        aoLimparFiltros={limparFiltros}
        faixa={selecionadas.size >= 2 && editavel && (
        <EdicaoMassaCampo
          selecionadas={selecionadas}
          grupos={gruposSelecionados}
          temRecebimentoPassado={(compras ?? []).some(
            (c) => selecionadas.has(c.cd_compra) && !!c.dt_recebimento && c.dt_recebimento < hojeISO().slice(0, 7) + '-01',
          )}
          onLimparSelecao={() => setSelecionadas(new Set())}
          onAplicado={() => {
            setSelecionadas(new Set());
            qc.invalidateQueries({ queryKey: ['compras_lista'] });
          }}
        />
        )}
        colunas={[
          ...colunas,
          ...(editavel
            ? [{
                key: '__acoes',
                titulo: '',
                ordenavel: false,
                render: (row: CompraLista) => (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 hover:text-neg"
                    title="Excluir"
                    aria-label={`Excluir a compra ${row.cd_compra}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      excluir([row]);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                ),
              } as Coluna<CompraLista>]
            : []),
        ]}
        dados={filtrados}
        aoFiltrar={setNaTela}
        carregando={isLoading}
        rowKey={(r) => r.cd_compra}
        selecionadas={selecionadas}
        onRowClick={(row, e, visiveis) => {
          setSelecionadas((s) => {
            // Shift+clique: seleciona o intervalo entre o último clique e a linha atual
            if (e.shiftKey && ultimoClicado.current != null) {
              const n = new Set(s);
              const i1 = visiveis.findIndex((v) => v.cd_compra === ultimoClicado.current);
              const i2 = visiveis.findIndex((v) => v.cd_compra === row.cd_compra);
              if (i1 >= 0 && i2 >= 0) {
                for (let i = Math.min(i1, i2); i <= Math.max(i1, i2); i++) {
                  n.add(visiveis[i].cd_compra);
                }
                return n;
              }
            }
            // Ctrl+clique (Cmd no Mac): adiciona/remove da seleção múltipla
            if (e.ctrlKey || e.metaKey) {
              const n = new Set(s);
              if (n.has(row.cd_compra)) n.delete(row.cd_compra);
              else n.add(row.cd_compra);
              ultimoClicado.current = row.cd_compra;
              return n;
            }
            // Clique simples: marca só esta linha (sem Ctrl não acumula seleção
            // e portanto não abre a edição em massa); clicar de novo desmarca
            ultimoClicado.current = row.cd_compra;
            return s.size === 1 && s.has(row.cd_compra) ? new Set<number>() : new Set([row.cd_compra]);
          });
        }}
        onRowDoubleClick={abrirEdicao}
        autofiltro
        rodape={
          <span className="mt-0.5 block sm:ml-3 sm:mt-0 sm:inline">
            Qtde: <b>{formatNumber(resumo.qtde, 0)}</b> · FOB médio: <b>{formatNumber(resumo.fobMedio)}</b> · PV médio:{' '}
            <b>{formatNumber(resumo.pvMedio)}</b> · Margem: <b>{resumo.margem == null ? '—' : formatPercent(resumo.margem)}</b>
          </span>
        }
      />


      <Dialog open={dialogFiltros} onOpenChange={setDialogFiltros}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Mais filtros</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {filtrosAvancados.map((f, i) => (
              <div key={i} className="flex gap-2">
                <Select
                  className="flex-1"
                  value={f.campo}
                  onChange={(e) => {
                    const n = [...filtrosAvancados];
                    n[i] = { ...f, campo: e.target.value };
                    setFiltrosAvancados(n);
                  }}
                >
                  {(configCols ?? []).map((c) => (
                    <option key={c.campo} value={c.campo}>{c.legenda_exibicao ?? c.campo}</option>
                  ))}
                </Select>
                <Select
                  className="w-28"
                  value={f.operador}
                  onChange={(e) => {
                    const n = [...filtrosAvancados];
                    n[i] = { ...f, operador: e.target.value };
                    setFiltrosAvancados(n);
                  }}
                  options={['Like', '=', '<>', '>=', '<=']}
                />
                <Input
                  className="flex-1"
                  value={f.valor}
                  onChange={(e) => {
                    const n = [...filtrosAvancados];
                    n[i] = { ...f, valor: e.target.value };
                    setFiltrosAvancados(n);
                  }}
                />
                <Button variant="ghost" size="icon" onClick={() => setFiltrosAvancados(filtrosAvancados.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setFiltrosAvancados([
                  ...filtrosAvancados,
                  { campo: configCols?.[0]?.campo ?? 'DC_Status', operador: 'Like', valor: '' },
                ])
              }
            >
              <Plus /> Adicionar filtro
            </Button>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFiltrosAvancados([])}>Limpar</Button>
            <Button onClick={() => setDialogFiltros(false)}>Aplicar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Colunas modal */}
      <Dialog open={colsModalOpen} onOpenChange={setColsModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Colunas visíveis</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <div className="text-sm text-muted-foreground">A escolha fica guardada neste navegador.</div>
            <div className="space-y-1 pt-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={visibleCols ? visibleCols.includes('__foto') : true}
                  onChange={(e) => {
                    const key = '__foto';
                    const cur = visibleCols ?? [];
                    const next = e.target.checked ? [...cur, key] : cur.filter((k) => k !== key);
                    setVisibleCols(next);
                  }}
                />
                <span>Foto</span>
              </label>
              {(configColsAll ?? []).map((c) => {
                const key = campoParaColuna(c.campo);
                return (
                  <label key={key} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={visibleCols ? visibleCols.includes(key) : true}
                      onChange={(e) => {
                        const cur = visibleCols ?? (configCols ?? []).map((x) => campoParaColuna(x.campo));
                        const next = e.target.checked ? [...new Set([...cur, key])] : cur.filter((k) => k !== key);
                        setVisibleCols(next);
                      }}
                    />
                    <span>{c.legenda_exibicao ?? c.campo}</span>
                  </label>
                );
              })}
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={visibleCols ? visibleCols.includes('ult_alteracao_em') : true}
                  onChange={(e) => {
                    const key = 'ult_alteracao_em';
                    const cur = visibleCols ?? [];
                    const next = e.target.checked ? [...cur, key] : cur.filter((k) => k !== key);
                    setVisibleCols(next);
                  }}
                />
                <span>Últ. Alteração</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={visibleCols ? visibleCols.includes('ult_alteracao_campo') : true}
                  onChange={(e) => {
                    const key = 'ult_alteracao_campo';
                    const cur = visibleCols ?? [];
                    const next = e.target.checked ? [...cur, key] : cur.filter((k) => k !== key);
                    setVisibleCols(next);
                  }}
                />
                <span>Última Mudança</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={visibleCols ? visibleCols.includes('__acoes') : true}
                  onChange={(e) => {
                    const key = '__acoes';
                    const cur = visibleCols ?? [];
                    const next = e.target.checked ? [...cur, key] : cur.filter((k) => k !== key);
                    setVisibleCols(next);
                  }}
                />
                <span>Ações (Excluir)</span>
              </label>
            </div>
          </div>
          <DialogFooter className="sm:justify-between">
            <Button
              variant="secondary"
              onClick={() => {
                // volta para o padrão do SysPlan (colunas marcadas como exibir)
                const padrao = (configCols ?? []).map((c) => campoParaColuna(c.campo));
                setVisibleCols(padrao);
                const key = `lista_compras_cols_${usuario?.id ?? 'anon'}`;
                localStorage.removeItem(key);
              }}
            >
              <RefreshCw /> Restaurar padrão
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { setVisibleCols(null); setColsModalOpen(false); }}>Cancelar</Button>
              <Button onClick={() => {
                const key = `lista_compras_cols_${usuario?.id ?? 'anon'}`;
                if (visibleCols) localStorage.setItem(key, JSON.stringify(visibleCols));
                setColsModalOpen(false);
              }}>Salvar</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {cdEdicao !== null && (
        <EdicaoCompra
          cdCompra={cdEdicao}
          somenteLeitura={!editavel}
          onFechar={(salvou) => {
            setCdEdicao(null);
            if (salvou) qc.invalidateQueries({ queryKey: ['compras_lista'] });
          }}
        />
      )}

      {cadastroMassa && (
        <CadastroMassa
          onFechar={(criou) => {
            setCadastroMassa(false);
            if (criou) qc.invalidateQueries({ queryKey: ['compras_lista'] });
          }}
        />
      )}

    </div>
  );
}
