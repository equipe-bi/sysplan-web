import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Filter, Search } from 'lucide-react';
import { useCelular } from '@/lib/celular';
import { cn, formatDate, formatMes } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { PainelFiltros } from '@/components/ui/painel-filtros';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';

export interface Coluna<T> {
  key: string;
  titulo: string;
  render?: (row: T) => ReactNode;
  className?: string;
  ordenavel?: boolean;
  /** valor usado para ordenação/filtro quando `render` devolve JSX (default: row[key]) */
  valor?: (row: T) => string | number | null | undefined;
  /** Campos na segunda linha da mesma coluna, cada um com a sua ordem e o seu funil. Some o que repete a linha de cima. */
  abaixo?: Coluna<T>[];
  /** Fica parada quando a tabela corre para o lado, a esta distância da esquerda (px) */
  fixa?: number;
}

interface DataTableProps<T> {
  colunas: Coluna<T>[];
  dados: T[];
  carregando?: boolean;
  busca?: boolean;
  paginacao?: number;
  /** Recebe também o evento e as linhas visíveis da página (para seleção por intervalo com Shift) */
  onRowClick?: (row: T, event: React.MouseEvent, visiveis: T[]) => void;
  onRowDoubleClick?: (row: T) => void;
  selecionadas?: Set<number>;
  rowKey: (row: T) => number | string;
  rodape?: ReactNode;
  /** Altura máxima da tabela. Sem ela, vai até o fim da janela, para a página não rolar junto. */
  altura?: string;
  /** Ativa filtro estilo Excel (funil) em cada coluna */
  autofiltro?: boolean;
  /** Campos de `ui/filtro` na mesma linha da pesquisa; `filtrosAtivos` e `aoLimparFiltros` mostram o Limpar */
  filtros?: ReactNode;
  filtrosAtivos?: number;
  aoLimparFiltros?: () => void;
  /** Entre os filtros e a tabela (ex.: edição em massa das linhas marcadas) */
  faixa?: ReactNode;
  /** Avisa as linhas que sobram depois da pesquisa, dos funis e da ordem, para totais e exportação baterem com a tela */
  aoFiltrar?: (linhas: T[]) => void;
  /** Caixa de marcar em cada linha e no cabeçalho, que marca só o que a pesquisa e os filtros deixaram na lista. Sem
   *  `onRowClick`, clicar na linha também marca. */
  marcacao?: Marcacao<T>;
  /** Campos que o cartão do celular mostra antes de "Ver tudo", nesta ordem */
  principais?: string[];
}

export interface Marcacao<T> {
  marcadas: Set<number | string>;
  aoMudar: (marcadas: Set<number | string>) => void;
  podeMarcar: (row: T) => boolean;
}

const texto = (v: unknown): string => (v == null ? '' : String(v));
/** Colunas de foto e de botões: não ordenam, não filtram e têm lugar próprio no cartão do celular */
const especial = (c: { key: string }) => c.key.startsWith('__');

/** Distância do alto da página até a tabela; muda quando os filtros abrem ou uma faixa aparece acima */
function useTopo(ref: React.RefObject<HTMLElement>) {
  const [topo, setTopo] = useState(290);
  useLayoutEffect(() => {
    const medir = () => {
      if (ref.current) setTopo(Math.round(ref.current.getBoundingClientRect().top + window.scrollY));
    };
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(document.body);
    return () => observador.disconnect();
  }, [ref]);
  return topo;
}

