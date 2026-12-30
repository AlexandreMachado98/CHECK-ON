'use client';

import { confirmAction } from '@/components/feedback';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface Values { breathEnabled?: boolean; breathLimit?: number; breathValidHours?: number; breathBlockRoute?: boolean }

const LIMITS = [
  { value: '0', label: '0,00 mg/L (tolerância zero)' },
  { value: '0.02', label: '0,02 mg/L' },
  { value: '0.04', label: '0,04 mg/L' },
];
const HOURS = ['6', '8', '10', '12', '16', '24'];
const limitLabel = (v: string) => LIMITS.find((l) => l.value === v)?.label ?? `${v.replace('.', ',')} mg/L`;

function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: () => void }) {
  return (
    <label className="relative inline-flex items-center cursor-pointer shrink-0">
      <input type="checkbox" className="sr-only peer" aria-label={label} checked={checked} disabled={disabled} onChange={onChange} />
      <div className="w-11 h-6 bg-slate-200 rounded-full peer peer-disabled:opacity-50 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
    </label>
  );
}

/** Preferências do bafômetro no início do turno: ligar, limite, validade e bloqueio da rota. */
export function BreathSettings({ company, disabled, save }: { company: Values; disabled: boolean; save: (values: Values, message: string) => unknown }) {
  const enabled = company.breathEnabled ?? false;
  const block = company.breathBlockRoute ?? false;
  const limit = String(company.breathLimit ?? 0);
  const hours = String(company.breathValidHours ?? 12);

  async function toggle() {
    if (enabled && !(await confirmAction({ message: 'Desligar o bafômetro? O app deixa de pedir o teste. Os registros já feitos continuam no portal.', title: 'Desligar o bafômetro', confirmLabel: 'Desligar', danger: true }))) return;
    save({ breathEnabled: !enabled }, enabled ? 'Bafômetro desligado.' : 'Bafômetro ligado. Cadastre os aparelhos na tela Bafômetro.');
  }

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-medium text-slate-800">Bafômetro no início do turno</p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Ligado: o app pede o teste antes do checklist e da rota. Quem ficar acima do limite não consegue iniciar a rota até o gestor liberar ou um novo teste ser aprovado.
          </p>
        </div>
        <Toggle label="Bafômetro no início do turno" checked={enabled} disabled={disabled} onChange={toggle} />
      </div>
      {enabled && (
        <div className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="breath-limit" className="text-sm font-medium text-slate-800">Limite aceito</label>
            <Select value={limit} disabled={disabled} onValueChange={(v) => v && v !== limit && save({ breathLimit: Number(v) }, 'Limite do bafômetro atualizado.')}>
              <SelectTrigger id="breath-limit" className="w-full"><SelectValue>{limitLabel}</SelectValue></SelectTrigger>
              <SelectContent>{LIMITS.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="breath-hours" className="text-sm font-medium text-slate-800">O teste vale por</label>
            <Select value={hours} disabled={disabled} onValueChange={(v) => v && v !== hours && save({ breathValidHours: Number(v) }, 'Validade do teste atualizada.')}>
              <SelectTrigger id="breath-hours" className="w-full"><SelectValue>{(v: string) => `${v} horas`}</SelectValue></SelectTrigger>
              <SelectContent>{HOURS.map((h) => <SelectItem key={h} value={h}>{h} horas</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="flex items-start justify-between gap-4 sm:col-span-2">
            <div>
              <p className="text-sm font-medium text-slate-800">Bloquear a rota sem teste</p>
              <p className="mt-1 max-w-md text-xs text-slate-500">Desligado: o app só avisa que falta o teste. Comece assim e ligue quando a equipe já estiver acostumada.</p>
            </div>
            <Toggle label="Bloquear a rota sem teste" checked={block} disabled={disabled} onChange={() => save({ breathBlockRoute: !block }, block ? 'Sem teste, o app só avisa.' : 'Sem teste, o app não deixa iniciar a rota.')} />
          </div>
        </div>
      )}
    </div>
  );
}
