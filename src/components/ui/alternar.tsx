import { cn } from '@/lib/utils';

/** Um de cada: tipo de produto, ano, abertura */
export function Alternar<T extends string | number>({ rotulo, valor, opcoes, aoTrocar }: { rotulo: string; valor: T; opcoes: [T, string][]; aoTrocar: (v: T) => void }) {
  return (
    <div role="group" aria-label={rotulo} className="flex shrink-0 rounded-[10px] bg-accent p-0.5 max-sm:w-full">
      {opcoes.map(([v, nome]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === valor}
          onClick={() => aoTrocar(v)}
          className={cn('h-8 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-colors max-sm:flex-1 max-sm:px-1.5 sm:h-7', v === valor ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground')}
        >
          {nome}
        </button>
      ))}
    </div>
  );
}
