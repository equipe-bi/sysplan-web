import { forwardRef, type InputHTMLAttributes } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SearchInputProps extends InputHTMLAttributes<HTMLInputElement> {
  onClear?: () => void;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(({ className, value, onClear, ...props }, ref) => (
  <div className="relative w-full">
    <input type="text" ref={ref} value={value} className={cn('campo h-9 px-3 pr-8', className)} {...props} />
    {value && String(value).length > 0 && (
      <button
        type="button"
        aria-label="Limpar"
        onClick={() => onClear?.()}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-subtle transition-colors hover:text-foreground"
      >
        <X size={15} />
      </button>
    )}
  </div>
));
SearchInput.displayName = 'SearchInput';
