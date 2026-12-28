import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageOff, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { buscarFotoProduto, linkFoto, salvarFotoProduto } from '@/lib/fotos';
import { comprimirImagem, salvarCopiaLocal } from '@/lib/imagem';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/ui/confirm';
import { cn } from '@/lib/utils';

/**
 * Foto do produto por referência do fornecedor ou, sem ela, do material pai (depósito sysplan-fotos do Napalma, ligado
 * por fotos_produto).
 */
export function useFotoProduto(refFornecedor: string | null, materialPai: string | null = null) {
  return useQuery({
    queryKey: ['foto_produto', refFornecedor, materialPai],
    enabled: !!refFornecedor || !!materialPai,
    staleTime: 5 * 60_000,
    queryFn: () => buscarFotoProduto(refFornecedor, materialPai).catch(() => null),
  });
}

/** Miniatura das listas; o link só é pedido quando a linha aparece */
export function Miniatura({ arquivo }: { arquivo: string | null | undefined }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vale = true;
    setUrl(null);
    if (arquivo) linkFoto(arquivo, 'mini').then((l) => vale && setUrl(l));
    return () => {
      vale = false;
    };
  }, [arquivo]);
  return url ? (
    <img src={url} alt="" loading="lazy" className="h-10 w-14 rounded border bg-white object-contain" onError={() => setUrl(null)} />
  ) : (
    <div className="h-10 w-14 rounded border border-dashed opacity-30" />
  );
}

export function Imagem({
  url,
  refFornecedor,
  altura,
  preencher = false,
  className,
}: {
  url: string | null | undefined;
  refFornecedor: string;
  altura: number;
  /** ocupa toda a altura da coluna, com `altura` de mínimo; a janela não pula quando a foto chega */
  preencher?: boolean;
  className?: string;
}) {
  const [erro, setErro] = useState(false);
  // sem isto, um erro de imagem anterior "trava" o componente e as fotos
  // seguintes não aparecem (o estado de erro não era limpo ao trocar de linha)
  useEffect(() => setErro(false), [url]);
  if (!url || erro) {
    return (
      <div
        className={cn('flex w-full flex-col items-center justify-center gap-1 rounded-xl border text-subtle', className)}
        style={preencher ? { height: '100%', minHeight: altura } : { height: altura }}
      >
        <ImageOff className="h-5 w-5" />
        <span className="text-[12px]">Sem foto</span>
      </div>
    );
  }
  const imagem = (
    <img
      key={url}
      src={url}
      alt={refFornecedor}
      className={cn('w-full rounded-xl border bg-white object-contain', preencher && 'absolute inset-0 h-full', className)}
      style={preencher ? undefined : { maxHeight: altura }}
      onError={() => setErro(true)}
    />
  );
  return preencher ? <div className="relative h-full" style={{ minHeight: altura }}>{imagem}</div> : imagem;
}

