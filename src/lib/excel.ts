import { toast } from 'sonner';

/** O gerador de Excel vem num arquivo à parte, baixado só no primeiro uso */
class SemGerador extends Error {}

export async function abrirExcelJS() {
  try {
    return (await import('exceljs')).default;
  } catch {
    throw new SemGerador('o gerador de Excel não abriu');
  }
}

/** Avisa por que o arquivo não saiu. Sem o gerador, quase sempre é página aberta de antes de uma publicação: atualizar resolve. */
export function avisarFalhaExcel(oQueHouve: string, e: unknown) {
  if (e instanceof SemGerador) {
    toast.error('O gerador de Excel não abriu', {
      description: 'O Sysplan pode ter sido atualizado com esta página aberta. Atualize e gere o arquivo de novo.',
      duration: Infinity,
      // no quadro, quem recarrega é a página do Napalma, que sabe a tela em que a pessoa está
      action: { label: 'Atualizar', onClick: () => window.parent.location.reload() },
    });
    return;
  }
  toast.error(`${oQueHouve}: ${e instanceof Error ? e.message : ((e as { message?: string })?.message ?? String(e))}`);
}
