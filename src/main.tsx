import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/context/AuthContext';
import { rotaInicial, SincroniaNapalma } from '@/lib/napalma';
import '@/lib/tema';
import '@/lib/topo';
import App from '@/App';
import '@/index.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[rotaInicial]}>
          <SincroniaNapalma />
          <App />
        </MemoryRouter>
        <Toaster
          position="bottom-right"
          toastOptions={{
            classNames: {
              toast: '!rounded-xl !border-border !bg-card !text-foreground !shadow-overlay !font-sans',
              description: '!text-muted-foreground',
              success: '[&_[data-icon]]:!text-pos',
              error: '[&_[data-icon]]:!text-neg',
              warning: '[&_[data-icon]]:!text-warn',
              info: '[&_[data-icon]]:!text-info',
            },
          }}
        />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
