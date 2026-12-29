import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchAll, supabase } from '@/lib/supabase';
import type { LinhaImportacao } from '@/lib/controle-importacao';
import { etapaImportacao } from '@/lib/etapas-importacao';
import { anoMes } from '@/lib/utils';

/** Período em que o Controle de Importação abre: do mês atual a 100 dias à frente */
export const INICIO = String(anoMes());
export const FIM = String(anoMes(100));

/** Compras ainda não recebidas com a etapa da importação, para o Controle de Importação e o Início */
export function useAnaliseFup() {
  const consulta = useQuery({
    queryKey: ['analise_fup'],
    queryFn: async () => fetchAll<any>((inicio, fim) => supabase.from('vw_analise_fup_comex').select('*').order('cd_compra').range(inicio, fim)),
  });
  const base = useMemo<LinhaImportacao[]>(
    () => (consulta.data ?? []).filter((x) => x.info_usar != null).map((x) => ({ ...x, etapa: etapaImportacao(x.grupo_status, x.info_usar) })),
    [consulta.data],
  );
  return { ...consulta, base };
}
