import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/misc';
import { lerPlanilha, soltarPlanilha, type Folha } from '@/lib/planilha';
import { cn } from '@/lib/utils';

const ZOOMS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5, 2];

/** Célula ou faixa a mostrar: "C21", "C17:J17" ou "ABA!C21"; `vez` muda a cada pedido, para mostrar de novo a mesma */
export interface MarcaPlanilha {
  onde: string;
  vez: number;
}

const coluna = (letras: string) => [...letras.toUpperCase()].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;

const numeroDaAba = (folhas: Folha[], nome: string) => folhas.findIndex((f) => f.nome.trim().toUpperCase() === nome.trim().toUpperCase());

/** Lugar da marca na folha, em pixels a 100%; null quando o endereço não é desta planilha. Sem aba no endereço, vale a que o sistema leu. */
function acharMarca(folhas: Folha[], onde: string, inicial: number) {
  const m = onde.match(/^(?:'?(.+?)'?!)?\$?([A-Z]{1,2})\$?(\d{1,3})(?:\s*[:-]\s*\$?([A-Z]{1,2})\$?(\d{1,3}))?/i);
  if (!m) return null;
  const aba = m[1] ? numeroDaAba(folhas, m[1]) : inicial;
  const folha = folhas[aba];
  if (!folha) return null;
  const c = coluna(m[2]);
  const l = Number(m[3]) - 1;
  const c2 = m[4] ? coluna(m[4]) : c;
  const l2 = m[5] ? Number(m[5]) - 1 : l;
  if (l < 0 || c2 < c || l2 < l || c2 + 1 >= folha.colunas.length || l2 + 1 >= folha.linhas.length) return null;
  const x = folha.colunas[c];
  const y = folha.linhas[l];
  // célula mesclada: vale o tamanho dela inteira
  const celula = m[4] ? undefined : folha.celulas.find((k) => k.id === `${m[2].toUpperCase()}${m[3]}`);
  return { aba, x, y, w: celula?.w ?? folha.colunas[c2 + 1] - x, h: celula?.h ?? folha.linhas[l2 + 1] - y };
}

