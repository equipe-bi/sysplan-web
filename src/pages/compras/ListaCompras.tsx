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
import { dataExcel, exportarExcel, exportarPdf } from '@/lib/exportar';
import { anoMes, cn, formatDate, formatDateTime, hojeISO } from '@/lib/utils';
import type { CompraLista, ConfigColuna } from '@/types';
import { campoParaColuna, juntarColunas, renderizador } from './colunas';
import { CadastroMassa } from './CadastroMassa';
import { EdicaoCompra } from './EdicaoCompra';
import { EdicaoMassaCampo } from './EdicaoMassaCampo';
import { Miniatura, useMapaFotos } from './FotoProduto';
import { StatusCompra } from './ResumoCompra';
import { ResumoLista } from './ResumoLista';
import { useExcluirCompras } from './useExcluirCompras';

interface FiltroAvancado {
  campo: string;
  operador: string;
  valor: string;
}

/** Colunas que não vêm da configuração. Aparecem sempre; quem esconde guarda a marca `sem:` junto da escolha */
const EXTRAS: [chave: string, nome: string][] = [
  ['__foto', 'Foto'],
  ['ult_alteracao_em', 'Últ. Alteração'],
  ['ult_alteracao_campo', 'Última Mudança'],
  ['__acoes', 'Ações (Excluir)'],
];
const NO_CELULAR = ['dc_griffe', 'dc_grupo_planejamento', 'dc_fornecedor', 'cd_pedido_fornecedor', 'nr_quantidade', 'dt_recebimento'];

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
  const [fStatus, setFStatus] = useState('');
  const [fGriffe, setFGriffe] = useState('');
  const [fMaterialPai, setFMaterialPai] = useState('');
  const [fProcesso, setFProcesso] = useState('');
  const [fRefFornecedor, setFRefFornecedor] = useState('');
  const [fPedidoSap, setFPedidoSap] = useState('');
  const [fPINum, setFPINum] = useState('');

  // Colunas escolhidas, guardadas no navegador por usuário. null = as marcadas para exibir em Parâmetros
  const [colsModalOpen, setColsModalOpen] = useState(false);
  const chaveColunas = `lista_compras_cols_${usuario?.id ?? 'anon'}`;
  const lerColunas = (): string[] | null => {
    try {
      const guardada = JSON.parse(localStorage.getItem(chaveColunas) ?? 'null');
      return Array.isArray(guardada) ? guardada : null;
    } catch {
      return null;
    }
  };
  const [colunasEscolhidas, setColunasEscolhidas] = useState(lerColunas);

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

  // todas as colunas configuradas, também as que não estão marcadas para exibir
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

  const filtrosRapidos = { fStatus, fGriffe, fMaterialPai, fProcesso, fRefFornecedor, fPedidoSap, fPINum };

  const aplicaRapidos = (dados: CompraLista[], ignorar?: keyof typeof filtrosRapidos) => {
    let r = dados;
    if (fStatus && ignorar !== 'fStatus') r = r.filter((x) => x.dc_status === fStatus);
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
    [baseFiltrada, fStatus, fGriffe, fMaterialPai, fProcesso, fRefFornecedor, fPedidoSap, fPINum],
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

  const opcoesGriffe = useMemo(() => opcoesRapidas('dc_griffe', 'fGriffe'), [baseFiltrada, fStatus, fMaterialPai, fProcesso, fRefFornecedor, fPedidoSap, fPINum]);
  const opcoesStatus = useMemo(() => opcoesRapidas('dc_status', 'fStatus'), [baseFiltrada, fGriffe, fMaterialPai, fProcesso, fRefFornecedor, fPedidoSap, fPINum]);

  const mapaFotos = useMapaFotos();

  const camposPadrao = useMemo(() => (configCols ?? []).map((c) => campoParaColuna(c.campo)), [configCols]);
  const colunasVisiveis = colunasEscolhidas ?? camposPadrao;
  const mostra = (chave: string) => (EXTRAS.some(([k]) => k === chave) ? !colunasVisiveis.includes(`sem:${chave}`) : colunasVisiveis.includes(chave));
  const marcarColuna = (chave: string, sim: boolean) => {
    const extra = EXTRAS.some(([k]) => k === chave);
    const guardar = extra ? `sem:${chave}` : chave;
    const sem = colunasVisiveis.filter((k) => k !== guardar);
    setColunasEscolhidas(sim !== extra ? [...sem, guardar] : sem);
  };

  // uma coluna por campo, na ordem da configuração: é o que vai para o Excel e o PDF
  const colunas: Coluna<CompraLista>[] = useMemo(() => {
    const config = configColsAll ?? configCols ?? [];
    const legendas = new Map(config.map((c) => [campoParaColuna(c.campo), (c.legenda_exibicao ?? c.campo).replace(/_/g, ' ')]));
    const nomeCampo = (campo: string | null) => (campo ? legendas.get(campoParaColuna(campo)) ?? campo : '');
    const hoje = hojeISO();
    const proprias: Record<string, Partial<Coluna<CompraLista>>> = {
      dc_status: { render: (r) => <StatusCompra status={r.dc_status} /> },
      dt_recebimento: {
        render: (r) =>
          r.dc_status === 'CARTEIRA' && r.dt_recebimento && r.dt_recebimento < hoje ? (
            <span className="font-medium text-warn" title="Recebimento vencido: ainda na carteira">{formatDate(r.dt_recebimento)}</span>
          ) : (
            formatDate(r.dt_recebimento)
          ),
      },
      nr_lead_time: { render: (r) => (r.nr_lead_time == null ? '' : `${r.nr_lead_time} ${r.nr_lead_time === 1 ? 'dia' : 'dias'}`) },
    };
    const foto: Coluna<CompraLista> = {
      key: '__foto',
      titulo: 'Foto',
      ordenavel: false,
      render: (row) => <Miniatura materialPai={row.cd_material_pai} guardada={mapaFotos?.get(row.cd_material_fornecedor ?? '') ?? mapaFotos?.get(row.cd_material_pai ?? '')} />,
    };
    const alteracoes: Coluna<CompraLista>[] = [
      {
        key: 'ult_alteracao_em',
        titulo: 'Últ. Alteração',
        render: (row) => (row.ult_alteracao_em ? `${formatDateTime(row.ult_alteracao_em).slice(0, 17)} · ${row.ult_alteracao_usuario || '—'}` : ''),
      },
      {
        key: 'ult_alteracao_campo',
        titulo: 'Última Mudança',
        valor: (row) => nomeCampo(row.ult_alteracao_campo),
        render: (row) =>
          row.ult_alteracao_campo ? (
            <span title={`${row.ult_alteracao_de || '—'} → ${row.ult_alteracao_para || '—'}`}>
              {nomeCampo(row.ult_alteracao_campo)}: {row.ult_alteracao_de || '—'} → {row.ult_alteracao_para || '—'}
            </span>
          ) : (
            ''
          ),
      },
    ];
    const campos = config.map((c): Coluna<CompraLista> => {
      const key = campoParaColuna(c.campo);
      return { key, titulo: c.legenda_exibicao ?? c.campo, render: renderizador(c), ...proprias[key] };
    });
    return [foto, ...campos, ...alteracoes].filter((c) => mostra(c.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configCols, configColsAll, mapaFotos, colunasEscolhidas]);

  // na tela, os campos do mesmo assunto dividem a coluna, e a foto e a ordem ficam paradas ao correr para o lado
  const colunasTela = useMemo(() => {
    // 1 px a menos que a largura da foto, para não sobrar fresta entre as duas
    const depoisDaFoto = colunas[0]?.key === '__foto' ? 71 : 0;
    return juntarColunas(colunas).map((c): Coluna<CompraLista> => {
      if (c.key === '__foto') return { ...c, fixa: 0, className: 'w-[72px] min-w-[72px] max-w-[72px] pr-0' };
      if (c.key === 'cd_compra') return { ...c, fixa: depoisDaFoto, className: cn(c.className, 'pr-3 shadow-[inset_-1px_-1px_0_rgb(var(--border))]') };
      return c;
    });
  }, [colunas]);

  // o que sobra na tabela depois da pesquisa e dos funis das colunas: totais, exclusão, Excel e PDF valem para essas linhas
  const [naTela, setNaTela] = useState<CompraLista[]>([]);

  // linha marcada que a pesquisa ou o filtro escondeu não entra na exclusão
  const marcadas = useMemo(() => naTela.filter((c) => selecionadas.has(c.cd_compra)), [naTela, selecionadas]);
  const { excluir, excluindo } = useExcluirCompras(marcadas, editavel, () => setSelecionadas(new Set()));

  // Excel: um campo por coluna, com número e data de verdade
  const baixarExcel = () => {
    const cols = colunas.filter((c) => c.key !== '__foto');
    const celula = (c: Coluna<CompraLista>, r: any) => (c.valor ? c.valor(r) : /^dt_|_em$/.test(c.key) ? dataExcel(r[c.key]) : r[c.key]);
    exportarExcel(cols, naTela.map((r) => Object.fromEntries(cols.map((c) => [c.key, celula(c, r)]))), 'SysPlan_ListaCompras');
    registraLog('ListaCompras - Exportacao Excel');
  };

  // PDF: as mesmas colunas de duas linhas da tela; um campo por coluna não cabe na folha
  const baixarPdf = () => {
    const cols = colunasTela.filter((c) => c.key !== '__foto');
    const texto = (c: Coluna<CompraLista>, r: any): string => {
      const v = c.valor ? c.valor(r) : c.render?.(r) ?? r[c.key];
      return typeof v === 'object' ? (c.key.startsWith('dt_') ? formatDate(r[c.key]) : String(r[c.key] ?? '')) : String(v ?? '');
    };
    const juntas = (c: Coluna<CompraLista>, t: (x: Coluna<CompraLista>) => string) =>
      [t(c), (c.abaixo ?? []).map(t).filter((x) => x && x !== t(c)).join(' · ')].filter(Boolean).join('\n');
    exportarPdf(
      cols.map((c) => ({ key: c.key, titulo: juntas(c, (x) => x.titulo.replace(/_/g, ' ')) })),
      naTela.map((r) => Object.fromEntries(cols.map((c) => [c.key, juntas(c, (x) => texto(x, r))]))),
      'SysPlan_ListaCompras',
      'Lista de Compras',
    );
    registraLog('ListaCompras - Exportacao PDF');
  };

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
    [fPI, fStatus, fGriffe, fMaterialPai, fProcesso, fRefFornecedor, fPedidoSap, fPINum].filter(Boolean).length +
    Number(fPO !== filtroInicial) + Number(anoMesInicio !== mesInicialPadrao) + filtrosAvancados.length;
  const limparFiltros = () => {
    setFPO(filtroInicial);
    setAnoMesInicio(mesInicialPadrao);
    setFiltrosAvancados([]);
    for (const limpar of [setFPI, setFStatus, setFGriffe, setFMaterialPai, setFProcesso, setFRefFornecedor, setFPedidoSap, setFPINum]) limpar('');
  };

  return (
    <div className="tela-larga space-y-4">
      <Cabecalho titulo="Lista de Compras">
        {editavel && (
          <>
            <Acao variant="default" icone={Plus} rotulo="Novo Registro" onClick={() => setCdEdicao(0)} />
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
        <Acao icone={Columns3} rotulo="Colunas" onClick={() => setColsModalOpen(true)} />
        <Acao icone={Filter} rotulo="Mais filtros" onClick={() => setDialogFiltros(true)}>
          {filtrosAvancados.length > 0 && <Badge>{filtrosAvancados.length}</Badge>}
        </Acao>
        <Acao icone={RefreshCw} rotulo="Atualizar" soIcone onClick={() => refetch()} />
        <Acao icone={FileSpreadsheet} rotulo="Excel" onClick={baixarExcel} />
        <Acao icone={FileText} rotulo="PDF" onClick={baixarPdf} />
      </Cabecalho>

      <DataTable
        filtros={
          <>
            <FiltroLista rotulo="Status" largura={82} value={fStatus} onChange={setFStatus} opcoes={opcoesStatus} />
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
        faixa={
          <>
            <ResumoLista linhas={naTela} status={fStatus} aoEscolher={setFStatus} carregando={isLoading} />
            {selecionadas.size >= 2 && editavel && (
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
          </>
        }
        principais={NO_CELULAR}
        colunas={[
          ...colunasTela,
          ...(editavel && mostra('__acoes')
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

      <Dialog
        open={colsModalOpen}
        onOpenChange={(aberta) => {
          setColsModalOpen(aberta);
          if (!aberta) setColunasEscolhidas(lerColunas());
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Colunas visíveis</DialogTitle>
          </DialogHeader>
          <p className="text-[13.5px] text-muted-foreground">A escolha fica guardada neste navegador.</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {[...(configColsAll ?? []).map((c): [string, string] => [campoParaColuna(c.campo), c.legenda_exibicao ?? c.campo]), ...EXTRAS].map(([chave, nome]) => (
              <label key={chave} className="flex min-w-0 items-center gap-2 text-[13.5px]">
                <input type="checkbox" className="h-4 w-4 shrink-0" checked={mostra(chave)} onChange={(e) => marcarColuna(chave, e.target.checked)} />
                <span className="truncate" title={nome.replace(/_/g, ' ')}>{nome.replace(/_/g, ' ')}</span>
              </label>
            ))}
          </div>
          <DialogFooter className="sm:justify-between">
            <Button
              variant="secondary"
              onClick={() => {
                localStorage.removeItem(chaveColunas);
                setColunasEscolhidas(null);
              }}
            >
              <RefreshCw /> Restaurar padrão
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { setColunasEscolhidas(lerColunas()); setColsModalOpen(false); }}>Cancelar</Button>
              <Button
                onClick={() => {
                  if (colunasEscolhidas) localStorage.setItem(chaveColunas, JSON.stringify(colunasEscolhidas));
                  setColsModalOpen(false);
                }}
              >
                Salvar
              </Button>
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
