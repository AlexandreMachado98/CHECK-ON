'use client';

import { DriverRatingLine, useDriverAverages } from '@/components/driver-rating';
import { ChangeEvent, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { matchesSearch } from '@/lib/search';
import api from '@/lib/api';
import { UnitBadges, UnitMultiPicker, unitIdsOf, useUnits } from '@/components/unit-picker';
import { apiErrorMessage, type AccessCredentials, type Employee, type EmployeeTraining, type Unit } from '@/lib/types';
import { AccessBadge, CreateAccessDialog, CredentialsDialog, resetAccessPassword, toggleAccess } from '@/components/employee-access';
import { canManage } from '@/lib/roles';
import { getStoredUser } from '@/lib/session';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Avatar, AvatarPicker } from '@/components/avatar';
import { notify, confirmAction } from '@/components/feedback';
import { JobFunctionsDialog, useJobFunctions } from '@/components/job-functions';
import { AppDownloadDialog } from '@/components/app-download';
import { BadgesPrint, openBadgesWindow, type BadgeCard } from '@/components/badge-print';
import { EmployeeImportDialog } from '@/components/employee-import';
import {
  Activity, AlertTriangle, BriefcaseBusiness, Building2, CalendarDays, Check, CheckCircle2,
  Clock3, Copy, Edit2, ExternalLink, GraduationCap, Hash, KeyRound, Plus, QrCode, RotateCcw, Search,
  ShieldCheck, ShieldOff, Trash2, Users,
FileUp,
} from 'lucide-react';
import { useAppOrigin, useStoredUser } from '@/lib/use-stored-user';
import { ActionMenu, KpiStrip } from '@/components/ops';
import { ErrorState } from '@/components/page-states';