/** A planilha da PI como no Excel, só para conferir: nada nela muda a compra */
export function PlanilhaPI({ arquivo, aba, marca }: { arquivo: File; aba?: string; marca?: MarcaPlanilha | null }) {
  const [folhas, setFolhas] = useState<Folha[] | null>(null);
  const [erro, setErro] = useState(false);
  const [aberta, setAberta] = useState(false);

  useEffect(() => {
    let atual = true;
    let lidas: Folha[] = [];
    setFolhas(null);
    setErro(false);
    arquivo
      .arrayBuffer()
      .then(lerPlanilha)
      .then((f) => {
        lidas = f;
        if (atual) setFolhas(f);
        else soltarPlanilha(f);
      })
      .catch(() => atual && setErro(true));
    return () => {
      atual = false;
      soltarPlanilha(lidas);
    };
  }, [arquivo]);

  if (erro) return <p className="py-10 text-center text-[13.5px] text-muted-foreground">Não foi possível mostrar esta planilha.</p>;
  const inicial = folhas && aba ? Math.max(0, numeroDaAba(folhas, aba)) : 0;
  if (!folhas) return <Skeleton className="h-[420px] w-full rounded-xl" />;
  return (
    <>
      <Quadro folhas={folhas} inicial={inicial} marca={marca} titulo="Planilha da PI" altura="max-h-[420px] lg:max-h-[max(420px,calc(100vh-190px))]" aoAmpliar={() => setAberta(true)} />
      {aberta && (
        <Dialog open onOpenChange={setAberta}>
          <DialogContent className="max-w-[1500px] w-[97vw]">
            <DialogHeader><DialogTitle className="truncate">{arquivo.name}</DialogTitle></DialogHeader>
            <Quadro folhas={folhas} inicial={inicial} marca={marca} altura="max-h-[calc(94dvh-130px)]" />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** Zoom que cabe na largura do quadro */
const encaixe = (folha: Folha, largura: number) => Math.min(1, Math.max(0.5, (largura - 1) / folha.colunas[folha.colunas.length - 1]));

function Quadro({ folhas, inicial, marca, titulo, altura, aoAmpliar }: { folhas: Folha[]; inicial: number; marca?: MarcaPlanilha | null; titulo?: string; altura: string; aoAmpliar?: () => void }) {
  const [aba, setAba] = useState(inicial);
  /** sem escolha, cabe na largura do quadro */
  const [zoom, setZoom] = useState<number | null>(null);
  const [largura, setLargura] = useState(0);
  const caixa = useRef<HTMLDivElement>(null);
  const folha = folhas[aba];
  const alvo = useMemo(() => (marca ? acharMarca(folhas, marca.onde, inicial) : null), [folhas, inicial, marca]);

  useLayoutEffect(() => {
    const medir = () => setLargura(caixa.current?.clientWidth ?? 0);
    medir();
    const observador = new ResizeObserver(medir);
    if (caixa.current) observador.observe(caixa.current);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    if (alvo) setAba(alvo.aba);
  }, [alvo]);

  // a aba certa já está na tela: traz o quadro e, dentro dele, a célula para o meio
  const medida = zoom ?? 0;
  useEffect(() => {
    const no = caixa.current;
    if (!alvo || !no || aba !== alvo.aba || !largura) return;
    const escala = medida || encaixe(folhas[aba], largura);
    no.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    no.scrollTo({ left: (alvo.x + alvo.w / 2) * escala - no.clientWidth / 2, top: (alvo.y + alvo.h / 2) * escala - no.clientHeight / 2, behavior: 'smooth' });
    // só quando muda o pedido ou a aba; dar zoom depois não puxa a tela de volta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alvo, aba, largura > 0]);

  if (!folha) return null;
  const w = folha.colunas[folha.colunas.length - 1];
  const h = folha.linhas[folha.linhas.length - 1];
  const z = zoom ?? encaixe(folha, largura);
  const passo = (sentido: 1 | -1) => {
    const proximo = sentido > 0 ? ZOOMS.find((v) => v > z + 0.01) : [...ZOOMS].reverse().find((v) => v < z - 0.01);
    if (proximo) setZoom(proximo);
  };

  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-center gap-1 max-sm:flex-wrap">
        {titulo && <h2 className="mr-2 shrink-0 text-[15px] font-semibold tracking-[-0.01em]">{titulo}</h2>}
        <div className={cn('flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-thin', folhas.length > 1 && 'max-sm:order-last max-sm:basis-full')}>
          {folhas.length > 1 &&
            folhas.map((f, i) => (
              <button
                key={f.nome}
                type="button"
                onClick={() => setAba(i)}
                className={cn('h-8 shrink-0 rounded-lg px-2.5 text-[12.5px] font-medium', i === aba ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-muted')}
              >
                {f.nome}
              </button>
            ))}
        </div>
        <Button variant="ghost" size="icon" className="h-8 w-8 max-sm:ml-auto" aria-label="Diminuir" title="Diminuir" onClick={() => passo(-1)}><Minus /></Button>
        <button type="button" title="Ajustar à largura" onClick={() => setZoom(null)} className="w-11 text-center text-[12.5px] text-muted-foreground tabular hover:text-foreground">
          {Math.round(z * 100)}%
        </button>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Aumentar" title="Aumentar" onClick={() => passo(1)}><Plus /></Button>
        {aoAmpliar && <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Abrir em tela cheia" title="Abrir em tela cheia" onClick={aoAmpliar}><Maximize2 /></Button>}
      </div>
      {/* a folha é sempre branca, como no Excel, também no tema escuro */}
      <div ref={caixa} className={cn('overflow-auto rounded-xl border bg-white scrollbar-thin', altura)}>
        <div style={{ width: w * z, height: h * z }}>
          <div className="relative origin-top-left select-text text-black" style={{ width: w, height: h, transform: `scale(${z})`, fontFamily: 'Calibri, Carlito, Arial, sans-serif' }}>
            {folha.colunas.slice(1).map((x, i) => <span key={`c${i}`} className="absolute top-0 w-px bg-[#e4e4e1]" style={{ left: x - 1, height: h }} />)}
            {folha.linhas.slice(1).map((y, i) => <span key={`l${i}`} className="absolute left-0 h-px bg-[#e4e4e1]" style={{ top: y - 1, width: w }} />)}
            {folha.celulas.map((c) => (
              <div
                key={c.id}
                title={c.texto || undefined}
                className={cn('absolute flex border-b border-r border-[#e4e4e1] px-[3px] leading-[1.2]', c.vaza && !c.quebra ? 'overflow-visible' : 'overflow-hidden')}
                style={{
                  left: c.x, top: c.y, width: c.w, height: c.h,
                  background: c.fundo ?? (c.vaza ? undefined : '#fff'),
                  color: c.cor, fontWeight: c.negrito ? 700 : 400, fontSize: c.tamanho,
                  alignItems: c.vertical === 'center' ? 'center' : `flex-${c.vertical}`,
                  justifyContent: { left: 'flex-start', center: 'center', right: 'flex-end' }[c.horizontal],
                  textAlign: c.horizontal,
                  whiteSpace: c.quebra ? 'pre-wrap' : 'nowrap',
                }}
              >
                <span className={cn(c.quebra && 'min-w-0 break-words')}>{c.texto}</span>
              </div>
            ))}
            {folha.imagens.map((i, n) => {
              const iw = i.w / Math.max(0.01, 1 - i.corte.l - i.corte.r);
              const ih = i.h / Math.max(0.01, 1 - i.corte.t - i.corte.b);
              const cortada = i.corte.l + i.corte.r + i.corte.t + i.corte.b > 0;
              return (
                <div key={n} className="absolute overflow-hidden" style={{ left: i.x, top: i.y, width: i.w, height: i.h }}>
                  <img src={i.url} alt="" className="absolute max-w-none" style={{ left: -iw * i.corte.l, top: -ih * i.corte.t, width: iw, height: ih, objectFit: cortada ? 'fill' : 'contain' }} />
                </div>
              );
            })}
            {alvo?.aba === aba && (
              <span className="pointer-events-none absolute border-2 border-[#c4321f] bg-[#c4321f]/10" style={{ left: alvo.x - 2, top: alvo.y - 2, width: alvo.w + 3, height: alvo.h + 3 }} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
