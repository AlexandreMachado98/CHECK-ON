'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { CheckCircle2, Circle, ArrowRight, Smartphone, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { DashboardSummary } from '@/lib/types';
import { useStoredUser } from '@/lib/use-stored-user';

/** Módulos opcionais (bafômetro, manutenção…): a empresa pode esconder o cartão depois da implantação, neste navegador. */
const hiddenKey = (tenantId?: string) => `checkon.firstSteps.hidden.${tenantId ?? 'empresa'}`;
const hiddenListeners = new Set<() => void>();
function subscribeHidden(listener: () => void) {
  hiddenListeners.add(listener);
  return () => { hiddenListeners.delete(listener); };
}
function readHidden(key: string) {
  try { return window.localStorage.getItem(key) === '1'; } catch { return false; }
}
function hide(key: string) {
  try { window.localStorage.setItem(key, '1'); } catch { /* navegador sem armazenamento: só some até recarregar */ }
  hiddenListeners.forEach((listener) => listener());
}

type Step = { done: boolean; title: string; hint: string; href?: string; action?: string; extra?: boolean };

/** Passos da implantação, na ordem em que um cliente novo precisa fazer. */
export function firstSteps(summary: DashboardSummary): Step[] {
  const setup = summary.setup;
  return [
    { done: summary.activeFleets > 0, title: 'Criar as frotas', hint: 'Agrupe os veículos por base, contrato ou tipo. Muitas frotas? Importe uma planilha com frotas e contratos.', href: '/dashboard/fleets', action: 'Criar frota' },
    { done: summary.activeVehicles > 0, title: 'Cadastrar os veículos', hint: 'Placa e prefixo, um a um ou por planilha; cada veículo ganha um QR Code para a inspeção.', href: '/dashboard/vehicles', action: 'Cadastrar veículos' },
    { done: !!setup?.hasTemplate, title: 'Montar o checklist', hint: 'Os itens que o motorista vai conferir, com os críticos que bloqueiam o veículo.', href: '/dashboard/templates', action: 'Criar modelo' },
    { done: !!setup?.hasAppAccess, title: 'Cadastrar os motoristas e liberar o aplicativo', hint: 'Cada um entra no app com o código da empresa e a matrícula.', href: '/dashboard/employees', action: 'Cadastrar colaborador' },
    { done: !!setup?.hasInspection, title: 'Fazer a primeira inspeção', hint: 'No celular do motorista: instalar o app, entrar, escolher o veículo na lista e fazer o checklist.' },
    // Módulos para ativar depois da implantação (servidor antigo não informa: não aparecem).
    ...(setup && 'hasMaintenancePlan' in setup
      ? [{ done: !!setup.hasMaintenancePlan, title: 'Cadastrar os planos de manutenção', hint: 'Revisões a cada tantos km (ou dias): o portal avisa os veículos perto de vencer, com o km das inspeções.', href: '/dashboard/maintenance', action: 'Criar plano', extra: true }]
      : []),
    ...(setup && 'hasPassengerQr' in setup
      ? [{ done: !!setup.hasPassengerQr, title: 'Colar o QR Code nos veículos', hint: 'Um QR por veículo: o passageiro vê o motorista, a rota e o checklist do dia, avalia a direção e envia sugestões.', href: '/dashboard/vehicles', action: 'Imprimir QR', extra: true }]
      : []),
    ...(setup && 'hasElectromechanical' in setup
      ? [{ done: !!setup.hasElectromechanical, title: 'Registrar a 1ª inspeção eletromecânica', hint: 'Validade do laudo de cada veículo: vencida, o veículo é bloqueado sozinho até o laudo novo (ou liberação provisória).', href: '/dashboard/vehicles', action: 'Registrar inspeção', extra: true }]
      : []),
    ...(setup && 'breathEnabled' in setup
      ? [setup.breathEnabled
        ? { done: !!setup.hasBreathDevice, title: 'Cadastrar os aparelhos de bafômetro', hint: 'O bafômetro está ligado: o motorista escolhe o aparelho ao registrar o teste no app, antes do checklist.', href: '/dashboard/bafometro', action: 'Cadastrar aparelho', extra: true }
        : { done: false, title: 'Ligar o bafômetro do início do turno', hint: 'O motorista registra o teste no app antes do checklist; acima do limite, o checklist e a rota ficam travados até o gestor decidir.', href: '/dashboard/settings?aba=preferencias', action: 'Ligar bafômetro', extra: true }]
      : []),
  ];
}

/**
 * Cartão de implantação no painel: aparece para quem pode cadastrar enquanto falta algum passo
 * (empresa nova), mostra o próximo a fazer e some sozinho quando a primeira inspeção chega.
 */
export function FirstSteps({ summary }: { summary: DashboardSummary }) {
  const key = hiddenKey(useStoredUser()?.tenantId);
  const hidden = useSyncExternalStore(subscribeHidden, () => readHidden(key), () => false);
  const steps = firstSteps(summary);
  const doneCount = steps.filter((s) => s.done).length;
  // Implantação feita (só faltam módulos opcionais): dá para esconder.
  const setupDone = steps.every((s) => s.done || s.extra);
  if (doneCount === steps.length || (setupDone && hidden)) return null;
  const next = steps.findIndex((s) => !s.done);

  return (
    <Card className="mb-6 border-emerald-200 bg-emerald-50/40 shadow-sm">
      <CardContent className="p-4 sm:p-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="text-base font-semibold text-slate-900">Primeiros passos</h2>
          <div className="flex items-center gap-3">
            <p className="text-sm text-slate-600">{doneCount} de {steps.length} concluídos</p>
            {setupDone && (
              <button type="button" onClick={() => hide(key)} className="inline-flex items-center rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-emerald-100 hover:text-slate-900">
                <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Ocultar
              </button>
            )}
          </div>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-emerald-100" aria-hidden="true">
          <div className="h-full rounded-full bg-brand-600" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
        <ol className="mt-4 space-y-3">
          {steps.map((step, i) => (
            <li key={step.title} className={`flex items-start gap-3 ${step.extra && !steps[i - 1]?.extra ? 'border-t border-emerald-100 pt-3' : ''}`}>
              {step.done ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-label="Concluído" />
              ) : step.href ? (
                <Circle className={`mt-0.5 h-5 w-5 shrink-0 ${i === next ? 'text-brand-700' : 'text-slate-400'}`} aria-label="A fazer" />
              ) : (
                <Smartphone className={`mt-0.5 h-5 w-5 shrink-0 ${i === next ? 'text-brand-700' : 'text-slate-400'}`} aria-label="A fazer" />
              )}
              <div className="min-w-0 flex-1">
                {step.extra && !steps[i - 1]?.extra && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-brand-800">Módulos para ativar quando quiser</p>}
                <p className={`text-sm font-medium ${step.done ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{step.title}</p>
                {!step.done && <p className="text-xs text-slate-600">{step.hint}</p>}
              </div>
              {!step.done && i === next && step.href && (
                <Link
                  href={step.href}
                  className="inline-flex shrink-0 items-center rounded-md bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                >
                  {step.action}
                  <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
