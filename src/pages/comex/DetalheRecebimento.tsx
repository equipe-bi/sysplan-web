import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, SquarePen } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { Badge, Skeleton } from '@/components/ui/misc';
import { SITUACOES, explicar, mesDe, periodo, type Ajuste, type LinhaCheck } from '@/lib/check-recebimento';
import { cn, formatDate, formatNumber } from '@/lib/utils';
import type { Compra } from '@/types';
import { StatusCompra } from '../compras/ResumoCompra';

type CompraDetalhe = Pick<Compra, 'cd_compra' | 'dc_status' | 'dt_recebimento' | 'nr_quantidade' | 'cd_material_pai' | 'cd_pedido_sap' | 'cd_pedido_fornecedor' | 'dc_fornecedor' | 'cd_material_fornecedor' | 'dc_griffe' | 'dc_canal'>;
type Campo = 'dt_recebimento' | 'nr_quantidade' | 'cd_material_pai' | 'cd_pedido_sap';
const CAMPOS = 'cd_compra, dc_status, dt_recebimento, nr_quantidade, cd_material_pai, cd_pedido_sap, cd_pedido_fornecedor, dc_fornecedor, cd_material_fornecedor, dc_griffe, dc_canal';

const juntar = (...partes: (string | null | undefined)[]) => partes.filter((p) => p?.trim()).join(' · ');
const texto = (v: unknown) => (v == null ? '' : String(v));

/** O pedido + material aberto; sem `status`, é uma linha de outro check */
export type AlvoDetalhe = Pick<LinhaCheck, 'pedido' | 'material'> & Partial<LinhaCheck>;

function Entradas({ alvo }: { alvo: AlvoDetalhe }) {
  const pedido = alvo.pedido.slice(0, 10);
  const { data, isLoading } = useQuery({
    queryKey: ['check_entradas', pedido, alvo.material],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('stg_entrada_sap_mb51')
        .select('dt_lancamento, material, qtd_um_registro, referencia')
        .eq('pedido', pedido)
        .like('material', `${alvo.material}%`)
        .order('dt_lancamento', { ascending: true })
        .limit(1000);
      if (error) throw error;
      const notas = new Map<string, { dt: string; nota: string; qtde: number; cores: Set<string> }>();
      for (const l of data as { dt_lancamento: string; material: string; qtd_um_registro: number; referencia: string | null }[]) {
        const chave = `${l.dt_lancamento}|${l.referencia ?? ''}`;
        const n = notas.get(chave) ?? { dt: l.dt_lancamento, nota: l.referencia ?? '', qtde: 0, cores: new Set<string>() };
        n.qtde += l.qtd_um_registro ?? 0;
        n.cores.add(l.material);
        notas.set(chave, n);
      }
      return [...notas.values()];
    },
  });
  const total = (data ?? []).reduce((t, n) => t + n.qtde, 0);
  const primeira = data?.[0]?.dt;
  return (
    <section className="min-w-0">
      <h3 className="rotulo">Entradas no SAP</h3>
      {isLoading ? (
        <Skeleton className="mt-2 h-20 w-full" />
      ) : !data?.length ? (
        <p className="mt-2 text-[13px] text-muted-foreground">Nenhuma até hoje.</p>
      ) : (
        <>
          <p className="mt-1 text-[19px] font-semibold leading-7 tracking-[-0.02em] tabular">
            {formatNumber(total, 0)} <span className="text-[12.5px] font-normal tracking-normal text-muted-foreground">peças</span>
          </p>
          <ul className="mt-1 max-h-56 divide-y overflow-y-auto text-[13px] scrollbar-thin tabular">
            {data.map((n) => (
              <li key={`${n.dt}|${n.nota}`} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="min-w-0 truncate">
                  {formatDate(n.dt)} <span className="text-[12px] text-muted-foreground">{juntar(n.nota && `NF ${n.nota}`, `${n.cores.size} ${n.cores.size === 1 ? 'cor' : 'cores'}`)}</span>
                </span>
                <span className="font-medium">{formatNumber(n.qtde, 0)}</span>
              </li>
            ))}
          </ul>
          {alvo.dt_sap && primeira && alvo.dt_sap !== primeira && (
            <p className="mt-2 text-[12px] text-muted-foreground">A primeira conta em {mesDe(alvo.dt_sap)}, pelo fechamento.</p>
          )}
        </>
      )}
    </section>
  );
}

