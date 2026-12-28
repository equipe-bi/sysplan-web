import { useId, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Filtros compactos da faixa (PainelFiltros): o nome fica dentro do campo e, com valor escolhido, sobe para a borda.
 * `largura` é a mínima, em px; a faixa distribui a sobra.
 */
interface Comum {
  rotulo: string;
  value: string;
  onChange: (valor: string) => void;
  largura?: number;
}

function Moldura({ id, rotulo, cheio, largura, children }: { id: string; rotulo: string; cheio: boolean; largura: number; children: ReactNode }) {
  return (
    <div className={cn('filtro', cheio && 'filtro-cheio')} style={{ '--largura': `${largura}px` } as React.CSSProperties}>
      {cheio && <label htmlFor={id} className="filtro-nome">{rotulo}</label>}
      {children}
    </div>
  );
}

const Limpar = ({ rotulo, onClick }: { rotulo: string; onClick: () => void }) => (
  <button type="button" aria-label={`Limpar ${rotulo}`} onClick={onClick} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle transition-colors hover:text-foreground">
    <X className="h-3.5 w-3.5" />
  </button>
);

/** Lista: sem escolha mostra o nome do filtro; `opcoes` aceita texto ou [valor, texto] */
export function FiltroLista({ rotulo, value, onChange, largura = 104, opcoes, todos = 'Todos' }: Comum & { opcoes: (string | [string, string])[]; todos?: string }) {
  const id = useId();
  return (
    <Moldura id={id} rotulo={rotulo} cheio={!!value} largura={largura}>
      <select id={id} aria-label={rotulo} value={value} onChange={(e) => onChange(e.target.value)} className={cn('appearance-none truncate pr-6', !value && 'text-muted-foreground')}>
        <option value="">{value ? todos : rotulo}</option>
        {opcoes.map((o) => {
          const [v, texto] = Array.isArray(o) ? o : [o, o];
          return <option key={v} value={v}>{texto}</option>;
        })}
      </select>
      {value ? <Limpar rotulo={rotulo} onClick={() => onChange('')} /> : <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" aria-hidden="true" />}
    </Moldura>
  );
}

/** Texto livre, só números (`numero`) ou data */
export function FiltroTexto({ rotulo, value, onChange, largura = 96, numero, tipo = 'text' }: Comum & { numero?: boolean; tipo?: 'text' | 'date' }) {
  const id = useId();
  const data = tipo === 'date';
  return (
    <Moldura id={id} rotulo={rotulo} cheio={!!value || data} largura={largura}>
      <input
        id={id}
        type={tipo}
        aria-label={rotulo}
        placeholder={rotulo}
        inputMode={numero ? 'numeric' : undefined}
        value={value}
        onChange={(e) => onChange(numero ? e.target.value.replace(/\D/g, '') : e.target.value)}
        className={cn(!data && value && 'pr-6', numero && 'tabular')}
      />
      {!data && value && <Limpar rotulo={rotulo} onClick={() => onChange('')} />}
    </Moldura>
  );
}