export function DataTable<T extends Record<string, any>>({
  colunas,
  dados,
  carregando,
  busca = true,
  paginacao = 50,
  onRowClick,
  onRowDoubleClick,
  selecionadas,
  rowKey,
  rodape,
  altura,
  autofiltro = false,
  filtros,
  filtrosAtivos,
  aoLimparFiltros,
  faixa,
  marcacao,
  aoFiltrar,
  principais,
}: DataTableProps<T>) {
  const [filtro, setFiltro] = useState('');
  const [pagina, setPagina] = useState(0);
  const [ordem, setOrdem] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  // por coluna: conjunto de valores selecionados (autofiltro). Ausência = sem filtro.
  const [colFiltros, setColFiltros] = useState<Record<string, Set<string>>>({});
  const [popover, setPopover] = useState<{ key: string; x: number; y: number } | null>(null);
  const celular = useCelular();
  const caixa = useRef<HTMLDivElement>(null);
  const topo = useTopo(caixa);

  const valorDe = (row: T, c: Coluna<T>): string => texto(c.valor ? c.valor(row) : row[c.key]);
  // pesquisa, funil e ordem valem para cada campo, também os da segunda linha
  const campos = useMemo(() => colunas.flatMap((c) => [c, ...(c.abaixo ?? [])]), [colunas]);
  const dupla = campos.length > colunas.length;

  const filtrados = useMemo(() => {
    let resultado = dados;
    if (filtro.trim()) {
      const f = filtro.toLowerCase();
      resultado = resultado.filter((r) => campos.some((c) => valorDe(r, c).toLowerCase().includes(f)));
    }
    for (const [key, selecionados] of Object.entries(colFiltros)) {
      if (!selecionados || selecionados.size === 0) continue;
      const col = campos.find((c) => c.key === key);
      if (!col) continue;
      resultado = resultado.filter((r) => selecionados.has(valorDe(r, col)));
    }
    if (ordem) {
      const col = campos.find((c) => c.key === ordem.key);
      resultado = [...resultado].sort((a, b) => {
        const va = col?.valor ? col.valor(a) : a[ordem.key];
        const vb = col?.valor ? col.valor(b) : b[ordem.key];
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        const cmp =
          typeof va === 'number' && typeof vb === 'number'
            ? va - vb
            : String(va).localeCompare(String(vb), 'pt-BR');
        return ordem.dir === 'asc' ? cmp : -cmp;
      });
    }
    return resultado;
  }, [dados, filtro, ordem, campos, colFiltros]);

  // só avisa quando as linhas mudam de fato: as colunas são refeitas a cada desenho da página
  const avisadas = useRef<T[] | null>(null);
  useEffect(() => {
    const antes = avisadas.current;
    if (!aoFiltrar || (antes && antes.length === filtrados.length && antes.every((l, i) => l === filtrados[i]))) return;
    avisadas.current = filtrados;
    aoFiltrar(filtrados);
  }, [filtrados, aoFiltrar]);

  // quantidade e valor à direita; código, ano-mês e texto à esquerda
  const numericas = useMemo(() => {
    const amostra = dados.slice(0, 50);
    return new Set(
      colunas
        .filter((c) => !/^(cd_|id$|nr_anomes)/i.test(c.key) && amostra.some((r) => typeof r[c.key] === 'number'))
        .map((c) => c.key),
    );
  }, [dados, colunas]);

  const porPagina = celular ? Math.min(paginacao, 30) : paginacao;
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas - 1);
  const visiveis = filtrados.slice(paginaAtual * porPagina, (paginaAtual + 1) * porPagina);

  const marcaveis = marcacao ? filtrados.filter(marcacao.podeMarcar).map(rowKey) : [];
  const qtdMarcadas = marcaveis.filter((k) => marcacao!.marcadas.has(k)).length;
  const marcar = (chaves: (number | string)[], sim: boolean) => {
    const novas = new Set(marcacao!.marcadas);
    chaves.forEach((k) => (sim ? novas.add(k) : novas.delete(k)));
    marcacao!.aoMudar(novas);
  };
  const caixaTodas = (
    <input
      type="checkbox"
      aria-label="Marcar todas da lista"
      className="h-4 w-4 align-middle"
      ref={(el) => {
        if (el) el.indeterminate = qtdMarcadas > 0 && qtdMarcadas < marcaveis.length;
      }}
      checked={marcaveis.length > 0 && qtdMarcadas === marcaveis.length}
      disabled={marcaveis.length === 0}
      onChange={() => marcar(marcaveis, qtdMarcadas < marcaveis.length)}
    />
  );
  /** Caixa da linha; sem ela quando a linha não pode ser marcada */
  const caixaDe = (row: T) =>
    marcacao?.podeMarcar(row) && (
      <input
        type="checkbox"
        aria-label={`Marcar ${rowKey(row)}`}
        className="h-4 w-4 align-middle"
        checked={marcacao.marcadas.has(rowKey(row))}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => marcar([rowKey(row)], e.target.checked)}
      />
    );
  const alternaMarca = (row: T) => marcacao!.podeMarcar(row) && marcar([rowKey(row)], !marcacao!.marcadas.has(rowKey(row)));

  const alternaOrdem = (key: string) => {
    setOrdem((o) => (o?.key === key ? (o.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'asc' }));
  };

  const pesquisa = (
    <div className="relative">
      <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
      <input
        type="search"
        placeholder="Pesquisar"
        aria-label="Pesquisar"
        value={filtro}
        onChange={(e) => {
          setFiltro(e.target.value);
          setPagina(0);
        }}
        className="!pl-8"
      />
    </div>
  );

  /** Nome da coluna, que ordena, e o funil dela */
  const tituloDe = (c: Coluna<T>) => {
    const filtroAtivo = (colFiltros[c.key]?.size ?? 0) > 0;
    const ativa = ordem?.key === c.key;
    return (
      <span className={cn('items-center', dupla ? 'flex gap-0.5' : 'inline-flex gap-1')}>
        {c.ordenavel !== false ? (
          <button
            type="button"
            className={cn('inline-flex items-center gap-1 uppercase transition-colors hover:text-foreground', dupla ? 'tracking-[0.04em]' : 'tracking-[0.08em]', ativa && 'text-foreground')}
            onClick={() => alternaOrdem(c.key)}
          >
            {c.titulo.replace(/_/g, ' ')}
            {ativa && (ordem.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
          </button>
        ) : (
          c.titulo
        )}
        {autofiltro && !especial(c) && (
          <button
            type="button"
            title="Filtrar"
            aria-label={`Filtrar ${c.titulo}`}
            className={cn('rounded p-0.5 transition-colors hover:bg-accent hover:text-foreground', filtroAtivo ? 'text-foreground' : 'text-border-forte')}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setPopover(popover?.key === c.key ? null : { key: c.key, x: Math.max(8, Math.min(r.left, window.innerWidth - 264)), y: r.bottom + 6 });
            }}
          >
            <Filter className={dupla ? 'h-2.5 w-2.5' : 'h-3 w-3'} fill={filtroAtivo ? 'currentColor' : 'none'} />
          </button>
        )}
      </span>
    );
  };

  /** Campo principal em cima e os de apoio embaixo, apagados */
  const celulaDupla = (row: T, c: Coluna<T>) => {
    const mostrar = (x: Coluna<T>) => (x.render ? x.render(row) : texto(row[x.key]));
    const dica = (partes: ReactNode[]) => (partes.every((p) => typeof p === 'string') ? partes.join(' · ') : undefined);
    const vazia = valorDe(row, c) === '';
    const acima = mostrar(c);
    const abaixo = (c.abaixo ?? []).filter((a) => valorDe(row, a) !== '' && valorDe(row, a) !== valorDe(row, c)).map((a) => ({ key: a.key, conteudo: mostrar(a) }));
    return (
      <>
        <span className="block truncate leading-[18px]" title={vazia ? undefined : dica([acima])}>{vazia ? <span className="font-normal text-subtle">—</span> : acima}</span>
        {abaixo.length > 0 && (
          <span className="block truncate text-[12px] font-normal leading-4 text-muted-foreground" title={dica(abaixo.map((a) => a.conteudo))}>
            {abaixo.map((a, i) => (
              <Fragment key={a.key}>{i > 0 && ' · '}{a.conteudo}</Fragment>
            ))}
          </span>
        )}
      </>
    );
  };

  const colunaFiltro = popover ? campos.find((c) => c.key === popover.key) : undefined;

  return (
    <div className="space-y-3">
      {filtros ? (
        <PainelFiltros busca={busca && pesquisa} ativos={filtrosAtivos} aoLimpar={aoLimparFiltros}>{filtros}</PainelFiltros>
      ) : (
        busca && <div className="faixa-busca sm:w-[260px]">{pesquisa}</div>
      )}
      {faixa}

      <div ref={caixa} className="overflow-hidden rounded-2xl border bg-card shadow-card">
        {celular ? (
          <ul className="divide-y">
            {!carregando && marcaveis.length > 0 && (
              <li>
                <label className="flex items-center gap-3 px-4 py-3 text-[13px] font-medium">
                  {caixaTodas} Marcar todas ({marcaveis.length.toLocaleString('pt-BR')})
                </label>
              </li>
            )}
            {carregando
              ? Array.from({ length: 5 }).map((_, i) => (
                  <li key={i} className="space-y-2 p-4">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-4 w-full" />
                  </li>
                ))
              : visiveis.map((row) => (
                  <LinhaCelular
                    key={rowKey(row)}
                    row={row}
                    colunas={campos}
                    principais={principais}
                    caixa={caixaDe(row)}
                    aoAbrir={
                      marcacao && !onRowClick
                        ? marcacao.podeMarcar(row)
                          ? () => alternaMarca(row)
                          : undefined
                        : onRowDoubleClick || onRowClick
                          ? (e) => (onRowDoubleClick ? onRowDoubleClick(row) : onRowClick?.(row, e, visiveis))
                          : undefined
                    }
                  />
                ))}
          </ul>
        ) : (
          <div className="overflow-auto scrollbar-thin" style={{ maxHeight: altura ?? `max(320px, calc(100vh - ${topo + 78}px))` }}>
            <table className="w-full caption-bottom text-[13px]">
              <thead className="sticky top-0 z-20 bg-card shadow-[inset_0_-1px_0_rgb(var(--border))]">
                <tr>
                  {marcacao && <th className="h-10 w-10 px-3 pl-4 text-left align-middle">{caixaTodas}</th>}
                  {colunas.map((c) => {
                    const ordenada = ordem && [c, ...(c.abaixo ?? [])].some((x) => x.key === ordem.key);
                    return (
                      <th
                        key={c.key}
                        aria-sort={ordenada ? (ordem.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                        style={{ left: c.fixa }}
                        className={cn(
                          'rotulo h-10 whitespace-nowrap px-3 align-middle first:pl-4 last:pr-4',
                          dupla && 'px-2 py-1',
                          numericas.has(c.key) ? 'text-right [&>span]:justify-end' : 'text-left',
                          c.fixa !== undefined && 'sticky z-10 bg-card shadow-[inset_0_-1px_0_rgb(var(--border))]',
                          c.className,
                        )}
                      >
                        {tituloDe(c)}
                        {dupla && <span className="flex h-4 items-center gap-2 font-medium">{c.abaixo?.map((a) => <Fragment key={a.key}>{tituloDe(a)}</Fragment>)}</span>}
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="tabular">
                {carregando
                  ? Array.from({ length: 8 }).map((_, i) => (
                      <tr key={i} className="border-b last:border-0">
                        {marcacao && <td />}
                        {colunas.map((c) => (
                          <td key={c.key} className="px-3 py-2.5 first:pl-4 last:pr-4">
                            <Skeleton className={cn('w-full', dupla ? 'h-7' : 'h-4')} />
                          </td>
                        ))}
                      </tr>
                    ))
                  : visiveis.map((row) => {
                      const k = rowKey(row);
                      const marcada = selecionadas?.has(k as number) || marcacao?.marcadas.has(k);
                      return (
                        <tr
                          key={k}
                          className={cn(
                            'group/linha select-none border-b transition-colors last:border-0',
                            marcada ? 'bg-info-soft' : 'hover:bg-muted',
                            (onRowClick || onRowDoubleClick || marcacao?.podeMarcar(row)) && 'cursor-pointer',
                          )}
                          onClick={(e) => (marcacao && !onRowClick ? alternaMarca(row) : onRowClick?.(row, e, visiveis))}
                          onDoubleClick={() => onRowDoubleClick?.(row)}
                        >
                          {marcacao && <td className="px-3 py-2 pl-4">{caixaDe(row)}</td>}
                          {colunas.map((c) => (
                            <td
                              key={c.key}
                              style={{ left: c.fixa }}
                              className={cn(
                                'max-w-[320px] truncate whitespace-nowrap px-3 py-2 first:pl-4 last:pr-4',
                                dupla && 'px-2 py-1.5 align-top',
                                numericas.has(c.key) && 'text-right',
                                c.fixa !== undefined && 'sticky z-[1] shadow-[inset_0_-1px_0_rgb(var(--border))] transition-colors',
                                c.fixa !== undefined && (marcada ? 'bg-info-soft' : 'bg-card group-hover/linha:bg-muted'),
                                c.className,
                              )}
                            >
                              {dupla && !especial(c) ? celulaDupla(row, c) : c.render ? c.render(row) : texto(row[c.key])}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
              </tbody>
            </table>
          </div>
        )}
        {!carregando && visiveis.length === 0 && (
          <p className="px-4 py-12 text-center text-[13.5px] text-muted-foreground">Nenhum registro encontrado.</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 py-2.5 text-[12.5px] text-muted-foreground tabular">
          <div>
            {filtrados.length.toLocaleString('pt-BR')} {filtrados.length === 1 ? 'registro' : 'registros'}
            {Object.values(colFiltros).some((s) => s?.size) && (
              <button className="ml-2 font-medium text-foreground underline underline-offset-2" onClick={() => setColFiltros({})}>
                Limpar filtros de coluna
              </button>
            )}
            {rodape}
          </div>
          {totalPaginas > 1 && (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Página anterior" disabled={paginaAtual === 0} onClick={() => setPagina(paginaAtual - 1)}>
                <ChevronLeft />
              </Button>
              <span>
                {paginaAtual + 1} de {totalPaginas}
              </span>
              <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Próxima página" disabled={paginaAtual >= totalPaginas - 1} onClick={() => setPagina(paginaAtual + 1)}>
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      </div>

      {popover && colunaFiltro && (
        <PopoverFiltro
          key={popover.key}
          x={popover.x}
          y={popover.y}
          valores={[...new Set(dados.map((r) => valorDe(r, colunaFiltro)))]}
          selecionados={colFiltros[popover.key]?.size ? colFiltros[popover.key] : null}
          onAplicar={(sel) => {
            setColFiltros((f) => ({ ...f, [popover.key]: sel }));
            setPagina(0);
            setPopover(null);
          }}
          onFechar={() => setPopover(null)}
        />
      )}
    </div>
  );
}

/** Linha no celular: as duas primeiras colunas no alto, seis em duas colunas e o resto em "Ver tudo". Toque abre a edição. */
function LinhaCelular<T extends Record<string, any>>({ row, colunas, principais, caixa, aoAbrir }: { row: T; colunas: Coluna<T>[]; principais?: string[]; caixa?: ReactNode; aoAbrir?: (e: React.MouseEvent) => void }) {
  const [tudo, setTudo] = useState(false);
  const foto = colunas.find((c) => c.key === '__foto');
  const acoes = colunas.find((c) => c.key === '__acoes');
  const [titulo, destaque, ...outras] = colunas.filter((c) => !especial(c));
  const primeiras = (principais ?? []).flatMap((k) => outras.find((c) => c.key === k) ?? []);
  const demais = [...primeiras, ...outras.filter((c) => !primeiras.includes(c))];
  const valor = (c: Coluna<T>) => {
    const v = c.render ? c.render(row) : texto(row[c.key]);
    return v === '' || v == null ? '—' : v;
  };
  return (
    <li className={cn('p-4', aoAbrir && 'cursor-pointer active:bg-muted')} onClick={aoAbrir}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {caixa}
          {foto?.render?.(row)}
          <p className="truncate text-[14px] font-semibold tabular">{titulo && valor(titulo)}</p>
        </div>
        {destaque && <div className="shrink-0 text-[13px] text-muted-foreground">{valor(destaque)}</div>}
      </div>
      {demais.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
          {(tudo ? demais : demais.slice(0, 6)).map((c) => (
            <div key={c.key} className="min-w-0">
              <dt className="rotulo truncate">{c.titulo.replace(/_/g, ' ')}</dt>
              <dd className={cn('text-[13px] tabular', tudo ? 'break-words' : 'truncate')}>{valor(c)}</dd>
            </div>
          ))}
        </dl>
      )}
      {(demais.length > 6 || acoes) && (
        <div className="mt-2 flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
          {demais.length > 6 ? (
            <button type="button" className="py-1 text-[12.5px] font-medium text-muted-foreground" onClick={() => setTudo((v) => !v)}>
              {tudo ? 'Ver menos' : 'Ver tudo'}
            </button>
          ) : (
            <span />
          )}
          {acoes?.render?.(row)}
        </div>
      )}
    </li>
  );
}

/** Popover de autofiltro (estilo Excel): busca + checkboxes dos valores distintos */
function PopoverFiltro({
  x,
  y,
  valores,
  selecionados,
  onAplicar,
  onFechar,
}: {
  x: number;
  y: number;
  valores: string[];
  selecionados: Set<string> | null;
  onAplicar: (sel: Set<string>) => void;
  onFechar: () => void;
}) {
  const ordenados = useMemo(
    () => [...valores].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })),
    [valores],
  );
  const [busca, setBusca] = useState('');
  // seleção local: começa com o filtro atual, ou tudo marcado se não há filtro
  const [sel, setSel] = useState<Set<string>>(() => new Set(selecionados ?? ordenados));

  const rotulo = (v: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v);
    return /^\d{4}-\d{2}$/.test(v) ? formatMes(v.replace('-', '')) : v || '(vazio)';
  };
  const visiveis = ordenados.filter((v) => rotulo(v).toLowerCase().includes(busca.toLowerCase()));

  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onFechar} />
      <div
        className="fixed z-40 flex w-64 flex-col rounded-xl border bg-card p-3 shadow-overlay"
        style={{ left: x, top: Math.max(8, Math.min(y, window.innerHeight - 340)) }}
      >
        <Input
          autoFocus
          placeholder="Buscar valor"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="mb-2 h-8"
        />
        <div className="mb-2 flex gap-3 text-[12px] font-medium text-muted-foreground">
          <button className="hover:text-foreground" onClick={() => setSel(new Set(ordenados))}>Todos</button>
          <button className="hover:text-foreground" onClick={() => setSel(new Set())}>Nenhum</button>
          <button className="hover:text-foreground" onClick={() => setSel(new Set(visiveis))}>Só visíveis</button>
        </div>
        <div className="max-h-56 space-y-0.5 overflow-y-auto scrollbar-thin">
          {visiveis.map((v) => (
            <label key={v} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[13px] hover:bg-muted">
              <input
                type="checkbox"
                className="h-3.5 w-3.5"
                checked={sel.has(v)}
                onChange={(e) => {
                  setSel((s) => {
                    const n = new Set(s);
                    if (e.target.checked) n.add(v);
                    else n.delete(v);
                    return n;
                  });
                }}
              />
              <span className="truncate" title={rotulo(v)}>{rotulo(v)}</span>
            </label>
          ))}
          {visiveis.length === 0 && <p className="px-1 py-2 text-[12.5px] text-muted-foreground">Nenhum valor.</p>}
        </div>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onFechar}>Cancelar</Button>
          <Button
            size="sm"
            onClick={() => {
              // se tudo marcado, sem filtro (Set vazio); senão aplica a seleção
              onAplicar(sel.size === ordenados.length ? new Set() : sel);
            }}
          >
            Aplicar
          </Button>
        </div>
      </div>
    </>
  );
}