const ROLE_COLOR: Record<string, string> = {
  MOTORISTA: 'bg-blue-50 text-blue-700 border-blue-200',
  TECNICO: 'bg-amber-50 text-amber-700 border-amber-200',
  OPERADOR: 'bg-purple-50 text-purple-700 border-purple-200',
  SUPERVISOR: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const today = () => new Date().toISOString().slice(0, 10);
const dateInput = (value?: string | null) => value ? value.slice(0, 10) : '';

function displayDate(value?: string | null) {
  if (!value) return 'Não informado';
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return 'Não informado';
  return new Intl.DateTimeFormat('pt-BR').format(new Date(year, month - 1, day));
}

interface TrainingFormData {
  name: string;
  completedAt: string;
  expiresAt: string;
  /** Validade indeterminada (a lei não exige renovação). */
  noExpiry: boolean;
}

interface EmployeeFormData {
  name: string;
  matricula: string;
  jobTitle: string;
  admissionDate: string;
  departmentName: string;
  phone: string;
  supervisorId: string;
  companyIntegrationDate: string;
  companyIntegrationExpiresAt: string;
  clientIntegrationDate: string;
  clientIntegrationExpiresAt: string;
  cnhNumber: string;
  cnhCategory: string;
  cnhExpiresAt: string;
  trainings: TrainingFormData[];
  avatar: string | null;
  /** Contratos (o motorista vê os veículos deles no aplicativo). */
  unitIds: string[];
}

const EMPTY_FORM: EmployeeFormData = {
  name: '',
  matricula: '',
  jobTitle: 'MOTORISTA',
  admissionDate: today(),
  departmentName: '',
  phone: '',
  supervisorId: '',
  companyIntegrationDate: '',
  companyIntegrationExpiresAt: '',
  clientIntegrationDate: '',
  clientIntegrationExpiresAt: '',
  cnhNumber: '',
  cnhCategory: '',
  cnhExpiresAt: '',
  trainings: [],
  avatar: null,
  unitIds: [],
};

function EmployeeForm({
  initial = EMPTY_FORM,
  supervisors,
  currentEmployeeId,
  onSubmit,
  onCancel,
  submitting,
  mode,
  units = [],
  functions,
  onDirtyChange,
}: {
  initial?: EmployeeFormData;
  /** Funções para escolher (as fixas e as cadastradas). */
  functions: { value: string; label: string }[];
  /** Contratos para escolher; vazio quando a empresa tem um contrato só (nada a escolher). */
  units?: Unit[];
  supervisors: Employee[];
  currentEmployeeId?: string;
  onSubmit: (data: EmployeeFormData) => Promise<void>;
  onCancel: () => void;
  submitting: boolean;
  mode: 'create' | 'edit';
  /** Avisa a janela se há dados digitados ainda não salvos (para perguntar antes de fechar). */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState<EmployeeFormData>(initial);
  const [pickEmoji, setPickEmoji] = useState(false);

  // Cadastro novo numa empresa com um contrato só: ele já vem marcado (ajuste na própria
  // renderização, quando os contratos chegam; não precisa de efeito).
  if (mode === 'create' && units.length === 1 && form.unitIds.length === 0) {
    setForm((current) => ({ ...current, unitIds: [units[0].id] }));
  }

  // Mudou alguma coisa em relação ao que abriu? Cadastro com um contrato só já vem com ele marcado: isso não conta.
  const ignoreUnits = mode === 'create' && units.length === 1;
  const snapshot = (data: EmployeeFormData) => JSON.stringify({ ...data, unitIds: ignoreUnits ? [] : data.unitIds });
  const dirty = snapshot(form) !== snapshot(initial);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  // Prévia da foto escolhida; o endereço temporário é liberado quando a foto muda ou a tela fecha.

  function setText(field: keyof EmployeeFormData) {
    return (event: ChangeEvent<HTMLInputElement>) =>
      setForm((current) => ({ ...current, [field]: event.target.value }));
  }

  function setTraining<K extends keyof TrainingFormData>(index: number, field: K, value: TrainingFormData[K]) {
    setForm((current) => ({
      ...current,
      trainings: current.trainings.map((training, itemIndex) =>
        itemIndex === index ? { ...training, [field]: value } : training,
      ),
    }));
  }

  return (
    <form onSubmit={async (event) => { event.preventDefault(); await onSubmit(form); }} className="space-y-6 pt-2">
      <section className="grid gap-5 sm:grid-cols-[128px_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-3">
          <Avatar emoji={form.avatar} name={form.name} className="h-28 w-28 rounded-2xl text-6xl" />
          <button type="button" onClick={() => setPickEmoji((open) => !open)} aria-expanded={pickEmoji} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
            {form.avatar ? 'Trocar emoji' : 'Escolher emoji'}
          </button>
          <span className="text-center text-[11px] leading-4 text-slate-500">O motorista também pode trocar no app</span>
        </div>
        {pickEmoji && (
          <div className="sm:col-span-2 sm:order-last">
            <AvatarPicker value={form.avatar} name={form.name} onChange={(avatar) => { setForm((current) => ({ ...current, avatar })); setPickEmoji(false); }} />
          </div>
        )}

        <div className="grid content-start gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="employee-name">Nome completo *</Label>
            <Input id="employee-name" value={form.name} onChange={setText('name')} required maxLength={120} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="employee-matricula" className="flex items-center gap-1.5">
              <Hash className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" /> Matrícula *
            </Label>
            <Input id="employee-matricula" value={form.matricula} onChange={setText('matricula')} required maxLength={40} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="employee-role">Função / cargo *</Label>
            <Select value={form.jobTitle} onValueChange={(value) => setForm((current) => ({ ...current, jobTitle: value || '' }))}>
              <SelectTrigger id="employee-role"><SelectValue placeholder="Selecione a função" /></SelectTrigger>
              <SelectContent>
                {functions.map((role) => <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="employee-admission">Data de admissão *</Label>
            <Input id="employee-admission" type="date" value={form.admissionDate} onChange={setText('admissionDate')} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="employee-department">Setor</Label>
            <Input id="employee-department" value={form.departmentName} onChange={setText('departmentName')} maxLength={100} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="employee-phone">Telefone (opcional)</Label>
            <Input id="employee-phone" type="tel" inputMode="tel" placeholder="(67) 99999-9999" value={form.phone} onChange={setText('phone')} maxLength={20} />
            <p className="text-xs text-slate-500">Com DDD. O supervisor liga ou chama no WhatsApp pelo app.</p>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="employee-supervisor">Supervisor responsável</Label>
            <Select
              value={form.supervisorId || 'NONE'}
              onValueChange={(value) => setForm((current) => ({ ...current, supervisorId: value === 'NONE' ? '' : value || '' }))}
            >
              <SelectTrigger id="employee-supervisor"><SelectValue placeholder="Selecione um supervisor" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">Sem supervisor vinculado</SelectItem>
                {supervisors
                  .filter((employee) => employee.isActive && employee.id !== currentEmployeeId)
                  .map((employee) => <SelectItem key={employee.id} value={employee.id}>{employee.name} · {employee.jobTitle || 'Colaborador'}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {units.length > 0 && (
            <div className="sm:col-span-2">
              <UnitMultiPicker
                idPrefix="employee-unit"
                units={units}
                value={form.unitIds}
                onChange={(unitIds) => setForm((current) => ({ ...current, unitIds }))}
                help="No aplicativo, o motorista só vê os veículos e checklists dos contratos marcados."
              />
            </div>
          )}
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
            <Building2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Integrações obrigatórias</h3>
            <p className="text-xs leading-5 text-slate-500">Registre a realização e a validade para acompanhar vencimentos.</p>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Integração da empresa</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="company-integration-date" className="text-xs">Realizada em</Label>
                <Input id="company-integration-date" type="date" value={form.companyIntegrationDate} onChange={setText('companyIntegrationDate')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="company-integration-expiry" className="text-xs">Válida até</Label>
                <Input id="company-integration-expiry" type="date" value={form.companyIntegrationExpiresAt} onChange={setText('companyIntegrationExpiresAt')} />
              </div>
            </div>
          </div>
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Integração do cliente</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="client-integration-date" className="text-xs">Realizada em</Label>
                <Input id="client-integration-date" type="date" value={form.clientIntegrationDate} onChange={setText('clientIntegrationDate')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-integration-expiry" className="text-xs">Válida até</Label>
                <Input id="client-integration-expiry" type="date" value={form.clientIntegrationExpiresAt} onChange={setText('clientIntegrationExpiresAt')} />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">CNH</h3>
          <p className="text-xs leading-5 text-slate-500">Com a validade, o painel de vencimentos e o app do motorista avisam antes de vencer.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="cnh-number" className="text-xs">Número</Label>
            <Input id="cnh-number" inputMode="numeric" value={form.cnhNumber} maxLength={20} onChange={(e) => setForm((f) => ({ ...f, cnhNumber: e.target.value.replace(/\D/g, '') }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cnh-category" className="text-xs">Categoria</Label>
            <select
              id="cnh-category"
              value={form.cnhCategory}
              onChange={(e) => setForm((f) => ({ ...f, cnhCategory: e.target.value }))}
              className="h-9 w-full rounded-md border border-input bg-white px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Não informada</option>
              {['A', 'B', 'AB', 'C', 'D', 'E', 'AC', 'AD', 'AE', 'ACC'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cnh-expiry" className="text-xs">Válida até</Label>
            <Input id="cnh-expiry" type="date" value={form.cnhExpiresAt} onChange={setText('cnhExpiresAt')} />
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Treinamentos</h3>
              <p className="text-xs text-slate-500">Inclua certificados e validade quando houver.</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setForm((current) => ({
              ...current,
              trainings: [...current.trainings, { name: '', completedAt: today(), expiresAt: '', noExpiry: false }],
            }))}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Adicionar treinamento
          </Button>
        </div>
        {form.trainings.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">
            Nenhum treinamento cadastrado.
          </div>
        ) : (
          <div className="space-y-3">
            {form.trainings.map((training, index) => (
              <div key={index} className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[minmax(0,1.5fr)_1fr_1fr_auto] sm:items-end">
                <div className="space-y-1.5">
                  <Label htmlFor={`training-name-${index}`} className="text-xs">Treinamento *</Label>
                  <Input id={`training-name-${index}`} value={training.name} maxLength={120} onChange={(event) => setTraining(index, 'name', event.target.value)} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`training-date-${index}`} className="text-xs">Realizado em *</Label>
                  <Input id={`training-date-${index}`} type="date" value={training.completedAt} onChange={(event) => setTraining(index, 'completedAt', event.target.value)} required />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`training-expiry-${index}`} className="text-xs">Válido até</Label>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600" title="Validade indeterminada: o certificado não vence">
                      <input type="checkbox" checked={training.noExpiry} onChange={(event) => setTraining(index, 'noExpiry', event.target.checked)} className="h-3.5 w-3.5 accent-brand-600" />
                      Indeterminada
                    </label>
                  </div>
                  {training.noExpiry ? (
                    <p className="flex h-8 items-center rounded-lg border border-dashed border-slate-300 px-2.5 text-sm text-slate-500">Sem vencimento</p>
                  ) : (
                    <Input id={`training-expiry-${index}`} type="date" value={training.expiresAt} onChange={(event) => setTraining(index, 'expiresAt', event.target.value)} />
                  )}
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remover treinamento ${training.name || index + 1}`} onClick={() => setForm((current) => ({ ...current, trainings: current.trainings.filter((_, itemIndex) => itemIndex !== index) }))}>
                  <Trash2 className="h-4 w-4 text-rose-600" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
        <Button type="submit" disabled={submitting || !form.name.trim() || !form.matricula.trim() || !form.jobTitle || !form.admissionDate}>
          {submitting ? 'Salvando cadastro…' : mode === 'create' ? 'Cadastrar e gerar crachá' : 'Salvar alterações'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function integrationStatus(expiry?: string | null, noExpiry = false) {
  if (noExpiry) return { label: 'Sem vencimento', className: 'bg-emerald-100 text-emerald-700' };
  if (!expiry) return { label: 'Validade não informada', className: 'bg-slate-100 text-slate-600' };
  const expiryDate = expiry.slice(0, 10);
  const now = today();
  if (expiryDate < now) return { label: 'Vencida', className: 'bg-rose-100 text-rose-700' };
  const daysLeft = Math.ceil((new Date(`${expiryDate}T00:00:00`).getTime() - new Date(`${now}T00:00:00`).getTime()) / 86400000);
  if (daysLeft <= 30) return { label: 'Vence em breve', className: 'bg-amber-100 text-amber-700' };
  return { label: 'Em dia', className: 'bg-emerald-100 text-emerald-700' };
}

function IntegrationLine({ title, doneAt, expiresAt }: { title: string; doneAt?: string | null; expiresAt?: string | null }) {
  const status = integrationStatus(expiresAt);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-100 py-2.5 first:border-0 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-700">{title}</p>
        <p className="mt-0.5 text-[11px] text-slate-500">Realizada: {displayDate(doneAt)} · Válida até: {displayDate(expiresAt)}</p>
      </div>
      <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${status.className}`}>{status.label}</span>
    </div>
  );
}

function BadgeDialog({
  employee,
  onClose,
  onEmployeeUpdate,
  canRotate = true,
}: {
  employee: Employee;
  onClose: () => void;
  onEmployeeUpdate: (employee: Employee) => void;
  canRotate?: boolean;
}) {
  const origin = useAppOrigin();
  const [token, setToken] = useState(employee.badgeToken || '');
  const [working, setWorking] = useState(false);
  const [copied, setCopied] = useState(false);
  const publicUrl = useMemo(
    () => token && origin ? `${origin.replace(/\/$/, '')}/badge/${token}` : '',
    [origin, token],
  );

  async function rotateToken() {
    if (token && !(await confirmAction({ message: 'O QR atual deixará de funcionar. Gerar um novo crachá?', title: 'Gerar novo crachá', confirmLabel: 'Gerar novo crachá' }))) return;
    try {
      setWorking(true);
      const response = await api.post<{ id: string; badgeToken: string }>(`/employees/${employee.id}/badge/rotate-token`);
      setToken(response.data.badgeToken);
      onEmployeeUpdate({ ...employee, badgeToken: response.data.badgeToken });
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível gerar o QR do crachá.'));
    } finally {
      setWorking(false);
    }
  }

  async function copyLink() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      notify(apiErrorMessage(error, 'O navegador não permitiu copiar o link. Você pode copiá-lo pela barra de endereço após abrir o crachá.'));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-none max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Crachá virtual</DialogTitle>
          <DialogDescription>Identificação CHECK-ON com consulta pública pelo QR Code.</DialogDescription>
        </DialogHeader>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-brand-950 px-5 py-5 text-white sm:px-7">
            <div className="absolute -right-10 -top-16 h-44 w-44 rounded-full border border-white/10" />
            <div className="absolute -right-4 -top-10 h-32 w-32 rounded-full border border-white/10" />
            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-lg shadow-emerald-950/30">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-extrabold tracking-wide">CHECK-ON</p>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-200">Identificação operacional</p>
                </div>
              </div>
              <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${employee.isActive ? 'border-emerald-300/30 bg-emerald-300/10 text-emerald-200' : 'border-rose-300/30 bg-rose-300/10 text-rose-200'}`}>
                {employee.isActive ? 'Ativo' : 'Inativo'}
              </span>
            </div>
            <div className="relative mt-5 h-1 w-full rounded-full bg-white/10">
              <div className="h-full w-1/3 rounded-full bg-brand-400" />
            </div>
          </div>

          <div className="grid gap-5 p-5 sm:grid-cols-[minmax(0,1fr)_168px] sm:p-7">
            <div className="flex min-w-0 gap-4">
              <Avatar emoji={employee.avatar} name={employee.name} className="h-28 w-24 border border-slate-200 text-5xl sm:h-32 sm:w-28" />
              <div className="min-w-0">
                <p className="break-words text-lg font-bold leading-tight text-slate-950 sm:text-xl">{employee.name}</p>
                <p className="mt-1 break-words text-sm font-medium text-brand-700">{employee.jobTitle || 'Função não informada'}</p>
                <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Matrícula</p>
                <p className="font-mono text-sm font-semibold text-slate-800">{employee.matricula || 'Não informada'}</p>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              {token ? (
                <QRCodeSVG value={publicUrl || `/badge/${token}`} size={132} level="M" includeMargin aria-label="QR Code para verificar o crachá" />
              ) : (
                <div className="flex h-[132px] w-[132px] items-center justify-center rounded bg-white text-slate-500">
                  <QrCode className="h-10 w-10" aria-hidden="true" />
                </div>
              )}
              <p className="mt-2 text-[10px] font-semibold text-slate-600">Escaneie para verificar</p>
              <p className="mt-0.5 text-[10px] text-slate-500">Link individual e revogável</p>
            </div>
          </div>

          <div className="grid gap-x-6 gap-y-4 border-t border-slate-100 bg-white px-5 py-5 sm:grid-cols-2 sm:px-7">
            <InfoCell icon={<CalendarDays />} label="Admissão" value={displayDate(employee.admissionDate)} />
            <InfoCell icon={<Building2 />} label="Setor" value={employee.departmentName || 'Não informado'} />
            <InfoCell icon={<BriefcaseBusiness />} label="Supervisor responsável" value={employee.supervisor?.name || 'Não informado'} />
            <InfoCell icon={<Building2 />} label="Empresa" value={employee.tenant?.name || 'CHECK-ON'} />
          </div>
        </div>

        <section className="rounded-xl border border-slate-200 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Building2 className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900">Integrações</h3>
          </div>
          <IntegrationLine title="Integração da empresa" doneAt={employee.companyIntegrationDate} expiresAt={employee.companyIntegrationExpiresAt} />
          <IntegrationLine title="Integração do cliente" doneAt={employee.clientIntegrationDate} expiresAt={employee.clientIntegrationExpiresAt} />
        </section>

        <section className="rounded-xl border border-slate-200 p-4">
          <div className="mb-3 flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900">Treinamentos</h3>
          </div>
          {!employee.trainings?.length ? (
            <p className="text-xs text-slate-500">Nenhum treinamento cadastrado.</p>
          ) : (
            <div className="space-y-2">
              {employee.trainings.map((training) => {
                const status = integrationStatus(training.expiresAt, training.noExpiry);
                return (
                  <div key={training.id || `${training.name}-${training.completedAt}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="break-words text-xs font-semibold text-slate-800">{training.name}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">Realizado em {displayDate(training.completedAt)} · {training.noExpiry ? 'Validade indeterminada' : `Válido até ${displayDate(training.expiresAt)}`}</p>
                    </div>
                    <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${status.className}`}>{status.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
          <div className="flex flex-col gap-2 sm:flex-row">
            {token && (
              <>
                <Button type="button" variant="outline" onClick={copyLink}>
                  {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                  {copied ? 'Link copiado' : 'Copiar link'}
                </Button>
                <Button type="button" variant="outline" onClick={() => window.open(publicUrl, '_blank', 'noopener,noreferrer')}>
                  <ExternalLink className="mr-2 h-4 w-4" /> Abrir página pública
                </Button>
              </>
            )}
            {canRotate && <Button type="button" onClick={rotateToken} disabled={working}>
              <QrCode className="mr-2 h-4 w-4" />
              {working ? 'Gerando…' : token ? 'Revogar e gerar QR' : 'Gerar QR do crachá'}
            </Button>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InfoCell({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-0.5 text-slate-500 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-0.5 break-words text-xs font-medium text-slate-700">{value}</p>
      </div>
    </div>
  );
}

function buildPayload(data: EmployeeFormData, withUnits: boolean) {
  return {
    // Só manda os contratos quando a empresa tem mais de uma (com um só, a API usa ele).
    ...(withUnits ? { unitIds: data.unitIds } : {}),
    name: data.name.trim(),
    matricula: data.matricula.trim(),
    jobTitle: data.jobTitle,
    admissionDate: data.admissionDate,
    departmentName: data.departmentName.trim() || null,
    phone: data.phone.replace(/\D/g, '') || null,
    supervisorId: data.supervisorId || null,
    companyIntegrationDate: data.companyIntegrationDate || null,
    companyIntegrationExpiresAt: data.companyIntegrationExpiresAt || null,
    clientIntegrationDate: data.clientIntegrationDate || null,
    clientIntegrationExpiresAt: data.clientIntegrationExpiresAt || null,
    cnhNumber: data.cnhNumber.replace(/\D/g, '') || null,
    cnhCategory: data.cnhCategory || null,
    avatar: data.avatar,
    cnhExpiresAt: data.cnhExpiresAt || null,
    trainings: data.trainings
      .filter((training) => training.name.trim())
      .map((training) => ({
        name: training.name.trim(),
        completedAt: training.completedAt,
        noExpiry: training.noExpiry,
        expiresAt: training.noExpiry ? null : training.expiresAt || null,
      })),
  };
}

// useSearchParams (?busca= vindo de Vencimentos) precisa de Suspense na página pré-renderizada.
export default function EmployeesPage() {
  return (
    <Suspense fallback={null}>
      <Employees />
    </Suspense>
  );
}

function Employees() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const { active: units } = useUnits();
  // Contratos aparecem sempre que a empresa tem alguma (com um só, ele já vem marcado).
  const chooseUnit = units.length > 0;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  // O formulário aberto tem dados digitados e ainda não salvos? Fechar sem salvar pergunta antes (um clique ou Esc sem querer não perde o cadastro).
  const dirtyRef = useRef(false);
  const markDirty = useMemo(() => (dirty: boolean) => { dirtyRef.current = dirty; }, []);
  async function requestClose(close: () => void) {
    if (dirtyRef.current) {
      const discard = await confirmAction({
        title: 'Descartar o que foi digitado?',
        message: 'Os dados deste formulário ainda não foram salvos. Se fechar agora, eles serão perdidos.',
        confirmLabel: 'Descartar',
        danger: true,
      });
      if (!discard) return;
    }
    dirtyRef.current = false;
    close();
  }
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [editTarget, setEditTarget] = useState<Employee | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [badgeTarget, setBadgeTarget] = useState<Employee | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  // Impressão dos crachás em lote: cartões da lista atual e a janela aberta no clique.
  const [badgeBatch, setBadgeBatch] = useState<{ cards: BadgeCard[]; skipped: number; win: Window } | null>(null);
  const urlSearch = useSearchParams().get('busca');
  const [search, setSearch] = useState(urlSearch ?? '');
  const [roleFilter, setRoleFilter] = useState('ALL');
  // Filtro pelos indicadores do topo: sem acesso ao app / inativos.
  const [quick, setQuick] = useState<'ALL' | 'NO_ACCESS' | 'INACTIVE'>('ALL');
  const [accessTarget, setAccessTarget] = useState<Employee | null>(null);
  const [issued, setIssued] = useState<{ name: string; credentials: AccessCredentials } | null>(null);
  // Supervisor consulta: não cadastra, não edita e não cria acessos.
  const manager = canManage(useStoredUser()?.role);
  // Média de estrelas dos passageiros por motorista: só gestor e administrador.
  const ratings = useDriverAverages(manager);
  const { custom: customFunctions, options: functions, reload: reloadFunctions } = useJobFunctions();
  const [functionsOpen, setFunctionsOpen] = useState(false);
  const [appOpen, setAppOpen] = useState(false);

  useEffect(() => {
    void fetchEmployees();
  }, []);

  async function fetchEmployees() {
    try {
      setLoading(true);
      setLoadError('');
      const response = await api.get<Employee[]>('/employees');
      setEmployees(response.data);
    } catch (error) {
      // Aviso no lugar da lista: só o toast deixava "Comece cadastrando sua equipe" na tela.
      setLoadError(apiErrorMessage(error, 'Não foi possível carregar a relação de colaboradores.'));
    } finally {
      setLoading(false);
    }
  }

  /** Com vários contratos, colaborador sem contrato não vê nenhum veículo no app: confirma antes. */
  async function confirmUnits(data: EmployeeFormData): Promise<boolean> {
    if (!chooseUnit || data.unitIds.length > 0) return true;
    return (await confirmAction({ message: 'Nenhum contrato marcado. Sem contrato, o colaborador não vê nenhum veículo no aplicativo. Salvar mesmo assim?', title: 'Colaborador sem contrato', confirmLabel: 'Salvar mesmo assim' }));
  }

  async function handleCreate(data: EmployeeFormData) {
    if (!(await confirmUnits(data))) return;
    let created: Employee | null = null;
    try {
      setCreateSubmitting(true);
      const response = await api.post<Employee>('/employees', buildPayload(data, chooseUnit));
      created = response.data;
      setCreateOpen(false);
      await fetchEmployees();
      // O cadastro não cria o login: sem o acesso, o colaborador não entra no aplicativo.
      notify('Colaborador cadastrado. Para ele entrar no aplicativo, clique em "Criar acesso" na linha dele.', 'success');
    } catch (error) {
      if (created) {
        setCreateOpen(false);
        await fetchEmployees();
        notify('O colaborador foi cadastrado e o crachá gerado, mas a foto não foi enviada. Edite o cadastro para tentar novamente.');
      } else {
        notify(apiErrorMessage(error, 'Não foi possível cadastrar o colaborador. Verifique matrícula e dados obrigatórios.'));
      }
    } finally {
      setCreateSubmitting(false);
    }
  }

  async function handleEdit(data: EmployeeFormData) {
    if (!editTarget) return;
    if (!(await confirmUnits(data))) return;
    let updated: Employee | null = null;
    try {
      setEditSubmitting(true);
      const response = await api.patch<Employee>(`/employees/${editTarget.id}`, buildPayload(data, chooseUnit));
      updated = response.data;
      setEditTarget(null);
      await fetchEmployees();
      if (badgeTarget?.id === editTarget.id) {
        setBadgeTarget({ ...badgeTarget, ...updated });
      }
    } catch (error) {
      if (updated) {
        setEditTarget(null);
        await fetchEmployees();
        notify('Os dados foram salvos, mas a foto não foi enviada. Tente atualizar a foto novamente.');
      } else {
        notify(apiErrorMessage(error, 'Não foi possível atualizar o colaborador.'));
      }
    } finally {
      setEditSubmitting(false);
    }
  }

  async function handleDelete(employee: Employee) {
    const ok = await confirmAction({
      title: `Excluir ${employee.name}?`,
      message: 'O cadastro, o acesso ao aplicativo e a foto do crachá são apagados e o QR do crachá deixa de funcionar. Quem já tem inspeção ou viagem registrada não pode ser excluído: inative em vez disso. Não tem como desfazer.',
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/employees/${employee.id}`);
      notify('Colaborador excluído.', 'success');
      await fetchEmployees();
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível excluir o colaborador.'));
    }
  }

  async function handleToggleActive(employee: Employee) {
    const action = employee.isActive ? 'inativar' : 'reativar';
    const consequence = employee.isActive
      ? 'A página pública do crachá ficará indisponível enquanto estiver inativo.'
      : 'A página pública do crachá volta a funcionar.';
    if (!(await confirmAction({ message: `Deseja ${action} ${employee.name}? ${consequence}`, title: employee.isActive ? 'Inativar colaborador' : 'Reativar colaborador', confirmLabel: employee.isActive ? 'Inativar' : 'Reativar', danger: employee.isActive }))) return;
    try {
      await api.patch(`/employees/${employee.id}`, { isActive: !employee.isActive });
      await fetchEmployees();
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível alterar a situação do colaborador.'));
    }
  }

  const roleLabelMap = Object.fromEntries(functions.map((role) => [role.value, role.label]));
  const filteredEmployees = employees.filter((employee) => {
    const job = employee.jobTitle || '';
    const found = matchesSearch(search, employee.name, employee.matricula, employee.departmentName);
    const quickOk = quick === 'ALL' || (quick === 'INACTIVE' ? !employee.isActive : employee.isActive && !employee.user);
    return found && quickOk && (roleFilter === 'ALL' || job === roleFilter);
  });
  const activeCount = employees.filter((e) => e.isActive).length;
  const withAccess = employees.filter((e) => e.isActive && e.user?.isActive).length;
  const noAccess = employees.filter((e) => e.isActive && !e.user).length;

  function printBadges() {
    const active = filteredEmployees.filter((e) => e.isActive);
    const origin = (process.env.NEXT_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '');
    const company = getStoredUser()?.tenantName || '';
    const cards: BadgeCard[] = active.filter((e) => e.badgeToken).map((e) => ({
      id: e.id,
      name: e.name,
      role: roleLabelMap[e.jobTitle || ''] || e.jobTitle || 'Função não informada',
      matricula: e.matricula || 'Não informada',
      company: e.tenant?.name || company,
      avatar: e.avatar ?? null,
      url: `${origin}/badge/${e.badgeToken}`,
    }));
    if (!cards.length) { notify('Nenhum colaborador da lista tem crachá gerado ainda.', 'info'); return; }
    const win = openBadgesWindow();
    if (!win) { notify('O navegador bloqueou a janela de impressão. Permita janelas deste site e tente de novo.'); return; }
    setBadgeBatch({ cards, skipped: active.length - cards.length, win });
  }

  const formFromEmployee = (employee: Employee): EmployeeFormData => ({
    ...EMPTY_FORM,
    name: employee.name,
    matricula: employee.matricula || '',
    jobTitle: employee.jobTitle || 'MOTORISTA',
    admissionDate: dateInput(employee.admissionDate) || today(),
    departmentName: employee.departmentName || '',
    phone: employee.phone || '',
    supervisorId: employee.supervisorId || '',
    unitIds: unitIdsOf(employee.units),
    companyIntegrationDate: dateInput(employee.companyIntegrationDate),
    companyIntegrationExpiresAt: dateInput(employee.companyIntegrationExpiresAt),
    clientIntegrationDate: dateInput(employee.clientIntegrationDate),
    clientIntegrationExpiresAt: dateInput(employee.clientIntegrationExpiresAt),
    cnhNumber: employee.cnhNumber || '',
    cnhCategory: employee.cnhCategory || '',
    cnhExpiresAt: dateInput(employee.cnhExpiresAt),
    trainings: (employee.trainings || []).map((training: EmployeeTraining) => ({
      name: training.name,
      completedAt: dateInput(training.completedAt),
      expiresAt: dateInput(training.expiresAt),
      noExpiry: training.noExpiry ?? false,
    })),
    avatar: employee.avatar ?? null,
  });

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900 sm:text-[26px]">Colaboradores</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">Cadastros, treinamentos e crachás digitais com validade conferível por QR.</p>
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
        {/* Ações secundárias num menu só; no topo ficam importar e cadastrar. */}
        <ActionMenu label="Mais ações" items={[
          ...(manager ? [{ label: `Imprimir crachás (${filteredEmployees.filter((e) => e.isActive).length})`, hint: 'Colaboradores ativos da lista, 10 por folha A4', disabled: loading || !filteredEmployees.some((e) => e.isActive), onClick: printBadges }] : []),
          { label: 'Instalar o app', hint: 'QR Code para instalar o aplicativo no celular do motorista', onClick: () => setAppOpen(true) },
          ...(manager ? [{ label: 'Funções', hint: 'Cadastrar e editar as funções dos colaboradores', onClick: () => setFunctionsOpen(true) }] : []),
        ]} />
        {manager && (
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)} title="Cadastrar vários colaboradores de uma vez a partir de uma planilha">
            <FileUp className="mr-2 h-4 w-4" aria-hidden="true" /> Importar planilha
          </Button>
        )}
        {manager && <Dialog open={createOpen} onOpenChange={(open) => { if (open) setCreateOpen(true); else void requestClose(() => setCreateOpen(false)); }}>
          {/* O próprio Trigger vira o botão (antes era um botão dentro de outro). */}
          <DialogTrigger render={<Button size="sm" />}>
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Cadastrar colaborador
            </DialogTrigger>
          <DialogContent className="w-[calc(100vw-2rem)] max-w-none max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Novo colaborador</DialogTitle>
              <DialogDescription>O crachá virtual e o QR individual são gerados no cadastro.</DialogDescription>
            </DialogHeader>
            <EmployeeForm
              functions={functions}
              mode="create"
              units={units}
              supervisors={employees}
              submitting={createSubmitting}
              onSubmit={handleCreate}
              onCancel={() => void requestClose(() => setCreateOpen(false))}
              onDirtyChange={markDirty}
            />
          </DialogContent>
        </Dialog>}
        </div>
      </div>

      <KpiStrip items={[
        { key: 'a', label: 'Colaboradores ativos', value: loading ? '—' : activeCount, sub: employees.length > activeCount ? `de ${employees.length} cadastrados` : 'cadastrados' },
        { key: 'c', label: 'Com acesso ao app', value: loading ? '—' : withAccess, tone: 'ok', ratio: activeCount ? withAccess / activeCount : null },
        { key: 's', label: 'Sem acesso', value: loading ? '—' : noAccess, sub: quick === 'NO_ACCESS' ? 'filtrando' : 'ainda não entram no app', tone: noAccess ? 'warn' : 'ok', ratio: activeCount ? noAccess / activeCount : null, active: quick === 'NO_ACCESS', title: 'Clique para ver só quem ainda não tem acesso', onClick: () => setQuick(quick === 'NO_ACCESS' ? 'ALL' : 'NO_ACCESS') },
        { key: 'i', label: 'Inativos', value: loading ? '—' : employees.length - activeCount, sub: quick === 'INACTIVE' ? 'filtrando' : 'desligados ou afastados', active: quick === 'INACTIVE', title: 'Clique para ver só os inativos', onClick: () => setQuick(quick === 'INACTIVE' ? 'ALL' : 'INACTIVE') },
      ]} />

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-semibold text-slate-700">Relação de colaboradores{!loading && <span className="ml-1.5 font-normal tabular-nums text-slate-400">{filteredEmployees.length}</span>}</CardTitle>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-9 bg-slate-50 pl-9 text-sm"
                aria-label="Buscar colaboradores"
                placeholder="Nome, matrícula ou setor"
              />
            </div>
            <Select value={roleFilter} onValueChange={(value) => setRoleFilter(value || 'ALL')}>
              <SelectTrigger aria-label="Filtrar por função" className="h-9 w-full bg-slate-50 text-xs sm:w-44">
                <SelectValue placeholder="Todas as funções" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todas as funções</SelectItem>
                {functions.map((role) => <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex flex-col items-center p-10 text-center text-sm text-slate-500">
              <Activity className="mb-2 h-6 w-6 animate-pulse text-brand-600" aria-hidden="true" /> Carregando colaboradores…
            </div>
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={() => void fetchEmployees()} />
          ) : filteredEmployees.length === 0 ? (
            <div className="flex flex-col items-center bg-slate-50/50 px-6 py-14 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-white text-brand-700 shadow-sm">
                <Users className="h-7 w-7" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold text-slate-900">{employees.length ? 'Nenhum resultado para esta busca' : 'Comece cadastrando sua equipe'}</h2>
              <p className="mt-1 max-w-md text-sm leading-6 text-slate-500">
                {employees.length ? 'Ajuste os filtros para localizar um colaborador.' : 'Adicione função, setor, responsável, treinamentos e validade das integrações.'}
              </p>
              {!employees.length && <Button className="mt-4" onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" /> Cadastrar colaborador</Button>}
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-slate-50/70">
                <TableRow>
                  <TableHead className="sm:min-w-44">Colaborador</TableHead>
                  <TableHead className="hidden md:table-cell">Matrícula</TableHead>
                  <TableHead className="hidden md:table-cell">Função / setor</TableHead>
                  <TableHead className="hidden xl:table-cell">Validade</TableHead>
                  <TableHead className="hidden xl:table-cell">Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Acesso</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredEmployees.map((employee) => {
                  const role = employee.jobTitle || '';
                  const companyStatus = integrationStatus(employee.companyIntegrationExpiresAt);
                  const clientStatus = integrationStatus(employee.clientIntegrationExpiresAt);
                  const hasExpiredIntegration = companyStatus.label === 'Vencida' || clientStatus.label === 'Vencida';
                  const hasExpiringIntegration = companyStatus.label === 'Vence em breve' || clientStatus.label === 'Vence em breve';
                  // Acesso ao app/portal: coluna própria a partir do tablet; no celular, embaixo do nome.
                  const access = (
                    <>
                        <AccessBadge access={employee.user} />
                        {manager && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {!employee.user ? (
                              employee.isActive && (
                                <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setAccessTarget(employee)}>
                                  <KeyRound className="mr-1 h-3 w-3" /> Criar acesso
                                </Button>
                              )
                            ) : (
                              <>
                                {employee.user.role.name !== 'MOTORISTA' && <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-2 text-xs text-slate-600"
                                  onClick={async () => {
                                    const credentials = await resetAccessPassword(employee.user!.id, employee.name);
                                    if (credentials) { setIssued({ name: employee.name, credentials }); void fetchEmployees(); }
                                  }}
                                >
                                  <RotateCcw className="mr-1 h-3 w-3" /> Nova senha
                                </Button>}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className={`h-7 px-2 text-xs ${employee.user.isActive ? 'text-rose-700' : 'text-brand-700'}`}
                                  onClick={async () => { if (await toggleAccess(employee.user!, employee.name)) void fetchEmployees(); }}
                                >
                                  {employee.user.isActive ? 'Bloquear' : 'Liberar'}
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                    </>
                  );
                  return (
                    <TableRow key={employee.id}>
                      <TableCell>
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar emoji={employee.avatar} name={employee.name} className="h-10 w-10 text-xl" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{employee.name}</p>
                            {employee.absenceToday && (
                              <Badge className="mt-0.5 max-w-full truncate border-amber-200 bg-amber-50 text-amber-800" title="Ausência marcada na escala">
                                {[employee.absenceToday.code, employee.absenceToday.label].filter(Boolean).join(' · ')} até {employee.absenceToday.until.slice(8, 10)}/{employee.absenceToday.until.slice(5, 7)}
                              </Badge>
                            )}
                            {manager && <DriverRatingLine value={ratings.get(employee.id)} />}
                            <p className="mt-0.5 hidden truncate text-xs text-slate-500 md:block">{employee.departmentName || 'Setor não informado'}</p>
                            {/* Celular e tablet: matrícula e função aqui (as colunas ficam escondidas). */}
                            <p className="mt-0.5 truncate text-xs text-slate-500 md:hidden">
                              <span className="font-mono font-semibold text-slate-700">{employee.matricula || '—'}</span>
                              {' · '}{roleLabelMap[role] || role || 'Função não definida'}
                            </p>
                            {/* Até tela grande: só o que pede atenção (as colunas Validade e Status ficam escondidas). */}
                            {(hasExpiredIntegration || hasExpiringIntegration || !employee.isActive) && (
                              <div className="mt-1 flex flex-wrap gap-1.5 xl:hidden">
                                {hasExpiredIntegration ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700"><AlertTriangle className="h-3.5 w-3.5" /> Integração vencida</span>
                                ) : hasExpiringIntegration ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700"><Clock3 className="h-3.5 w-3.5" /> Vence em breve</span>
                                ) : null}
                                {!employee.isActive && <Badge className="border-slate-200 bg-slate-100 text-slate-500">Inativo</Badge>}
                              </div>
                            )}
                            <div className="mt-1.5 sm:hidden">{access}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <span className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold text-slate-700">
                          {employee.matricula || '—'}
                        </span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="space-y-1">
                          <Badge variant="outline" className={ROLE_COLOR[role] || 'border-slate-200 bg-slate-50 text-slate-600'}>
                            {roleLabelMap[role] || role || 'Não definida'}
                          </Badge>
                          <p className="text-xs text-slate-500">{employee.departmentName || 'Setor não informado'}</p>
                          {chooseUnit && <UnitBadges links={employee.units} emptyText="Sem contrato: não vê veículos no app" />}
                        </div>
                      </TableCell>
                      <TableCell className="hidden xl:table-cell">
                        {hasExpiredIntegration ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700"><AlertTriangle className="h-3.5 w-3.5" /> Integração vencida</span>
                        ) : hasExpiringIntegration ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700"><Clock3 className="h-3.5 w-3.5" /> Vence em breve</span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> {employee.companyIntegrationExpiresAt || employee.clientIntegrationExpiresAt ? 'Em dia' : 'Sem validade'}</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden xl:table-cell">
                        <Badge className={employee.isActive ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-500'}>
                          {employee.isActive ? 'Ativo' : 'Inativo'}
                        </Badge>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">{access}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-0 sm:gap-1">
                          <Button variant="ghost" size="icon" className="h-9 w-9 text-emerald-700 hover:bg-emerald-50" aria-label={`Abrir crachá de ${employee.name}`} onClick={() => setBadgeTarget(employee)}>
                            <QrCode className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          {manager && <><Button variant="ghost" size="icon" className="h-9 w-9 text-slate-500" aria-label={`Editar ${employee.name}`} onClick={() => setEditTarget(employee)}>
                            <Edit2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className={`h-9 w-9 ${employee.isActive ? 'text-slate-500 hover:bg-amber-50 hover:text-amber-700' : 'text-emerald-700 hover:bg-emerald-50'}`}
                            aria-label={employee.isActive ? `Inativar ${employee.name}` : `Reativar ${employee.name}`}
                            onClick={() => handleToggleActive(employee)}
                          >
                            {employee.isActive ? <ShieldOff className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                          </Button>
                          <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-500 hover:bg-rose-50 hover:text-rose-700" aria-label={`Excluir ${employee.name}`} onClick={() => handleDelete(employee)}>
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button></>}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {accessTarget && (
        <CreateAccessDialog
          employee={accessTarget}
          onClose={() => setAccessTarget(null)}
          onCreated={(credentials) => {
            setIssued({ name: accessTarget.name, credentials });
            setAccessTarget(null);
            void fetchEmployees();
          }}
        />
      )}
      <CredentialsDialog name={issued?.name ?? ''} credentials={issued?.credentials ?? null} onClose={() => setIssued(null)} />

      {appOpen && <AppDownloadDialog onClose={() => setAppOpen(false)} />}
      {functionsOpen && <JobFunctionsDialog custom={customFunctions} onClose={() => setFunctionsOpen(false)} onChanged={() => { void reloadFunctions(); void fetchEmployees(); }} />}

      {editTarget && (
        <Dialog open onOpenChange={(open) => { if (!open) void requestClose(() => setEditTarget(null)); }}>
          <DialogContent className="w-[calc(100vw-2rem)] max-w-none max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Editar colaborador</DialogTitle>
              <DialogDescription>Atualize o cadastro e as informações que aparecem no crachá de {editTarget.name}.</DialogDescription>
            </DialogHeader>
            <EmployeeForm
              functions={functions}
              mode="edit"
              initial={formFromEmployee(editTarget)}
              units={units}
              supervisors={employees}
              currentEmployeeId={editTarget.id}
              submitting={editSubmitting}
              onSubmit={handleEdit}
              onCancel={() => void requestClose(() => setEditTarget(null))}
              onDirtyChange={markDirty}
            />
          </DialogContent>
        </Dialog>
      )}

      {badgeBatch && <BadgesPrint cards={badgeBatch.cards} skipped={badgeBatch.skipped} win={badgeBatch.win} onDone={() => setBadgeBatch(null)} />}
      <EmployeeImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={fetchEmployees} unitNames={units.map((u) => u.name)} />

      {badgeTarget && (
        <BadgeDialog
          employee={badgeTarget}
          canRotate={manager}
          onClose={() => setBadgeTarget(null)}
          onEmployeeUpdate={(updated) => {
            setBadgeTarget(updated);
            setEmployees((current) => current.map((employee) => employee.id === updated.id ? updated : employee));
          }}
        />
      )}
    </>
  );
}
