import api from './api';

/** O mesmo erro não é mandado de novo por 1 minuto (um erro em laço não inunda a API). */
const recent = new Map<string, number>();

/**
 * Manda um erro do portal para a tela "Erros do sistema" (só o administrador da plataforma vê).
 * Melhor esforço: sem login ou sem internet, não manda e não atrapalha a tela.
 */
export function reportError(error: unknown, where?: string) {
  try {
    if (typeof window === 'undefined' || !localStorage.getItem('token')) return;
    const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Erro desconhecido');
    const path = where ?? window.location.pathname;
    const key = `${err.message}|${path}`;
    const now = Date.now();
    if ((recent.get(key) ?? 0) > now - 60_000) return;
    recent.set(key, now);
    void api
      .post('/errors/client', { source: 'PORTAL', message: err.message.slice(0, 2000), detail: err.stack?.slice(0, 8000), path: path.slice(0, 500) })
      .catch(() => undefined);
  } catch {
    // Nunca deixa o registro do erro virar outro erro.
  }
}

/** Erros que escapam do React (scripts, promessas sem tratamento): liga uma vez no painel. */
export function listenToWindowErrors(): () => void {
  const onError = (e: ErrorEvent) => reportError(e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => {
    // Erros de rede/API já aparecem para o usuário e ficam no servidor: aqui só o que é do próprio portal.
    const reason = e.reason as { isAxiosError?: boolean } | undefined;
    if (reason?.isAxiosError) return;
    reportError(e.reason);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