/** SAP de um lado, compra do outro. Os campos da compra se corrigem aqui, também os de mês já fechado. */
export function DetalheRecebimento({
  alvo, editavel, salvando, aoSalvar, aoTirar, aoAbrirCompra, aoCadastrar, aoFechar,
}: {
  alvo: AlvoDetalhe;
  editavel: boolean;
  salvando: boolean;
  aoSalvar: (ajustes: Ajuste[]) => void;
  aoTirar?: () => void;
  aoAbrirCompra?: (cd: number) => void;
  aoCadastrar?: () => void;
  aoFechar: () => void;
}) {
  const { status } = alvo;
  const semCompra = status === 'so_mb51';
  const [mudancas, setMudancas] = useState<Record<number, Partial<Record<Campo, string>>>>({});

  const { data: compras, isLoading } = useQuery({
    queryKey: ['check_compras', alvo.pedido, alvo.material, status ?? ''],
    queryFn: async () => {
      let q = supabase.from('controle_compras').select(CAMPOS).neq('dc_status', 'EXCLUIDO').order('dt_recebimento', { ascending: false }).limit(30);
      // sem compra: as do mesmo material, para ligar a entrada a uma delas; material trocado: as do pedido
      if (alvo.compras?.length) q = q.in('cd_compra', alvo.compras.map((c) => c.cd_compra));
      else if (semCompra) q = q.eq('cd_material_pai', alvo.material);
      else q = q.like('cd_pedido_sap', `${alvo.pedido}%`).in('cd_material_pai', status === 'material' ? alvo.outros ?? [] : [alvo.material]);
      const { data, error } = await q;
      if (error) throw error;
      const lista = data as unknown as CompraDetalhe[];
      // a que ainda não chegou é a mais provável de ser a desta entrada
      return semCompra ? [...lista].sort((a, b) => Number(a.dc_status === 'ESTOQUE') - Number(b.dc_status === 'ESTOQUE')) : lista;
    },
  });

  const mudar = (cd: number, novos: Partial<Record<Campo, string>>) => setMudancas((m) => ({ ...m, [cd]: { ...m[cd], ...novos } }));
  const ajustes = useMemo(
    () =>
      (compras ?? []).flatMap((c) => {
        const mudou = Object.entries(mudancas[c.cd_compra] ?? {}).filter(([k, v]) => v !== texto(c[k as Campo]));
        return mudou.length ? [{ cd_compra: c.cd_compra, ...Object.fromEntries(mudou.map(([k, v]) => [k, k === 'nr_quantidade' ? Number(v) : v])) } as Ajuste] : [];
      }),
    [compras, mudancas],
  );

  const materialSap = status === 'material' ? (alvo.compras?.length ? alvo.outros?.[0] : alvo.material) : undefined;
  /** O que o SAP diz e a compra ainda não tem */
  const sugestoes = (c: CompraDetalhe) => {
    const s: { rotulo: string; novos: Partial<Record<Campo, string>> }[] = [];
    if (semCompra) return [{ rotulo: `Usar o pedido ${alvo.pedido} e ${mesDe(alvo.dt_sap)}`, novos: { cd_pedido_sap: alvo.pedido, dt_recebimento: alvo.dt_sap! } }];
    if (materialSap && c.cd_material_pai !== materialSap) s.push({ rotulo: `Material ${materialSap}`, novos: { cd_material_pai: materialSap } });
    // pedido dividido: vale qualquer mês em que o pedido entrou
    const mes = c.dt_recebimento?.slice(0, 7) ?? '';
    const chegada = alvo.dt_sap ?? (alvo.entrou && (mes < alvo.entrou.de.slice(0, 7) || mes > alvo.entrou.ate.slice(0, 7)) ? alvo.entrou.de : undefined);
    if (chegada && mes !== chegada.slice(0, 7)) s.push({ rotulo: `Recebimento ${formatDate(chegada)}`, novos: { dt_recebimento: chegada } });
    if (compras?.length === 1 && alvo.qtde_sap && alvo.qtde_sap !== c.nr_quantidade) s.push({ rotulo: `Quantidade ${formatNumber(alvo.qtde_sap, 0)}`, novos: { nr_quantidade: String(alvo.qtde_sap) } });
    return s;
  };

  const campo = (c: CompraDetalhe, nome: Campo, rotulo: string, tipo: 'text' | 'date' | 'number' = 'text') => {
    const antes = texto(c[nome]);
    const valor = mudancas[c.cd_compra]?.[nome] ?? antes;
    const id = `${nome}-${c.cd_compra}`;
    return (
      <div className="min-w-0">
        <Label htmlFor={id} className="mb-1 text-[11.5px]">{rotulo}</Label>
        <Input
          id={id}
          type={tipo}
          min={tipo === 'number' ? 1 : undefined}
          value={valor}
          disabled={!editavel}
          onChange={(e) => mudar(c.cd_compra, { [nome]: nome === 'cd_material_pai' ? e.target.value.toUpperCase().trim() : e.target.value })}
          className={cn('h-8 px-2 text-[13px] tabular', valor !== antes && 'border-info bg-info-soft')}
          title={valor !== antes ? `Antes: ${(tipo === 'date' ? formatDate(antes) : antes) || 'vazio'}` : undefined}
        />
      </div>
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && aoFechar()}>
      <DialogContent className="max-w-[920px]">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            Pedido {alvo.pedido} · {alvo.material}
            {status && <Badge className={SITUACOES[status].selo}>{SITUACOES[status].nome}</Badge>}
          </DialogTitle>
          <DialogDescription>
            {juntar(alvo.gp ?? alvo.descricao, alvo.griffe, alvo.canal)}
            {status && <span className="block font-medium text-foreground">{explicar(alvo as LinhaCheck)}{alvo.entrou && `: ${formatNumber(alvo.entrou.qtde, 0)} peças, ${periodo(alvo.entrou.de, alvo.entrou.ate)}`}</span>}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-x-6 gap-y-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Entradas alvo={alvo} />
          <section className="min-w-0">
            <h3 className="rotulo">{semCompra ? `Compras de ${alvo.material}` : 'Lista de Compras'}</h3>
            {isLoading ? (
              <Skeleton className="mt-2 h-28 w-full" />
            ) : !compras?.length ? (
              <p className="mt-2 text-[13px] text-muted-foreground">{semCompra ? 'Nenhuma compra deste material.' : 'Nenhuma compra encontrada.'}</p>
            ) : (
              <ul className="mt-2 max-h-[46dvh] divide-y overflow-y-auto scrollbar-thin">
                {compras.map((c) => (
                  <li key={c.cd_compra} className="space-y-2 py-3 first:pt-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold tabular">{c.cd_compra}</span>
                      <StatusCompra status={c.dc_status} />
                      <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">{juntar(c.dc_fornecedor, c.cd_material_fornecedor, c.cd_pedido_fornecedor)}</span>
                      {aoAbrirCompra && (
                        <Button variant="ghost" size="sm" className="ml-auto h-7 px-2 text-[12.5px]" onClick={() => aoAbrirCompra(c.cd_compra)}>
                          <SquarePen className="!size-3.5" /> Abrir
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {campo(c, 'dt_recebimento', 'Recebimento', 'date')}
                      {campo(c, 'nr_quantidade', 'Quantidade', 'number')}
                      {campo(c, 'cd_material_pai', 'Material')}
                      {campo(c, 'cd_pedido_sap', 'Pedido SAP')}
                    </div>
                    {editavel && sugestoes(c).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sugestoes(c).map((s) => (
                          <button key={s.rotulo} type="button" onClick={() => mudar(c.cd_compra, s.novos)} className="inline-flex items-center gap-1 rounded-full bg-info-soft px-2.5 py-1 text-[12px] font-medium text-info transition-colors hover:bg-info/20">
                            <ArrowRight className="h-3 w-3" /> {s.rotulo}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <DialogFooter>
          {editavel && aoTirar && (
            <Button variant="ghost" className="mr-auto px-2" disabled={salvando} title="Para de conferir este pedido; dá para voltar depois" onClick={aoTirar}>
              Tirar da conferência
            </Button>
          )}
          {semCompra && aoCadastrar && <Button variant="outline" onClick={aoCadastrar}>Cadastrar compra</Button>}
          <Button variant="outline" onClick={aoFechar}>Fechar</Button>
          {editavel && <Button loading={salvando} disabled={!ajustes.length} onClick={() => aoSalvar(ajustes)}>Salvar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