export function FotoInline({
  refFornecedor,
  materialPai = null,
  altura = 160,
  preencher = false,
  permitirUpload = false,
  deferir = false,
  onPendenteChange,
}: {
  refFornecedor: string | null;
  materialPai?: string | null;
  altura?: number;
  preencher?: boolean;
  permitirUpload?: boolean;
  /** Quando true, selecionar a foto apenas a "prepara" — o envio
   *  ocorre quando o formulário-pai salvar (via commitFotoPendente). */
  deferir?: boolean;
  /** Notifica o pai do arquivo pendente (ou null quando limpo) */
  onPendenteChange?: (file: File | null) => void;
}) {
  const { data: foto } = useFotoProduto(refFornecedor, materialPai);
  const url = foto?.link;
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [pendente, setPendente] = useState<File | null>(null);
  const [previewPendente, setPreviewPendente] = useState<string | null>(null);

  const temFoto = !!url || !!previewPendente;

  // limpa a foto pendente quando a referência muda (troca de linha) e libera o objectURL
  useEffect(() => {
    setPendente(null);
    setPreviewPendente((p) => {
      if (p) URL.revokeObjectURL(p);
      return null;
    });
    onPendenteChange?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refFornecedor]);

  // envio imediato (modo antigo, usado quando deferir=false)
  const enviarImediato = async (file: File) => {
    if (!refFornecedor) {
      toast.error('Informe a Ref. Fornecedor antes de enviar a foto.');
      return;
    }
    setEnviando(true);
    try {
      const comprimida = await comprimirImagem(file, 300 * 1024);
      const gravou = await salvarCopiaLocal(`${refFornecedor}.jpg`, comprimida).catch(() => false);
      await salvarFotoProduto(refFornecedor, comprimida);
      const kb = Math.round(comprimida.size / 1024);
      toast.success(`Foto salva (${kb} KB) no banco de imagens${gravou ? ' e cópia local gravada' : ''}.`);
      qc.invalidateQueries({ queryKey: ['foto_produto', refFornecedor] });
    } catch (e: any) {
      toast.error(e.message ?? String(e));
    } finally {
      setEnviando(false);
    }
  };

  const selecionar = (file: File) => {
    if (!refFornecedor) {
      toast.error('Informe a Ref. Fornecedor antes de escolher a foto.');
      return;
    }
    if (deferir) {
      // apenas prepara: mostra preview e avisa o pai (envio ocorre ao salvar)
      setPreviewPendente((p) => {
        if (p) URL.revokeObjectURL(p);
        return URL.createObjectURL(file);
      });
      setPendente(file);
      onPendenteChange?.(file);
    } else {
      enviarImediato(file);
    }
  };

  const excluir = async () => {
    // se há uma foto apenas preparada, cancela a preparação
    if (pendente) {
      setPendente(null);
      setPreviewPendente((p) => {
        if (p) URL.revokeObjectURL(p);
        return null;
      });
      onPendenteChange?.(null);
      return;
    }
    if (!refFornecedor) return;
    if (!(await confirmar({ titulo: 'Excluir foto', mensagem: 'Excluir a foto deste produto?', variante: 'destructive', textoConfirmar: 'Excluir' }))) return;
    setExcluindo(true);
    try {
      const { error } = await supabase.from('fotos_produto').delete().eq('cd_ref_fornecedor', refFornecedor);
      if (error) throw error;
      toast.success('Foto excluída.');
      qc.invalidateQueries({ queryKey: ['foto_produto', refFornecedor] });
    } catch (e: any) {
      toast.error(e.message ?? String(e));
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <div className={cn(preencher ? 'flex h-full flex-col gap-1' : 'space-y-1')}>
      <div className={cn(preencher && 'flex-1')}>
        <Imagem url={previewPendente ?? url} refFornecedor={refFornecedor ?? ''} altura={altura} preencher={preencher} />
      </div>
      {pendente && (
        <p className="text-center text-[12px] font-medium">Foto será enviada ao salvar</p>
      )}
      {permitirUpload && (
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            className="h-8 flex-1"
            loading={enviando}
            disabled={!refFornecedor}
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="h-3 w-3" /> {temFoto ? 'Substituir' : 'Incluir foto'}
          </Button>
          {/* a foto do material serve a outras compras: aqui só se troca, não se exclui */}
          {(pendente || (url && foto?.propria)) && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-neg"
              loading={excluindo}
              onClick={excluir}
              title={pendente ? 'Cancelar foto' : 'Excluir foto'}
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) selecionar(f);
              e.target.value = '';
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Miniatura para o cabeçalho da lista (linha selecionada) */
export function FotoCabecalho({ refFornecedor }: { refFornecedor: string | null }) {
  const { data: foto } = useFotoProduto(refFornecedor);
  if (!refFornecedor) return null;
  return (
    <div className="flex items-center gap-2 rounded-xl border bg-card px-2 py-1 shadow-card">
      <Imagem url={foto?.link} refFornecedor={refFornecedor} altura={56} className="w-20" />
      <span className="max-w-28 truncate text-xs text-muted-foreground" title={refFornecedor}>
        {refFornecedor}
      </span>
    </div>
  );
}
