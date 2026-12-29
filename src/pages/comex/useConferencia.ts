import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import type { Ajuste, Conferencia } from '@/lib/check-recebimento';

/** Sem `tudo` vêm só as linhas a resolver; as que estão certas são dez vezes mais */
export function useConferencia(tudo: boolean) {
  return useQuery({
    queryKey: ['check_recebimento', tudo],
    placeholderData: (antes: Conferencia | undefined) => antes,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('fn_check_recebimento', { p_tudo: tudo });
      if (error) throw error;
      return data as Conferencia;
    },
  });
}

const compras = (n: number) => `${n} ${n === 1 ? 'compra ajustada' : 'compras ajustadas'}`;

/** Grava na Lista de Compras, com Desfazer; e tira ou devolve pedido da conferência */
export function useAjustes() {
  const qc = useQueryClient();
  const [salvando, setSalvando] = useState(false);
  const atualizar = () => Promise.all(['check_recebimento', 'check_compras', 'check', 'compras_lista'].map((k) => qc.invalidateQueries({ queryKey: [k] })));

  const tentar = async (acao: () => Promise<void>) => {
    setSalvando(true);
    try {
      await acao();
      await atualizar();
      return true;
    } catch (e: any) {
      toast.error(e.message ?? String(e));
      return false;
    } finally {
      setSalvando(false);
    }
  };

  const gravar = async (ajustes: Ajuste[]) => {
    const { data, error } = await supabase.rpc('fn_check_ajustar', { p_ajustes: ajustes });
    if (error) throw error;
    return data as { antes: Ajuste[]; presas: number[] };
  };

  const ajustar = (ajustes: Ajuste[]) =>
    tentar(async () => {
      const { antes, presas } = await gravar(ajustes);
      if (presas.length) toast.warning(`Em edição por outra pessoa, não ajustada: ${presas.join(', ')}.`);
      if (!antes.length) {
        if (!presas.length) throw new Error('Nenhuma compra foi ajustada: ela pode ter sido excluída.');
        return;
      }
      // volta só o que este ajuste mudou
      const mudou = new Map(ajustes.map((a) => [a.cd_compra, Object.keys(a)]));
      const volta = antes.map((a) => Object.fromEntries(Object.entries(a).filter(([k]) => mudou.get(a.cd_compra)?.includes(k))) as Ajuste);
      toast.success(antes.length === 1 ? `Compra ${antes[0].cd_compra} ajustada.` : `${compras(antes.length)}.`, {
        duration: 10_000,
        action: { label: 'Desfazer', onClick: () => tentar(async () => { await gravar(volta); toast.success('Ajuste desfeito.'); }) },
      });
    });

  const devolver = (pedidos: string[]) =>
    tentar(async () => {
      const { error } = await supabase.from('check_recebimento_fora').delete().in('cd_pedido_sap', pedidos);
      if (error) throw error;
      toast.success(pedidos.length === 1 ? `Pedido ${pedidos[0]} de volta na conferência.` : `${pedidos.length} pedidos de volta na conferência.`);
    });

  const tirar = (pedidos: string[]) =>
    tentar(async () => {
      const { error } = await supabase.from('check_recebimento_fora').upsert(pedidos.map((cd_pedido_sap) => ({ cd_pedido_sap })), { onConflict: 'cd_pedido_sap', ignoreDuplicates: true });
      if (error) throw error;
      toast.success(pedidos.length === 1 ? `Pedido ${pedidos[0]} fora da conferência.` : `${pedidos.length} pedidos fora da conferência.`, {
        duration: 10_000,
        action: { label: 'Desfazer', onClick: () => devolver(pedidos) },
      });
    });

  return { ajustar, tirar, devolver, salvando, atualizar };
}
