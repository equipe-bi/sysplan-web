import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { confirmar } from '@/components/ui/confirm';
import type { CompraLista } from '@/types';

const DUAS_HORAS = 2 * 60 * 60_000;
const descreve = (c: CompraLista) =>
  [c.cd_compra, c.dc_fornecedor, c.cd_material_fornecedor || c.cd_material_pai, c.dc_griffe].filter(Boolean).join(' · ');

/**
 * Exclusão igual à do Access: a compra não sai do banco, o status vira EXCLUIDO e ela some das listas. Vale para as linhas
 * marcadas, pelo botão Excluir ou pela tecla Delete. Compra aberta por outra pessoa fica de fora.
 */
export function useExcluirCompras(marcadas: CompraLista[], ativo: boolean, aoExcluir: () => void) {
  const { usuario, registraLog } = useAuth();
  const qc = useQueryClient();
  const [excluindo, setExcluindo] = useState(false);
  const ocupado = useRef(false);

  const desfazer = async (antes: { cd_compra: number; dc_status: string }[]) => {
    const porStatus = new Map<string, number[]>();
    for (const c of antes) porStatus.set(c.dc_status, [...(porStatus.get(c.dc_status) ?? []), c.cd_compra]);
    for (const [status, cds] of porStatus) {
      const { error } = await supabase.from('controle_compras').update({ dc_status: status }).in('cd_compra', cds).eq('dc_status', 'EXCLUIDO');
      if (error) return void toast.error(error.message);
      for (const cd of cds) registraLog('EdicaoCompra - Desfazer Exclusao', cd);
    }
    toast.success(antes.length === 1 ? `Compra ${antes[0].cd_compra} de volta na lista.` : `${antes.length} compras de volta na lista.`);
    qc.invalidateQueries({ queryKey: ['compras_lista'] });
  };

  const excluir = async (linhas: CompraLista[]) => {
    if (!linhas.length || ocupado.current) return;
    ocupado.current = true;
    try {
      const uma = linhas.length === 1;
      const ok = await confirmar({
        titulo: uma ? `Excluir a compra ${linhas[0].cd_compra}` : `Excluir ${linhas.length} compras`,
        mensagem: `${linhas.slice(0, 8).map(descreve).join('\n')}${linhas.length > 8 ? `\ne mais ${linhas.length - 8}` : ''}\n\n${
          uma ? 'Ela sai das listas e fica' : 'Elas saem das listas e ficam'
        } no banco com o status EXCLUIDO.`,
        variante: 'destructive',
        textoConfirmar: 'Excluir',
      });
      if (!ok) return;
      setExcluindo(true);

      const { data: atuais, error } = await supabase
        .from('controle_compras')
        .select('cd_compra, dc_status, bloqueio_edicao, usuario_bloqueio, bloqueio_em')
        .in('cd_compra', linhas.map((l) => l.cd_compra))
        .neq('dc_status', 'EXCLUIDO');
      if (error) throw error;
      const emUso = (c: any) =>
        c.bloqueio_edicao && c.usuario_bloqueio !== usuario?.id && Date.now() - new Date(c.bloqueio_em).getTime() < DUAS_HORAS;
      const presas = (atuais ?? []).filter(emUso);
      const livres = (atuais ?? []).filter((c) => !emUso(c)) as { cd_compra: number; dc_status: string }[];
      if (presas.length) toast.warning(`Em edição por outra pessoa, não excluída: ${presas.map((c) => c.cd_compra).join(', ')}.`);
      if (!livres.length) {
        if (!presas.length) toast.info('Já estava excluída.');
        return;
      }

      const { data: feitas, error: erro } = await supabase
        .from('controle_compras')
        .update({ dc_status: 'EXCLUIDO' })
        .in('cd_compra', livres.map((c) => c.cd_compra))
        .select('cd_compra');
      if (erro) throw erro;
      const cds = new Set((feitas ?? []).map((c) => c.cd_compra));
      const excluidas = livres.filter((c) => cds.has(c.cd_compra));
      if (!excluidas.length) throw new Error('Nenhuma compra foi excluída: confira a sua permissão na Lista de Compras.');
      for (const c of excluidas) registraLog('EdicaoCompra - Excluir', c.cd_compra);
      toast.success(excluidas.length === 1 ? `Compra ${excluidas[0].cd_compra} excluída.` : `${excluidas.length} compras excluídas.`, {
        duration: 10_000,
        action: { label: 'Desfazer', onClick: () => desfazer(excluidas) },
      });
      aoExcluir();
      qc.invalidateQueries({ queryKey: ['compras_lista'] });
    } catch (e: any) {
      toast.error(e.message ?? String(e));
    } finally {
      ocupado.current = false;
      setExcluindo(false);
    }
  };

  // Delete com a linha marcada; digitando em um campo ou com uma janela aberta, a tecla faz o normal dela
  const atual = useRef({ marcadas, excluir });
  atual.current = { marcadas, excluir };
  useEffect(() => {
    if (!ativo) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' || e.repeat || !atual.current.marcadas.length) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('[role=dialog]')) return;
      e.preventDefault();
      atual.current.excluir(atual.current.marcadas);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [ativo]);

  return { excluir, excluindo };
}
