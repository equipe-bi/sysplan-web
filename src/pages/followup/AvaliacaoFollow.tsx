import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Label, Select, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge, Skeleton } from '@/components/ui/misc';
import { diasEntre, mudancaTexto, pendente, prazoTexto, produtoDe, situacaoDe, visualDe, type LinhaFollow, type Modo } from '@/lib/followup';
import { cn, formatDate, formatNumber, hojeISO } from '@/lib/utils';
import { FotoInline } from '../compras/FotoProduto';

const OPCOES_AVALIACAO = [
  'OK - Proposta aceita',
  'Proposta Recusada - detalhar campo observação',
  'Pendencia fornecedor - Detalhar ação no campo obs',
  'BAIXA AUTOMATICA',
  'PENDENTE',
];

interface Anterior {
  cd_follow_forn: number;
  dt_fim_followup: string;
  dc_status_fornecedor: string | null;
  dc_observacao_fornecedor: string | null;
  dt_revised_delivery_original: string | null;
  dt_revised_delivery_proposta: string | null;
  dc_avaliacao_comprador: string | null;
}

const Dado = ({ rotulo, children, className }: { rotulo: string; children: ReactNode; className?: string }) => (
  <div className={cn('min-w-0', className)}>
    <dt className="rotulo truncate">{rotulo}</dt>
    <dd className="break-words text-[13.5px] font-medium tabular">{children || <span className="font-normal text-subtle">—</span>}</dd>
  </div>
);

/** Data de hoje e, quando existe, a nova ao lado com a diferença */
function DePara({ rotulo, de, para, apoio }: { rotulo: string; de?: string; para?: string; apoio?: string }) {
  const n = diasEntre(de, para);
  return (
    <div className="min-w-0 rounded-xl border px-3 py-2">
      <p className="rotulo truncate">{rotulo}</p>
      <p className="flex flex-wrap items-center gap-x-1.5 text-[15px] font-semibold tabular">
        <span className={cn(para && n !== 0 && 'font-normal text-muted-foreground')}>{formatDate(de) || '—'}</span>
        {para && n !== 0 && (
          <>
            <ArrowRight className="h-3.5 w-3.5 text-subtle" aria-label="para" />
            <span>{formatDate(para)}</span>
          </>
        )}
      </p>
      <p className={cn('text-[12px] text-muted-foreground', n != null && n > 0 && 'text-neg', n != null && n < 0 && 'text-pos')}>{para ? mudancaTexto(de, para) : apoio}</p>
    </div>
  );
}

