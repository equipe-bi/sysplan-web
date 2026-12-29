import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    ref={ref}
    className={cn('campo h-9 min-w-0 px-3', type === 'number' && 'tabular', type !== 'date' && 'truncate', className)}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn('campo min-h-[72px] resize-y px-3 py-2 leading-6', className)} {...props} />
));
Textarea.displayName = 'Textarea';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('mb-1.5 block truncate text-[12.5px] font-medium leading-4 text-muted-foreground', className)} {...props} />;
}

/**
 * Lista suspensa nativa. `className` vai no quadro (largura) e na lista (altura e letra). Valor gravado que já saiu da
 * lista continua aparecendo, em vez de a caixa parecer vazia.
 */
export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & { options?: string[]; placeholder?: string }>(
  ({ className, options, placeholder, children, ...props }, ref) => (
    <div className={cn('relative w-full min-w-0', className?.split(' ').filter((c) => /^(w-|flex-|min-w-|max-w-)/.test(c)).join(' '))}>
      <select
        ref={ref}
        className={cn('campo h-9 appearance-none truncate pl-3 pr-8', className?.split(' ').filter((c) => !/^(w-|flex-|min-w-|max-w-)/.test(c)).join(' '), 'pr-7')}
        {...props}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options && typeof props.value === 'string' && props.value && !options.includes(props.value) && <option value={props.value}>{props.value}</option>}
        {options?.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
    </div>
  ),
);
Select.displayName = 'Select';
