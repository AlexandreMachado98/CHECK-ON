'use client';

import { useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage, type Unit } from '@/lib/types';
import { localIsoToday } from '@/lib/electromechanical';
import {
  FREQUENCY_OPTIONS,
  INDICATOR_LABEL,
  KIND_LABEL,
  SCOPE_LABEL,
  type Requirement,
  type RequirementIndicator,
  type RequirementKind,
  type RequirementScope,
} from '@/lib/requirements';
import { unitLabel } from '@/components/unit-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { notify } from '@/components/feedback';

const ALL = 'ALL';
const NONE = 'NONE';
const CUSTOM = 'CUSTOM';
const textarea = 'w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

/**
 * Cadastro e alteração de um requisito da matriz. `requirement` ausente: novo.
 * `allowAll`: quem vê todas as frentes pode criar requisito da empresa toda.
 */
export function RequirementFormDialog({
  requirement,
  units,
  allowAll,
  onClose,
  onSaved,
}: {
  requirement?: Requirement;
  units: Unit[];
  allowAll: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!requirement;
  const preset = requirement ? FREQUENCY_OPTIONS.some((o) => o.days === requirement.frequencyDays) : true;
  const [kind, setKind] = useState<RequirementKind>(requirement?.kind ?? 'LEGAL');
  const [title, setTitle] = useState(requirement?.title ?? '');
  const [source, setSource] = useState(requirement?.source ?? '');
  const [description, setDescription] = useState(requirement?.description ?? '');
  const [scope, setScope] = useState<RequirementScope>(requirement?.scope ?? 'EMPRESA');
  const [responsible, setResponsible] = useState(requirement?.responsible ?? '');
  const [frequency, setFrequency] = useState<string>(preset ? String(requirement?.frequencyDays ?? 90) : CUSTOM);
  const [customDays, setCustomDays] = useState(preset ? '' : String(requirement?.frequencyDays ?? ''));
  const [evidence, setEvidence] = useState(requirement?.evidence ?? '');
  const [indicator, setIndicator] = useState<string>(requirement?.indicator ?? NONE);
  const [unitId, setUnitId] = useState<string>(requirement ? requirement.unitId ?? ALL : allowAll ? ALL : units[0]?.id ?? ALL);
  const [nextCheckAt, setNextCheckAt] = useState(requirement?.nextCheckAt ?? localIsoToday());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const days = frequency === CUSTOM ? Number(customDays) : Number(frequency);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    const body = {
      kind,
      title: title.trim(),
      source: source.trim(),
      description: description.trim() || (editing ? null : undefined),
      scope,
      responsible: responsible.trim(),
      frequencyDays: days,
      evidence: evidence.trim() || (editing ? null : undefined),
      indicator: indicator === NONE ? null : (indicator as RequirementIndicator),
      unitId: unitId === ALL ? null : unitId,
    };
    try {
      if (requirement) {
        await api.patch(`/requirements/${requirement.id}`, { ...body, ...(nextCheckAt !== requirement.nextCheckAt ? { nextCheckAt } : {}) });
        notify('Requisito atualizado.', 'success');
      } else {
        await api.post('/requirements', { ...body, firstCheckAt: nextCheckAt });
        notify('Requisito incluído na matriz.', 'success');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar o requisito.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? 'Alterar requisito' : 'Novo requisito'}</DialogTitle>
          <DialogDescription>O que precisa ser cumprido, de onde vem a obrigação, quem responde e de quanto em quanto tempo verificar.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="rq-kind">Tipo</Label>
              <Select value={kind} onValueChange={(v) => setKind((v as RequirementKind) || 'LEGAL')}>
                <SelectTrigger id="rq-kind" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(KIND_LABEL) as RequirementKind[]).map((k) => <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rq-title">Requisito</Label>
              <Input id="rq-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Motoristas com CNH válida e na categoria do veículo" required />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rq-source">Fonte</Label>
            <Input id="rq-source" value={source} maxLength={300} onChange={(e) => setSource(e.target.value)} placeholder={kind === 'LEGAL' ? 'Ex.: Código de Trânsito Brasileiro, art. 159' : 'Ex.: Contrato 045/2026, cláusula 8.3'} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rq-desc">O que a obrigação pede</Label>
            <textarea id="rq-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={2000} className={textarea} placeholder="Opcional: o trecho da lei ou da cláusula, em poucas palavras." />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rq-unit">Frente de trabalho / contrato</Label>
              <Select value={unitId} onValueChange={(v) => setUnitId((v as string) || ALL)}>
                <SelectTrigger id="rq-unit" className="w-full"><SelectValue placeholder="Escolha a frente" /></SelectTrigger>
                <SelectContent>
                  {allowAll && <SelectItem value={ALL}>Empresa toda</SelectItem>}
                  {units.map((u) => <SelectItem key={u.id} value={u.id}>{unitLabel(u)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rq-scope">Aplica-se a</Label>
              <Select value={scope} onValueChange={(v) => setScope((v as RequirementScope) || 'EMPRESA')}>
                <SelectTrigger id="rq-scope" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(SCOPE_LABEL) as RequirementScope[]).map((k) => <SelectItem key={k} value={k}>{SCOPE_LABEL[k]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rq-resp">Responsável</Label>
              <Input id="rq-resp" value={responsible} maxLength={120} onChange={(e) => setResponsible(e.target.value)} placeholder="Nome ou cargo" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rq-freq">Verificar o atendimento</Label>
              <div className="flex gap-2">
                <Select value={frequency} onValueChange={(v) => setFrequency((v as string) || '90')}>
                  <SelectTrigger id="rq-freq" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FREQUENCY_OPTIONS.map((o) => <SelectItem key={o.days} value={String(o.days)}>{o.label}</SelectItem>)}
                    <SelectItem value={CUSTOM}>Outro intervalo</SelectItem>
                  </SelectContent>
                </Select>
                {frequency === CUSTOM && (
                  <Input aria-label="Intervalo em dias" inputMode="numeric" className="w-28" value={customDays} onChange={(e) => setCustomDays(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="dias" required />
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rq-next">{editing ? 'Próxima verificação' : 'Primeira verificação'}</Label>
              <Input id="rq-next" type="date" value={nextCheckAt} onChange={(e) => setNextCheckAt(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rq-ind">Indicador do sistema</Label>
              <Select value={indicator} onValueChange={(v) => setIndicator((v as string) || NONE)}>
                <SelectTrigger id="rq-ind" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nenhum</SelectItem>
                  {(Object.keys(INDICATOR_LABEL) as RequirementIndicator[]).map((k) => <SelectItem key={k} value={k}>{INDICATOR_LABEL[k]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rq-evidence">Evidência esperada</Label>
            <Input id="rq-evidence" value={evidence} maxLength={500} onChange={(e) => setEvidence(e.target.value)} placeholder="Ex.: cópia da CNH de cada motorista, com validade conferida" />
            <p className="text-xs text-slate-500">O indicador mostra os números do próprio CHECK-ON junto do requisito e fica registrado em cada verificação.</p>
          </div>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving || !days}>{saving ? 'Salvando...' : editing ? 'Salvar' : 'Incluir na matriz'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
