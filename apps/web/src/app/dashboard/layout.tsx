'use client';

import { ReactNode, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { PANEL_ROLES, canAccessPath, homePathFor, roleLabel } from '@/lib/roles';
import { clearSession, getStoredUser, isImpersonating, returnToPlatform, sessionExpired, setLoginNotice } from '@/lib/session';
import { useStoredUser } from '@/lib/use-stored-user';
import api from '@/lib/api';
import { SubscriptionBanner } from '@/components/subscription-banner';
import { FeedbackHost } from '@/components/feedback';
import { ThemeToggle } from '@/components/theme-toggle';
import { NotificationCenter } from '@/components/notification-center';
import { MyAvatar } from '@/components/my-avatar';
import { 
  LayoutDashboard, 
  ClipboardCheck,
  ClipboardList,
  AlertOctagon,
  Truck, 
  Users, 
  ShieldCheck, 
  LogOut,
  Settings,
  AlertTriangle,
  BarChart3,
  Menu,
  X,
  FolderTree,
  Wrench,
  Star,
  Lightbulb,
  Building2,
  KeyRound,
  Briefcase,
  Route,
  Layers,
  Smartphone,
  Fuel,
  CalendarClock,
  CalendarDays,
  ChevronDown, Bug, Leaf, Users2 } from 'lucide-react';
import { AppDownloadDialog } from '@/components/app-download';
import { hardNavigate } from '@/lib/navigation';
import { listenToWindowErrors } from '@/lib/report-error';

// Menu por tarefa: o uso diário em cima; os cadastros que se configuram uma vez ficam num grupo recolhido no fim.
const MENU_GROUPS: { title: string; collapsible?: boolean; items: { name: string; path: string; icon: typeof Building2 }[] }[] = [
  {
    title: 'PLATAFORMA',
    items: [
      { name: 'Empresas', path: '/dashboard/tenants', icon: Building2 },
      { name: 'Erros do sistema', path: '/dashboard/erros', icon: Bug },
    ]
  },
  {
    title: 'INÍCIO',
    items: [
      { name: 'Painel do dia', path: '/dashboard', icon: LayoutDashboard },
    ]
  },
  {
    title: 'CHECKLIST',
    items: [
      { name: 'Inspeções', path: '/dashboard/executions', icon: ClipboardList },
      { name: 'Não conformidades', path: '/dashboard/ncs', icon: AlertOctagon },
      { name: 'Modelos de checklist', path: '/dashboard/templates', icon: ClipboardCheck },
    ]
  },
  {
    title: 'OPERAÇÃO',
    items: [
      { name: 'Escala', path: '/dashboard/escala', icon: CalendarDays },
      { name: 'Rotas e km', path: '/dashboard/routes', icon: Route },
      { name: 'Abastecimentos', path: '/dashboard/fuel', icon: Fuel },
    ]
  },
  {
    title: 'FROTA',
    items: [
      { name: 'Veículos', path: '/dashboard/vehicles', icon: Truck },
      { name: 'Manutenção', path: '/dashboard/maintenance', icon: Wrench },
      { name: 'Vencimentos', path: '/dashboard/vencimentos', icon: CalendarClock },
    ]
  },
  {
    title: 'PESSOAS',
    items: [
      { name: 'Colaboradores', path: '/dashboard/employees', icon: Users },
      { name: 'Usuários e acessos', path: '/dashboard/users', icon: ShieldCheck },
    ]
  },
  {
    title: 'PASSAGEIROS',
    items: [
      { name: 'Como estou dirigindo', path: '/dashboard/driving', icon: Star },
      { name: 'Sugestões', path: '/dashboard/suggestions', icon: Lightbulb },
    ]
  },
  {
    title: 'RELATÓRIOS',
    items: [
      { name: 'Relatórios', path: '/dashboard/reports', icon: BarChart3 },
    ]
  },
  {
    title: 'AUDITORIA',
    items: [
      { name: 'Materialidade ESG', path: '/dashboard/esg', icon: Leaf },
      { name: 'Censo de Diversidade', path: '/dashboard/censo', icon: Users2 },
    ]
  },
  {
    title: 'CADASTROS E CONFIGURAÇÕES',
    collapsible: true,
    items: [
      { name: 'Contratos', path: '/dashboard/contratos', icon: Briefcase },
      { name: 'Frotas', path: '/dashboard/fleets', icon: FolderTree },
      { name: 'Frentes de trabalho', path: '/dashboard/frentes', icon: Layers },
      { name: 'Configurações', path: '/dashboard/settings', icon: Settings },
    ]
  },
];

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const user = useStoredUser();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [appOpen, setAppOpen] = useState(false);
  // Cadastros e configurações: aberto por padrão (o menu ocupa a altura toda); quem recolher, fica recolhido.
  // O menu só aparece depois de ler a sessão no navegador, então ler a escolha aqui não muda o HTML do servidor.
  const [setupOpen, setSetupOpen] = useState(() => {
    try {
      return typeof window === 'undefined' || localStorage.getItem('menu.setupOpen') !== '0';
    } catch {
      return true;
    }
  });
  const toggleSetup = () => setSetupOpen((open) => {
    try { localStorage.setItem('menu.setupOpen', open ? '0' : '1'); } catch {}
    return !open;
  });

  // Sem sessão (ou guardada corrompida): volta ao login. Lê direto do navegador, porque na
  // hidratação o useStoredUser ainda é null.
  // Erros do navegador (fora do React) vão para "Erros do sistema".
  useEffect(() => listenToWindowErrors(), []);

  useEffect(() => {
    if (getStoredUser()) return;
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    router.replace('/login');
  }, [router]);

  // Acesso vencido (aba aberta de um dia para o outro): avisa ao voltar para a aba e a cada minuto,
  // antes de a pessoa digitar uma tratativa ou um cadastro que se perderia ao salvar.
  useEffect(() => {
    function check() {
      if (document.visibilityState !== 'visible' || !sessionExpired()) return;
      if (isImpersonating() && returnToPlatform()) {
        hardNavigate('/dashboard/tenants?acesso=expirado');
        return;
      }
      clearSession();
      setLoginNotice('Sua sessão expirou. Entre novamente para continuar.');
      hardNavigate('/login');
    }
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    const timer = window.setInterval(check, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.clearInterval(timer);
    };
  }, []);

  // Troca de tela fecha o menu do celular (ajuste na própria renderização, sem efeito).
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMobileMenuOpen(false);
  }

  // Cada perfil só abre as telas dele (a API negaria as outras com 403).
  const hasPanelAccess = !!user && PANEL_ROLES.includes(user.role ?? '');
  const pathAllowed = !!user && canAccessPath(user.role, pathname);
  useEffect(() => {
    // Senha provisória: primeiro define a senha própria (o super admin dentro de uma empresa não entra aqui).
    if (user?.mustChangePassword && !user.impersonating) router.replace('/trocar-senha');
    else if (user && hasPanelAccess && !pathAllowed) router.replace(homePathFor());
  }, [user, hasPanelAccess, pathAllowed, router]);

  // Avisos do app de trabalho fora da escala ainda sem resposta: contador no menu "Escala" (atualiza a cada 2 minutos).
  const canSeeSchedule = !!user && canAccessPath(user.role, '/dashboard/escala');
  const [extraPending, setExtraPending] = useState(0);
  useEffect(() => {
    if (!canSeeSchedule) return;
    let alive = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      api.get<unknown[]>('/assignments/extra-shifts').then((res) => alive && setExtraPending(res.data.length)).catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 120_000);
    window.addEventListener('extra-shifts-changed', load);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('extra-shifts-changed', load);
    };
  }, [canSeeSchedule]);

  function handleLogout() {
    clearSession();
    router.push('/login');
  }

  function handleReturnToPlatform() {
    // Recarrega a página inteira para nenhuma tela manter dados da empresa na memória.
    if (returnToPlatform()) hardNavigate('/dashboard/tenants');
    else handleLogout();
  }

  if (user && !hasPanelAccess) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-900 p-6 text-white">
        <div className="max-w-sm text-center">
          <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-brand-500" />
          <h1 className="text-lg font-semibold">Seu acesso é pelo aplicativo</h1>
          <p className="mt-2 text-sm text-slate-400">
            O perfil {roleLabel(user.role)} usa o aplicativo CHECK-ON no celular. O portal é para supervisores e responsáveis pela empresa.
          </p>
          <Button variant="outline" className="mt-5 bg-transparent text-white hover:bg-slate-800" onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            Sair
          </Button>
        </div>
      </div>
    );
  }

  if (!user || !pathAllowed) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-900 text-white">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-400">Carregando painel...</p>
        </div>
      </div>
    );
  }

  const visibleGroups = MENU_GROUPS
    .map((group) => ({ ...group, items: group.items.filter((item) => canAccessPath(user.role, item.path)) }))
    .filter((group) => group.items.length > 0);
  const menuItems = visibleGroups.flatMap(g => g.items);
  // Tela interna (ex.: construtor em /dashboard/templates/<id>) usa o nome da seção do menu.
  const currentItem = menuItems.find(i => i.path === pathname)
    ?? menuItems.find(i => i.path !== '/dashboard' && pathname.startsWith(`${i.path}/`));

  const sidebarContent = (
    <div className="flex flex-col h-full bg-rail-950 text-rail-300">
      {/* Brand */}
      <div className="h-16 flex items-center justify-between px-6 border-b border-rail-800 bg-rail-950/50 shrink-0">
        <div className="flex items-center">
          <div className="h-8 w-8 rounded-lg bg-rail-50 flex items-center justify-center mr-3">
            <ClipboardCheck className="h-5 w-5 text-rail-950" />
          </div>
          <span className="font-bold text-lg tracking-tight text-rail-50">CHECK-ON</span>
        </div>
        {/* Mobile Close Button */}
        <button 
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-rail-400 hover:text-rail-50 rounded-lg hover:bg-rail-800"
          aria-label="Fechar menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      
      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-6 custom-scrollbar px-3">
        {visibleGroups.map((group, idx) => {
          // Grupo recolhido (cadastros): abre ao clicar ou quando a tela atual é dele.
          const hasActive = group.items.some((i) => pathname === i.path || pathname.startsWith(`${i.path}/`));
          const closed = group.collapsible && !hasActive && !setupOpen;
          return (
          <div key={idx} className="mb-6">
            {group.collapsible ? (
              <button type="button" onClick={toggleSetup} aria-expanded={!closed} className="mb-2 flex w-full items-center justify-between px-4 text-left text-[11px] font-semibold uppercase tracking-wider text-rail-400 hover:text-rail-50">
                {group.title}
                <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${closed ? '-rotate-90' : ''}`} />
              </button>
            ) : (
              <p className="px-4 text-[11px] font-semibold text-rail-400 uppercase tracking-wider mb-2">
                {group.title}
              </p>
            )}
            {!closed && <div className="space-y-1">
              {group.items.map((link) => {
                const Icon = link.icon;
                const isActive = pathname === link.path || (link.path !== '/dashboard' && pathname.startsWith(`${link.path}/`));
                return (
                  <Link
                    key={link.path}
                    href={link.path}
                    prefetch
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex h-11 w-full items-center rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-300 focus-visible:ring-offset-2 focus-visible:ring-offset-rail-950 ${
                      isActive
                        ? 'bg-[#ffffff]/10 text-rail-50 shadow-[inset_3px_0_0_rgb(var(--c-brand-400))] hover:bg-[#ffffff]/15'
                        : 'text-rail-400 hover:bg-rail-900 hover:text-rail-50'
                    }`}
                  >
                    <Icon aria-hidden="true" className={`mr-3 h-4 w-4 shrink-0 ${isActive ? 'text-rail-50' : 'text-rail-400'}`} />
                    <span className="truncate">{link.name}</span>
                    {link.path === '/dashboard/escala' && extraPending > 0 && (
                      <span className="ml-auto rounded-full bg-[#F5B544] px-2 py-0.5 text-[11px] font-bold text-rail-950" title="Avisos de trabalho fora da escala para confirmar">{extraPending}</span>
                    )}
                  </Link>
                );
              })}
            </div>}
          </div>
          );
        })}
      </nav>

      {/* User Profile Footer */}
      <div className="p-4 border-t border-rail-800 bg-rail-950/50 shrink-0">
        <div className="flex items-center gap-3 px-2 mb-3">
          <MyAvatar user={user} className="h-9 w-9 rounded-full border border-rail-700 bg-rail-800 text-lg text-rail-300 dark:bg-rail-800 dark:text-rail-300" />
          <div className="overflow-hidden">
            <p className="text-sm font-medium text-rail-50 truncate">{user.name}</p>
            <p className="text-xs text-rail-400 truncate">{roleLabel(user.role)}</p>
            {user.tenantName && <p className="text-[11px] text-rail-400 truncate">{user.tenantName}</p>}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAppOpen(true)}
          className="mb-1 flex h-9 w-full items-center rounded-md px-4 text-xs text-rail-400 hover:bg-rail-900 hover:text-rail-50"
        >
          <Smartphone className="mr-2 h-4 w-4" />
          Baixar o app (APK)
        </button>
        <Link
          href="/dashboard/conta"
          className="mb-1 flex h-9 w-full items-center rounded-md px-4 text-xs text-rail-400 hover:bg-rail-900 hover:text-rail-50"
        >
          <KeyRound className="mr-2 h-4 w-4" />
          Minha conta e senha
        </Link>
        <Button 
          variant="ghost" 
          className="w-full justify-start text-rail-400 hover:text-[#FF8A7E] hover:bg-[#FF8A7E]/10 h-9 text-xs" 
          onClick={handleLogout}
        >
          <LogOut className="mr-2 h-4 w-4" />
          Sair da plataforma
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full bg-slate-50 overflow-x-clip">
      
      {/* Menu lateral fixo só a partir de 1024 px: no tablet ele tirava 256 px das tabelas. */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-rail-800 lg:flex">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer (Backdrop + Slide-in) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          {/* Backdrop */}
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          {/* Drawer Body */}
          <div role="dialog" aria-modal="true" aria-label="Menu principal" className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        
        {/* Topbar */}
        <header className="h-16 flex items-center justify-between px-4 sm:px-6 lg:px-8 border-b bg-white shrink-0 shadow-sm">
          <div className="flex items-center gap-3">
            {/* Hamburger Button (Mobile only) */}
            <Button 
              variant="ghost" 
              size="icon" 
              className="lg:hidden text-slate-600 hover:text-slate-900"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            
            {/* Context Breadcrumb / Section Name */}
            <div className="flex items-center text-sm font-medium text-slate-700">
              <span className="text-slate-500 hidden sm:inline">CHECK-ON /</span>
              <span className="max-w-[48vw] truncate font-semibold text-slate-900 sm:ml-1.5">{currentItem?.name || (pathname === '/dashboard/conta' ? 'Minha conta' : 'Operação')}</span>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <NotificationCenter />
            <Link href="/dashboard/ncs">
              <Button variant="ghost" size="icon" className="text-slate-400 hover:text-amber-600 hover:bg-amber-50" title="Ver não conformidades">
                <AlertTriangle className="h-5 w-5" />
              </Button>
            </Link>
            <Link href="/dashboard/settings">
              <Button variant="ghost" size="icon" className="text-slate-400 hover:text-slate-700 hover:bg-slate-100" title="Configurações">
                <Settings className="h-5 w-5" />
              </Button>
            </Link>
          </div>
        </header>

        {user.impersonating && (
          <div className="flex flex-col gap-2 border-b border-amber-300 bg-amber-100 px-4 py-2.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <p>
              Você está dentro de <strong>{user.tenantName ?? 'uma empresa'}</strong> como super administrador. Tudo o que fizer vale para esta empresa. O acesso expira em 1 hora.
            </p>
            <Button size="sm" variant="outline" className="shrink-0 border-amber-400 bg-white hover:bg-amber-50" onClick={handleReturnToPlatform}>
              <Building2 className="mr-1.5 h-4 w-4" />
              Voltar à plataforma
            </Button>
          </div>
        )}

        {/* Page Content with responsive padding */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-7xl">
            {!user.impersonating && user.role !== 'SUPER_ADMIN' && <SubscriptionBanner />}
            {children}
          </div>
          {/* Avisos e confirmações do portal (no lugar de alert/confirm do navegador). */}
          <FeedbackHost />
        </main>

      </div>
      {appOpen && <AppDownloadDialog onClose={() => setAppOpen(false)} />}
    </div>
  );
}

