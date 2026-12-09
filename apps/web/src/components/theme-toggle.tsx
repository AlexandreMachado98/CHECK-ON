'use client';

import { useEffect } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';

const KEY = 'theme';

/**
 * Tema do painel: escuro (padrão) ou claro. O script do <head> aplica o tema salvo antes de pintar a tela; o ícone
 * segue a classe "dark" pelo CSS, sem estado (o mesmo HTML no servidor e no navegador).
 */
export function ThemeToggle() {
  // Dentro do painel vale o tema salvo; ao sair dele (login, impressão na mesma aba), volta ao claro.
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      /* navegador sem armazenamento */
    }
    document.documentElement.classList.toggle('dark', stored !== 'light');
    return () => document.documentElement.classList.remove('dark');
  }, []);

  function toggle() {
    const dark = document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem(KEY, dark ? 'dark' : 'light');
    } catch {
      /* navegador sem armazenamento */
    }
  }

  return (
    <Button variant="ghost" size="icon" onClick={toggle} className="text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="Alternar entre modo claro e escuro" aria-label="Alternar entre modo claro e escuro">
      <Sun className="hidden h-5 w-5 dark:block" aria-hidden="true" />
      <Moon className="h-5 w-5 dark:hidden" aria-hidden="true" />
    </Button>
  );
}
