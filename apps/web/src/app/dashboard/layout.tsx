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
  BarChart3,
  Menu,
  X,
  FolderTree,
  Wind, Wrench,
  Star,
  Lightbulb,
  Building2,
  KeyRound,
  Briefcase,
  Route,
  Scale,
  Layers,
  Smartphone,
  Fuel,
  CalendarClock,
  CalendarDays,
  ChevronDown, ChevronsLeft, ChevronsRight, Search, Bug, Leaf, Users2, CornerDownLeft } from 'lucide-react';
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
      { name: 'Bafômetro', path: '/dashboard/bafometro', icon: Wind },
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
      { name: 'Requisitos legais', path: '/dashboard/requirements', icon: Scale },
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
  // Menu em barra de ícones (tema Centro de Operações): estreito por padrão; quem expandir, fica expandido.
  const [railOpen, setRailOpen] = useState(() => {
    try { return typeof window !== 'undefined' && localStorage.getItem('menu.railOpen') === '1'; } catch { return false; }
  });
  const toggleRail = () => setRailOpen((open) => {
    try { localStorage.setItem('menu.railOpen', open ? '0' : '1'); } catch {}
    return !open;
  });
  // Nome do item ao passar o mouse na barra estreita (posição fixa: a barra rola e cortaria o balão).
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  // Busca de telas (Ctrl K) e menu do usuário no topo.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
      if (e.key === 'Escape') { setPaletteOpen(false); setUserMenuOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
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
    setPaletteOpen(false);
    setUserMenuOpen(false);
    setTip(null);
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

  // "CHECKLIST" -> "Checklist" (caminho no topo e títulos do menu expandido).
  const groupLabel = (title: string) => title.charAt(0) + title.slice(1).toLowerCase();
  const currentGroup = visibleGroups.find((g) => currentItem && g.items.includes(currentItem));
  const isActivePath = (path: string) => pathname === path || (path !== '/dashboard' && pathname.startsWith(`${path}/`));
  const showTip = (label: string) => (e: { currentTarget: HTMLElement }) => {
    if (railOpen) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2 });
  };

  // Barra lateral. compact = só ícones (computador); no celular a gaveta abre sempre com os nomes.
  const renderSidebar = (compact: boolean) => (
    <div className="flex h-full flex-col bg-rail-950 text-rail-300">
      <div className={`flex h-14 shrink-0 items-center ${compact ? 'justify-center' : 'justify-between px-4'}`}>
        <Link href={homePathFor()} className="flex items-center gap-2.5" aria-label="CHECK-ON: início">
          <span className="flex h-9 w-9 items-center justify-center rounded-[9px] bg-signal-500 text-rail-950 shadow-[0_0_0_1px_rgb(0_0_0/0.2)]">
            <ClipboardCheck className="h-5 w-5" strokeWidth={2.4} />
          </span>
          {!compact && <span className="text-[15px] font-extrabold tracking-[0.06em] text-rail-50">CHECK-ON</span>}
        </Link>
        {!compact && (
          <button onClick={() => setMobileMenuOpen(false)} className="rounded-lg p-1.5 text-rail-400 hover:bg-rail-800 hover:text-rail-50 lg:hidden" aria-label="Fechar menu">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className={`custom-scrollbar flex-1 overflow-y-auto py-3 ${compact ? 'px-3' : 'px-3'}`} onScroll={() => setTip(null)} aria-label="Menu principal">
        {visibleGroups.map((group, idx) => {
          const hasActive = group.items.some((i) => isActivePath(i.path));
          const closed = !compact && group.collapsible && !hasActive && !setupOpen;
          return (
            <div key={group.title} className={compact ? (idx ? 'mt-2 border-t border-rail-800/80 pt-2' : '') : 'mb-4'}>
              {!compact && (group.collapsible ? (
                <button type="button" onClick={toggleSetup} aria-expanded={!closed} className="mb-1 flex w-full items-center justify-between px-2.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.08em] text-rail-400 hover:text-rail-50">
                  {group.title}
                  <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${closed ? '-rotate-90' : ''}`} />
                </button>
              ) : (
                <p className="mb-1 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-rail-400">{group.title}</p>
              ))}
              {!closed && (
                <div className={compact ? 'flex flex-col items-center gap-1' : 'space-y-0.5'}>
                  {group.items.map((link) => {
                    const Icon = link.icon;
                    const active = isActivePath(link.path);
                    const badge = link.path === '/dashboard/escala' && extraPending > 0 ? extraPending : 0;
                    return (
                      <Link
                        key={link.path}
                        href={link.path}
                        prefetch
                        aria-current={active ? 'page' : undefined}
                        aria-label={compact ? link.name : undefined}
                        onMouseEnter={compact ? showTip(link.name) : undefined}
                        onMouseLeave={compact ? () => setTip(null) : undefined}
                        onFocus={compact ? showTip(link.name) : undefined}
                        onBlur={compact ? () => setTip(null) : undefined}
                        onClick={() => setMobileMenuOpen(false)}
                        className={`relative flex items-center rounded-[10px] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-500 ${
                          compact ? 'h-10 w-10 justify-center' : 'h-10 w-full gap-3 px-2.5'
                        } ${active ? 'bg-rail-800 text-signal-500 shadow-[inset_3px_0_0_rgb(var(--c-signal-500))]' : 'text-rail-400 hover:bg-rail-900 hover:text-rail-50'}`}
                      >
                        <Icon aria-hidden="true" className="h-[19px] w-[19px] shrink-0" />
                        {!compact && <span className={`truncate ${active ? 'text-rail-50' : ''}`}>{link.name}</span>}
                        {badge > 0 && (
                          <span className={`rounded-full bg-signal-500 text-[10.5px] font-bold text-rail-950 ${compact ? 'absolute -right-1 -top-1 min-w-[18px] px-1 text-center leading-[18px]' : 'ml-auto px-2 py-0.5'}`} title="Avisos de trabalho fora da escala para confirmar">{badge}</span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className={`shrink-0 border-t border-rail-800 py-2 ${compact ? 'flex flex-col items-center gap-1 px-3' : 'space-y-0.5 px-3'}`}>
        {[
          { key: 'app', label: 'Baixar o app (APK)', icon: Smartphone, onClick: () => setAppOpen(true) },
          { key: 'sair', label: 'Sair da plataforma', icon: LogOut, onClick: handleLogout, danger: true },
        ].map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={b.onClick}
            aria-label={compact ? b.label : undefined}
            onMouseEnter={compact ? showTip(b.label) : undefined}
            onMouseLeave={compact ? () => setTip(null) : undefined}
            className={`flex items-center rounded-[10px] text-xs font-medium text-rail-400 transition-colors ${b.danger ? 'hover:bg-[#FF8A7E]/10 hover:text-[#FF8A7E]' : 'hover:bg-rail-900 hover:text-rail-50'} ${compact ? 'h-9 w-10 justify-center' : 'h-9 w-full gap-3 px-2.5'}`}
          >
            <b.icon aria-hidden="true" className="h-4 w-4 shrink-0" />
            {!compact && b.label}
          </button>
        ))}
        <button
          type="button"
          onClick={toggleRail}
          aria-label={railOpen ? 'Recolher o menu' : 'Expandir o menu'}
          onMouseEnter={compact ? showTip('Expandir o menu') : undefined}
          onMouseLeave={compact ? () => setTip(null) : undefined}
          className={`hidden items-center rounded-[10px] text-xs font-medium text-rail-400 hover:bg-rail-900 hover:text-rail-50 lg:flex ${compact ? 'h-9 w-10 justify-center' : 'h-9 w-full gap-3 px-2.5'}`}
        >
          {railOpen ? <ChevronsLeft className="h-4 w-4" /> : <ChevronsRight className="h-4 w-4" />}
          {!compact && 'Recolher o menu'}
        </button>
      </div>
    </div>
  );

  // Busca de telas (Ctrl K): todas as telas que o perfil pode abrir, mais "Minha conta".
  const paletteItems = [
    ...visibleGroups.flatMap((g) => g.items.map((i) => ({ ...i, group: groupLabel(g.title) }))),
    { name: 'Minha conta e senha', path: '/dashboard/conta', icon: KeyRound, group: 'Conta' },
  ];

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-slate-100">
      {/* Barra de ícones fixa a partir de 1024 px; expandida mostra os nomes. */}
      <aside className={`sticky top-0 hidden h-screen shrink-0 flex-col lg:flex ${railOpen ? 'w-60' : 'w-16'}`}>
        {renderSidebar(!railOpen)}
      </aside>
      {tip && !railOpen && (
        <div role="tooltip" className="pointer-events-none fixed left-[70px] z-[60] -translate-y-1/2 whitespace-nowrap rounded-md bg-rail-950 px-2.5 py-1.5 text-xs font-semibold text-rail-50 shadow-lg ring-1 ring-rail-700" style={{ top: tip.top }}>
          {tip.label}
        </div>
      )}

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity" onClick={() => setMobileMenuOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label="Menu principal" className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col shadow-2xl">
            {renderSidebar(false)}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3 sm:px-6">
          <Button variant="ghost" size="icon" className="text-slate-600 hover:text-slate-900 lg:hidden" onClick={() => setMobileMenuOpen(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </Button>
          <nav aria-label="Você está em" className="flex min-w-0 items-center text-sm">
            <span className="hidden shrink-0 text-slate-500 sm:inline">{currentGroup ? groupLabel(currentGroup.title) : 'CHECK-ON'}&nbsp;/&nbsp;</span>
            <span className="truncate font-semibold text-slate-900">{currentItem?.name || (pathname === '/dashboard/conta' ? 'Minha conta' : 'Operação')}</span>
          </nav>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="ml-auto hidden h-9 w-72 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-500 hover:border-slate-300 md:flex xl:w-96"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            Ir para uma tela…
            <kbd className="ml-auto rounded border border-slate-200 bg-white px-1.5 font-mono text-[11px] font-semibold text-slate-500">Ctrl K</kbd>
          </button>
          <Button variant="ghost" size="icon" className="ml-auto text-slate-500 md:hidden" onClick={() => setPaletteOpen(true)} aria-label="Ir para uma tela">
            <Search className="h-5 w-5" />
          </Button>

          {user.tenantName && (
            <span className="hidden h-9 max-w-[16rem] items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-800 xl:flex" title="Empresa">
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
              <span className="truncate">{user.tenantName}</span>
            </span>
          )}
          <ThemeToggle />
          <NotificationCenter />

          <div className="relative">
            <button type="button" onClick={() => setUserMenuOpen((o) => !o)} aria-expanded={userMenuOpen} aria-haspopup="menu" className="flex items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-500" aria-label={`Conta de ${user.name}`}>
              <MyAvatar user={user} editable={false} className="h-9 w-9 rounded-full bg-rail-950 text-sm text-rail-50 dark:bg-rail-800" />
            </button>
            {userMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} aria-hidden="true" />
                <div role="menu" className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
                  <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
                    {/* Clicar aqui troca o emoji de perfil (o botão do topo só abre este menu). */}
                    <MyAvatar user={user} className="h-10 w-10 rounded-full bg-rail-950 text-lg text-rail-50 dark:bg-rail-800" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
                      <p className="truncate text-xs text-slate-500">{roleLabel(user.role)}{user.tenantName ? ` · ${user.tenantName}` : ''}</p>
                    </div>
                  </div>
                  <Link role="menuitem" href="/dashboard/conta" className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"><KeyRound className="h-4 w-4 text-slate-500" />Minha conta e senha</Link>
                  {canAccessPath(user.role, '/dashboard/settings') && <Link role="menuitem" href="/dashboard/settings" className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"><Settings className="h-4 w-4 text-slate-500" />Configurações</Link>}
                  <button role="menuitem" type="button" onClick={() => { setUserMenuOpen(false); setAppOpen(true); }} className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"><Smartphone className="h-4 w-4 text-slate-500" />Baixar o app (APK)</button>
                  <button role="menuitem" type="button" onClick={handleLogout} className="flex w-full items-center gap-2.5 border-t border-slate-100 px-4 py-2 text-left text-sm text-rose-700 hover:bg-rose-50"><LogOut className="h-4 w-4" />Sair da plataforma</button>
                </div>
              </>
            )}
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

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:px-8 lg:py-7">
          <div className="mx-auto w-full max-w-[1400px]">
            {!user.impersonating && user.role !== 'SUPER_ADMIN' && <SubscriptionBanner />}
            {children}
          </div>
          <FeedbackHost />
        </main>
      </div>
      {paletteOpen && <CommandPalette items={paletteItems} onClose={() => setPaletteOpen(false)} onGo={(path) => { setPaletteOpen(false); router.push(path); }} />}
      {appOpen && <AppDownloadDialog onClose={() => setAppOpen(false)} />}
    </div>
  );
}

/** Ctrl K: digita parte do nome e Enter abre a tela (setas escolhem). */
function CommandPalette({ items, onClose, onGo }: { items: { name: string; path: string; icon: typeof Building2; group: string }[]; onClose: () => void; onGo: (path: string) => void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = norm(query.trim());
  const shown = q ? items.filter((i) => norm(`${i.name} ${i.group}`).includes(q)) : items;
  const pick = Math.min(index, Math.max(0, shown.length - 1));
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/40 px-4 pt-[12vh] backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Ir para uma tela" className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4">
          <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, shown.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
              if (e.key === 'Enter' && shown[pick]) onGo(shown[pick].path);
            }}
            placeholder="Ir para… (ex.: veículos, escala, NC)"
            aria-label="Nome da tela"
            className="h-12 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
          />
          <kbd className="rounded border border-slate-200 px-1.5 font-mono text-[11px] text-slate-500">Esc</kbd>
        </div>
        <ul className="max-h-[52vh] overflow-y-auto py-1" role="listbox">
          {!shown.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Nenhuma tela com esse nome.</li>}
          {shown.map((i, n) => (
            <li key={i.path} role="option" aria-selected={n === pick}>
              <button type="button" onMouseEnter={() => setIndex(n)} onClick={() => onGo(i.path)} className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm ${n === pick ? 'bg-slate-100 text-slate-950' : 'text-slate-700'}`}>
                <i.icon className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span className="font-medium">{i.name}</span>
                <span className="text-xs text-slate-400">{i.group}</span>
                {n === pick && <CornerDownLeft className="ml-auto h-3.5 w-3.5 text-slate-400" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
