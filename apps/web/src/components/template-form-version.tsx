'use client';

import { useState } from 'react';
import { FileText } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { notify } from '@/components/feedback';

/** "Rev. 05 · 10/12/2026" (ou vazio): versão e data da revisão do formulário do cliente. */
export function formVersionText(t: { formVersion?: string | null; formUpdatedAt?: string | null }): string {
  const day = t.formUpdatedAt ? t.formUpdatedAt.slice(0, 10).split('-').reverse().join('/') : null;
  return [t.formVersion?.trim() || null, day].filter(Boolean).join(' · ');
}

/**
 * Versão do formulário do cliente no modelo de checklist: o cliente atualiza a planilha e o modelo acompanha.
 * Aparece no app do motorista e fica gravada em cada checklist feito.
 */
export function TemplateFormVersion({
  templateId,
  formVersion,
  formUpdatedAt,
  readOnly,
  onSaved,
}: {
  templateId: string;
  formVersion?: string | null;
  formUpdatedAt?: string | null;
  readOnly: boolean;
  onSaved: (v: { formVersion: string | null; formUpdatedAt: string | null }) => void;
}) {
  const [version, setVersion] = useState(formVersion ?? '');
  const [day, setDay] = useState(formUpdatedAt?.slice(0, 10) ?? '');
  const [saving, setSaving] = useState(false);
  const changed = version.trim() !== (formVersion ?? '') || day !== (formUpdatedAt?.slice(0, 10) ?? '');

  async function save() {
    setSaving(true);
    try {
      await api.patch(`/templates/${templateId}`, { formVersion: version.trim(), formUpdatedAt: day });
      onSaved({ formVersion: version.trim() || null, formUpdatedAt: day || null });
      notify('Versão do formulário salva: aparece no app e nos próximos checklists.', 'success');
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível salvar a versão do formulário.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mb-4 rounded-xl border bg-white p-4 shadow-sm lg:mb-6">
      <p className="flex items-center text-sm font-semibold text-slate-900">
        <FileText className="mr-1.5 h-4 w-4 text-slate-500" aria-hidden="true" /> Versão do formulário do cliente
      </p>
      <p className="mb-3 text-xs text-slate-600">
        Quando o cliente atualizar a planilha, atualize aqui também. Os checklists já feitos guardam a versão que estava valendo.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Label htmlFor="form-version" className="text-xs">Versão (ex.: Rev. 05)</Label>
          <Input id="form-version" value={version} maxLength={30} disabled={readOnly} onChange={(e) => setVersion(e.target.value)} />
        </div>
        <div className="sm:w-48">
          <Label htmlFor="form-updated" className="text-xs">Atualizado em</Label>
          <Input id="form-updated" type="date" value={day} disabled={readOnly} onChange={(e) => setDay(e.target.value)} />
        </div>
        {!readOnly && (
          <Button size="sm" disabled={!changed || saving} onClick={() => void save()}>
            {saving ? 'Salvando…' : 'Salvar versão'}
          </Button>
        )}
      </div>
    </div>
  );
}
