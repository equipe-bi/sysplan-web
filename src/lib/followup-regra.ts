import { supabase } from '@/lib/supabase';
import type { LinhaFollowExport } from '@/lib/followup-excel';

/**
 * Exportação do Follow-up de Fornecedor. A regra roda inteira no banco, em uma chamada (fn_followup_preparar):
 *
 * 1) Baixa sistema: follow em aberto cuja chave (Pedido SAP + Material Pai) já está no FUP Comex ou no Agente de Carga.
 * 2) Compra que já tem follow em aberto fica com o mesmo CD Follow, com as datas e o modal atuais da compra.
 * 3) Geração: só sem follow em aberto, com PI, recebimento em mês futuro e sem embarque. A resposta do último follow
 *    encerrado é copiada para a nova linha.
 * 4) Linhas do arquivo: uma por compra com PI aguardando resposta, conforme o filtro da tela.
 */

export interface FiltroExport {
  fornecedor?: string;
  canal?: string;
  grupo?: string;
  pi?: string;
  materialPai?: string;
}

export interface ResultadoPreparacao {
  baixados: number;
  gerados: number;
  linhas: LinhaFollowExport[];
}

export async function prepararExportacaoFollow(filtro: FiltroExport): Promise<ResultadoPreparacao> {
  const { data, error } = await supabase.rpc('fn_followup_preparar', {
    p_fornecedor: filtro.fornecedor || null,
    p_canal: filtro.canal || null,
    p_grupo: filtro.grupo || null,
    p_pi: filtro.pi || null,
    p_material_pai: filtro.materialPai || null,
  });
  if (error) throw error;
  return {
    baixados: data.baixados,
    gerados: data.gerados,
    linhas: (data.linhas as Record<string, any>[]).map((l) => ({
      cdFollow: l.cd_follow_forn,
      cdCompra: l.cd_compra,
      supplier: l.dc_fornecedor ?? '',
      supplierOrder: l.cd_pedido_fornecedor ?? '',
      supplierReference: l.cd_material_fornecedor ?? '',
      cbOrder: l.cd_pedido_sap ?? '',
      cdReference: l.cd_material_pai ?? '',
      group: `${l.dc_grupo ?? ''} ${l.dc_canal ?? ''}`.trim(),
      collection: `${l.dc_linha ?? ''} | ${l.dc_griffe ?? ''}`,
      deliveryDate: l.dt_delivery,
      cbArrivalDate: l.dt_recebimento,
      modal: l.dc_modal ?? '',
    })),
  };
}
