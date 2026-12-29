import { useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/misc';
import { etapaImportacao } from '@/lib/etapas-importacao';
import type { GrupoPedido, LinhaMultiplo, Situacao } from '@/lib/multiplos-embarques';
import { cn, formatDate, formatNumber } from '@/lib/utils';
import { COR_FASE } from './QuadroEtapas';

export const COLUNAS_GRUPO = 'lg:grid-cols-[196px_minmax(0,1fr)]';
export const COLUNAS_EMBARQUE = 'lg:grid-cols-[104px_minmax(112px,1fr)_76px_76px_60px_184px_100px]';

const Rotulo = ({ children }: { children: string }) => <span className="mb-0.5 block text-[11.5px] leading-4 text-subtle lg:hidden">{children}</span>;

/** Data real em preto; prevista, apagada */
function Data({ rotulo, data, real }: { rotulo: string; data: string | null | undefined; real?: boolean }) {
  return (
    <div className="text-[13px] tabular" title={data ? `${rotulo} ${real ? 'real' : 'previsto'}` : undefined}>
      <Rotulo>{rotulo}</Rotulo>
      <span className={cn((!data || !real) && 'text-subtle')}>{data ? formatDate(data) : '—'}</span>
    </div>
  );
}

function PedidoAjustado({ linha, editavel, salvando, aoSalvar }: { linha: LinhaMultiplo; editavel: boolean; salvando: boolean; aoSalvar: (valor: string) => Promise<unknown> }) {
  const falta = linha.situacao === 'falta';
  const [texto, setTexto] = useState<string | null>(null);
  const aberto = editavel && (falta || texto != null);

  if (!aberto) {
    return falta ? (
      <Badge className="bg-warn-soft text-warn">Falta preencher</Badge>
    ) : (
      <span className="group/ajuste flex h-8 items-center gap-1 text-[13.5px] font-semibold tabular">
        {linha.cd_pedido_sap_ajuste}
        {editavel && (
          <button
            type="button"
            aria-label={`Alterar o pedido ajustado do embarque ${linha.cd_embarque}`}
            title="Alterar"
            onClick={() => setTexto(linha.cd_pedido_sap_ajuste ?? '')}
            className="rounded-md p-1.5 text-subtle transition-[color,opacity] hover:bg-muted hover:text-foreground focus-visible:opacity-100 lg:opacity-0 lg:group-hover/embarque:opacity-100"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
      </span>
    );
  }

  const valor = texto ?? linha.sugestao;
  const salvar = () => aoSalvar(valor).then(() => setTexto(null), () => undefined);
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
    >
      <input
        aria-label={`Pedido ajustado do embarque ${linha.cd_embarque}`}
        autoFocus={!falta}
        value={valor}
        onChange={(e) => setTexto(e.target.value.toUpperCase())}
        onKeyDown={(e) => e.key === 'Escape' && setTexto(null)}
        className={cn('campo h-9 min-w-0 px-2.5 text-[13px] tabular lg:h-8', falta && 'border-dashed border-warn/70 bg-warn-soft/50')}
      />
      <Button type="submit" aria-label="Salvar" title="Salvar" loading={salvando} className="h-9 w-9 shrink-0 px-0 lg:h-8 lg:w-8">
        {!salvando && <Check />}
      </Button>
      {!falta && (
        <Button type="button" variant="ghost" aria-label="Cancelar" title="Cancelar" onClick={() => setTexto(null)} className="h-9 w-8 shrink-0 px-0 lg:h-8">
          <X />
        </Button>
      )}
    </form>
  );
}

/** Um pedido original e os embarques em que ele chegou. No celular cada embarque vira um bloco. */
export function GrupoEmbarques({ grupo, escolha, editavel, salvando, aoSalvar, aoSalvarTodos }: {
  grupo: GrupoPedido;
  escolha: Situacao | null;
  editavel: boolean;
  /** códigos sendo gravados */
  salvando: number[];
  aoSalvar: (linha: LinhaMultiplo, valor: string) => Promise<unknown>;
  aoSalvarTodos: (linhas: LinhaMultiplo[]) => void;
}) {
  const faltam = grupo.linhas.filter((l) => l.situacao === 'falta' && l.sugestao);
  return (
    <section className={cn('border-t max-lg:[&:nth-child(2)]:border-t-0 lg:grid', COLUNAS_GRUPO)} aria-label={`Pedido ${grupo.pedido}, ${grupo.material}`}>
      <div className="flex items-start justify-between gap-3 bg-muted/50 px-4 py-3 lg:flex-col lg:justify-start lg:gap-2 lg:border-r lg:bg-transparent">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold leading-5 tracking-[-0.01em] tabular">{grupo.pedido}</p>
          <p className="truncate text-[12.5px] leading-[18px]">{[grupo.material, grupo.griffe].filter(Boolean).join(' · ')}</p>
          {grupo.fornecedor && <p className="truncate text-[12px] leading-[18px] text-muted-foreground" title={grupo.fornecedor}>{grupo.fornecedor}</p>}
          <p className="text-[12px] leading-[18px] text-muted-foreground tabular">
            {grupo.linhas.length} embarques{grupo.pecas > 0 && `, ${formatNumber(grupo.pecas, 0)} peças`}
          </p>
        </div>
        {editavel && faltam.length > 1 && (
          <Button variant="outline" size="sm" className="shrink-0" disabled={salvando.length > 0} onClick={() => aoSalvarTodos(faltam)}>
            <Check /> Salvar os {faltam.length}
          </Button>
        )}
      </div>

      <ul className="min-w-0 divide-y">
        {grupo.linhas.map((l) => {
          const etapa = l.fup ? etapaImportacao(l.fup.status, 3) : null;
          const compra = l.compra ?? l.compraSugerida;
          return (
            <li
              key={l.codigo}
              className={cn(
                'group/embarque grid grid-cols-3 items-center gap-x-3 gap-y-2.5 px-4 py-3 transition-opacity lg:min-h-12 lg:py-2 lg:hover:bg-muted/60',
                COLUNAS_EMBARQUE,
                escolha && escolha !== l.situacao && 'opacity-45',
              )}
            >
              <span className="truncate text-[13.5px] font-medium tabular lg:text-[13px]" title={l.cd_embarque}>{l.cd_embarque || '—'}</span>
              <span className="col-span-2 flex min-w-0 justify-end lg:col-span-1 lg:justify-start">
                {etapa ? <Badge title={l.fup?.status ?? undefined} className={cn('max-w-full', COR_FASE[etapa.fase].suave)}><span className="truncate">{etapa.nome}</span></Badge> : <span className="text-subtle" title="Fora do FUP Comex atual">—</span>}
              </span>
              <Data rotulo="Embarque" data={l.fup?.embarque} real={l.fup?.embarcou} />
              <Data rotulo="Atraque" data={l.fup?.atraque} real={l.fup?.atracou} />
              <div className="text-right text-[13px] tabular">
                <Rotulo>Peças</Rotulo>
                {l.fup ? formatNumber(l.fup.pecas, 0) : <span className="text-subtle">—</span>}
              </div>
              <div className="col-span-2 min-w-0 lg:col-span-1 lg:pl-3">
                <Rotulo>Pedido ajustado</Rotulo>
                <PedidoAjustado linha={l} editavel={editavel} salvando={salvando.includes(l.codigo)} aoSalvar={(v) => aoSalvar(l, v)} />
              </div>
              <div className="min-w-0 self-start text-[13px] leading-[18px] max-lg:text-right lg:self-center">
                <Rotulo>Compra</Rotulo>
                {compra ? (
                  <span className={cn('tabular', !l.compra && 'text-muted-foreground')} title={l.compra ? undefined : 'Compra que já existe com o pedido sugerido'}>
                    CD {compra.cd_compra}
                    <span className="block text-[11.5px] leading-4 text-muted-foreground" title="Recebimento da compra">{formatDate(compra.dt_recebimento)}</span>
                  </span>
                ) : l.situacao === 'abrir' ? (
                  <Badge className="bg-info-soft text-info">A abrir</Badge>
                ) : (
                  <span className="text-subtle">—</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