/** Follow anteriores da compra: a data que o fornecedor vem prometendo */
function Historico({ follow }: { follow: LinhaFollow }) {
  const { data, isLoading } = useQuery({
    queryKey: ['followups', 'historico', follow.cd_compra],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('followup_fornecedor')
        .select('cd_follow_forn, dt_fim_followup, dc_status_fornecedor, dc_observacao_fornecedor, dt_revised_delivery_original, dt_revised_delivery_proposta, dc_avaliacao_comprador')
        .eq('cd_compra', follow.cd_compra)
        .neq('cd_follow_forn', follow.cd_follow_forn)
        .not('dt_fim_followup', 'is', null)
        .order('cd_follow_forn', { ascending: false })
        .limit(40);
      if (error) throw error;
      // a base antiga tem a mesma resposta gravada mais de uma vez no mesmo dia
      const vistas = new Set<string>();
      return (data as Anterior[])
        .filter((a) => {
          const chave = [a.dt_fim_followup, a.dc_status_fornecedor, a.dt_revised_delivery_proposta, a.dc_observacao_fornecedor].join('|');
          return !vistas.has(chave) && vistas.add(chave);
        })
        .sort((a, b) => b.dt_fim_followup.localeCompare(a.dt_fim_followup) || b.cd_follow_forn - a.cd_follow_forn)
        .slice(0, 12);
    },
  });
  if (isLoading) return <Skeleton className="h-16 w-full" />;
  if (!data?.length) return null;
  return (
    <section>
      <h3 className="rotulo">Respostas anteriores</h3>
      <ul className="mt-1 max-h-44 divide-y overflow-y-auto pr-1 text-[13px] scrollbar-thin">
        {data.map((a) => (
          <li key={a.cd_follow_forn} className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-baseline gap-x-3 py-1.5">
            <span className="text-muted-foreground tabular">{formatDate(a.dt_fim_followup)}</span>
            <span className="min-w-0">
              <span className="block truncate font-medium" title={a.dc_status_fornecedor ?? undefined}>{a.dc_status_fornecedor || '—'}</span>
              {(a.dc_observacao_fornecedor || !pendente(a.dc_avaliacao_comprador ?? undefined)) && (
                <span className="block break-words text-[12px] text-muted-foreground">{[a.dc_observacao_fornecedor, a.dc_avaliacao_comprador].filter((t) => t?.trim()).join(' · ')}</span>
              )}
            </span>
            <span className="text-right tabular">
              {formatDate(a.dt_revised_delivery_proposta ?? a.dt_revised_delivery_original) || '—'}
              <span className="block text-[12px] text-muted-foreground">{mudancaTexto(a.dt_revised_delivery_original ?? undefined, a.dt_revised_delivery_proposta ?? undefined)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AvaliacaoFollow({ follow, modo, somenteLeitura, onFechar }: { follow: LinhaFollow; modo: Modo; somenteLeitura: boolean; onFechar: (mudou: boolean) => void }) {
  const { registraLog } = useAuth();
  const antes = { avaliacao: follow.dc_avaliacao_comprador ?? '', observacao: follow.dc_observacao_avaliacao ?? '' };
  const [avaliacao, setAvaliacao] = useState(antes.avaliacao);
  const [observacao, setObservacao] = useState(antes.observacao);
  const [salvando, setSalvando] = useState(false);
  const mudou = avaliacao !== antes.avaliacao || observacao !== antes.observacao;
  const situacao = visualDe(situacaoDe(follow, modo));
  const respondeu = !pendente(follow.dc_status_fornecedor);

  const salvar = async () => {
    setSalvando(true);
    const { data, error } = await supabase
      .from('followup_fornecedor')
      .update({ dc_avaliacao_comprador: avaliacao, dc_observacao_avaliacao: observacao, dt_avaliacao_comprador: hojeISO() })
      .eq('cd_follow_forn', follow.cd_follow_forn)
      .select('cd_follow_forn');
    setSalvando(false);
    if (error || !data?.length) return void toast.error(error?.message ?? 'A avaliação não foi salva: o follow-up não existe mais ou a sua conta não edita esta tela.');
    registraLog('FollowFornecedor - Avaliacao', follow.cd_follow_forn, antes.avaliacao, avaliacao);
    toast.success('Avaliação registrada.');
    onFechar(true);
  };

  const lead = diasEntre(follow.dt_proposta ?? follow.dt_delivery, follow.dt_novo_recebimento ?? follow.dt_recebimento);
  return (
    <Dialog open onOpenChange={(o) => !o && onFechar(false)}>
      <DialogContent className="max-w-[860px]">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            Follow {follow.cd_follow_forn} · Compra {follow.cd_compra}
            <Badge className={situacao.selo}>{situacao.nome}</Badge>
          </DialogTitle>
          <DialogDescription>{[follow.dc_fornecedor, produtoDe(follow)].filter(Boolean).join(' · ')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-x-6 gap-y-4 md:grid-cols-[220px_minmax(0,1fr)]">
          <div className="grid grid-cols-2 gap-4 md:block md:space-y-4">
            <FotoInline refFornecedor={follow.cd_material_fornecedor ?? null} materialPai={follow.cd_material_pai ?? null} altura={130} />
            <dl className="grid content-start gap-x-4 gap-y-2 md:grid-cols-2">
              <Dado rotulo="PI" className="md:col-span-2">{follow.cd_pedido_fornecedor}</Dado>
              <Dado rotulo="Ref. fornecedor" className="md:col-span-2">{follow.cd_material_fornecedor}</Dado>
              <Dado rotulo="Material">{follow.cd_material_pai}</Dado>
              <Dado rotulo="Pedido SAP">{follow.cd_pedido_sap}</Dado>
              <Dado rotulo="Quantidade">{formatNumber(follow.nr_quantidade, 0)}</Dado>
              <Dado rotulo="BL">{follow.dc_numero_bl}</Dado>
            </dl>
          </div>

          <div className="min-w-0 space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <DePara rotulo="Delivery" de={follow.dt_delivery} para={follow.dt_proposta} apoio={modo === 'aguardando' ? prazoTexto(follow) : undefined} />
              <DePara rotulo="Recebimento" de={follow.dt_recebimento} para={follow.dt_novo_recebimento} />
              <div className="min-w-0 rounded-xl border px-3 py-2 max-sm:col-span-2">
                <p className="rotulo">Modal</p>
                <p className="truncate text-[15px] font-semibold">{follow.dc_novo_modal ?? follow.dc_modal ?? '—'}</p>
                <p className="text-[12px] text-muted-foreground">{lead != null && `${formatNumber(lead, 0)} dias do delivery ao recebimento`}</p>
              </div>
            </div>

            <section>
              <h3 className="rotulo">Resposta do fornecedor</h3>
              {respondeu ? (
                <>
                  <p className="mt-0.5 text-[14px] font-medium">{follow.dc_status_fornecedor}</p>
                  {follow.dc_observacao_fornecedor && <p className="mt-0.5 whitespace-pre-line break-words text-[13px] text-muted-foreground">{follow.dc_observacao_fornecedor}</p>}
                </>
              ) : (
                <p className="mt-0.5 text-[13px] text-muted-foreground">Ainda não respondeu.</p>
              )}
            </section>

            <div className="grid gap-3">
              <div>
                <Label htmlFor="avaliacao-follow">Avaliação do comprador</Label>
                <Select id="avaliacao-follow" value={avaliacao} onChange={(e) => setAvaliacao(e.target.value)} disabled={somenteLeitura} placeholder="" options={antes.avaliacao && !OPCOES_AVALIACAO.includes(antes.avaliacao) ? [antes.avaliacao, ...OPCOES_AVALIACAO] : OPCOES_AVALIACAO} />
              </div>
              <div>
                <Label htmlFor="observacao-follow">Observação</Label>
                <Textarea id="observacao-follow" rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} disabled={somenteLeitura} />
              </div>
            </div>

            <Historico follow={follow} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onFechar(false)}>Fechar</Button>
          {!somenteLeitura && <Button onClick={salvar} loading={salvando} disabled={!mudou}>Salvar avaliação</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
