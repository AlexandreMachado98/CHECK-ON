'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Edit2, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import api from '@/lib/api';
import { shrinkImage } from '@/lib/image';
import { photoAtWidth } from '@/lib/photo-url';
import { apiErrorMessage } from '@/lib/types';
import { addDaysIso, dayBr, localIsoToday } from '@/lib/electromechanical';
import {
  INDICATOR_LABEL,
  KIND_LABEL,
  LEVEL_STYLE,
  RESULT_INFO,
  SCHEDULE_STYLE,
  SCOPE_LABEL,
  frequencyText,
  scheduleText,
  type CheckResult,
  type Requirement,
  type RequirementCheck,
} from '@/lib/requirements';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';

type Detail = Requirement & { checks: RequirementCheck[] };

const MAX_PHOTOS = 6;
const RESULTS: CheckResult[] = ['ATENDE', 'PARCIAL', 'NAO_ATENDE'];
const textarea = 'w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

export function ResultBadge({ result }: { result: CheckResult | null }) {
  const info = RESULT_INFO[result ?? 'NONE'];
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${info.badge}`}>{info.label}</span>;
}

/**
 * Ficha do requisito: dados da matriz, indicador do sistema, registro da verificação (resultado,
 * evidência e ação corretiva) e o histórico. Renderize só quando houver requisito escolhido.
 */
export function RequirementDialog({
  requirementId,
  manager,
  onClose,
  onChanged,
  onEdit,
}: {
  requirementId: string;
  manager: boolean;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (r: Requirement) => void;
}) {
  const today = localIsoToday();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [checkedAt, setCheckedAt] = useState(today);
  const [result, setResult] = useState<CheckResult>('ATENDE');
  const [notes, setNotes] = useState('');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [actionPlan, setActionPlan] = useState('');
  const [actionOwner, setActionOwner] = useState('');
  const [actionDueAt, setActionDueAt] = useState(addDaysIso(today, 30));
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [closing, setClosing] = useState<string | null>(null);
  const [closeNote, setCloseNote] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      api
        .get<Detail>(`/requirements/${requirementId}`)
        .then((res) => {
          setDetail(res.data);
          setError('');
        })
        .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar o requisito.'))),
    [requirementId],
  );
  useEffect(() => { void load(); }, [load]);

  function changed() {
    void load();
    onChanged();
  }

  async function addPhotos(files: FileList | null) {
    const list = Array.from(files ?? []).slice(0, MAX_PHOTOS - photos.length);
    if (list.length === 0) return;
    setUploading(true);
    setFormError('');
    try {
      const sent: string[] = [];
      for (const file of list) {
        const form = new FormData();
        form.append('file', await shrinkImage(file));
        const res = await api.post<{ photoUrl: string }>('/requirements/photos', form);
        sent.push(res.data.photoUrl);
      }
      setPhotos((prev) => [...prev, ...sent].slice(0, MAX_PHOTOS));
    } catch (err) {
      setFormError(apiErrorMessage(err, 'Não foi possível enviar a foto da evidência.'));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      await api.post(`/requirements/${requirementId}/checks`, {
        checkedAt,
        result,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(evidenceRef.trim() ? { evidenceRef: evidenceRef.trim() } : {}),
        ...(photos.length ? { evidenceUrls: photos } : {}),
        ...(result !== 'ATENDE' ? { actionPlan: actionPlan.trim(), actionOwner: actionOwner.trim(), actionDueAt } : {}),
      });
      notify(result === 'ATENDE' ? 'Verificação registrada: atende.' : 'Verificação registrada, com a ação corretiva.', 'success');
      setNotes('');
      setEvidenceRef('');
      setPhotos([]);
      setActionPlan('');
      setActionOwner('');
      setResult('ATENDE');
      changed();
    } catch (err) {
      setFormError(apiErrorMessage(err, 'Não foi possível registrar a verificação.'));
    } finally {
      setSaving(false);
    }
  }

  async function removeCheck(c: RequirementCheck) {
    const ok = await confirmAction({ title: 'Excluir esta verificação?', message: `Verificação de ${dayBr(c.checkedAt)} (${RESULT_INFO[c.result].label.toLowerCase()}). A situação do requisito volta a ser a da verificação anterior.`, confirmLabel: 'Excluir', danger: true });
    if (!ok) return;
    try {
      await api.delete(`/requirements/checks/${c.id}`);
      notify('Verificação excluída.', 'success');
      changed();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível excluir a verificação.'));
    }
  }

  async function completeAction(e: React.FormEvent, checkId: string) {
    e.preventDefault();
    try {
      await api.patch(`/requirements/checks/${checkId}/action`, { note: closeNote.trim() });
      notify('Ação corretiva concluída.', 'success');
      setClosing(null);
      setCloseNote('');
      changed();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível concluir a ação.'));
    }
  }

  const r = detail;
  const needsAction = result !== 'ATENDE';
  const canSubmit = !saving && !uploading && (needsAction ? actionPlan.trim().length >= 10 && actionOwner.trim().length >= 2 && !!actionDueAt : photos.length > 0 || evidenceRef.trim().length > 0);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="pr-6">{r ? r.title : 'Requisito'}</DialogTitle>
          <DialogDescription>{r ? `${KIND_LABEL[r.kind]} · ${r.source}` : 'Carregando...'}</DialogDescription>
        </DialogHeader>

        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {!detail && !error && <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-slate-400" aria-label="Carregando" /></div>}

        {r && (
          <div className="space-y-6">
            <section aria-label="Dados do requisito" className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <ResultBadge result={r.lastResult} />
                <span className={`text-sm ${SCHEDULE_STYLE[r.schedule.state]}`}>{scheduleText(r)}</span>
              </div>
              <dl className="grid gap-x-4 gap-y-2 rounded-lg border p-3 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-slate-500">Frente de trabalho</dt><dd className="text-slate-900">{r.unit?.name ?? 'Empresa toda'}</dd></div>
                <div><dt className="text-xs text-slate-500">Aplica-se a</dt><dd className="text-slate-900">{SCOPE_LABEL[r.scope]}</dd></div>
                <div><dt className="text-xs text-slate-500">Responsável</dt><dd className="text-slate-900">{r.responsible}</dd></div>
                <div><dt className="text-xs text-slate-500">Verificação</dt><dd className="text-slate-900">{frequencyText(r.frequencyDays)}</dd></div>
                {r.evidence && <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Evidência esperada</dt><dd className="text-slate-900">{r.evidence}</dd></div>}
                {r.description && <div className="sm:col-span-2"><dt className="text-xs text-slate-500">O que a obrigação pede</dt><dd className="whitespace-pre-line text-slate-900">{r.description}</dd></div>}
              </dl>
              {r.indicatorReading && (
                <p className={`rounded-lg border p-3 text-sm ${LEVEL_STYLE[r.indicatorReading.level]}`}>
                  <span className="font-semibold">{INDICATOR_LABEL[r.indicatorReading.indicator]} agora:</span> {r.indicatorReading.text}
                </p>
              )}
              {manager && r.canEdit && (
                <Button size="sm" variant="outline" onClick={() => onEdit(r)}><Edit2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Alterar requisito</Button>
              )}
            </section>

            {manager && (
              <section aria-labelledby="rq-new-check">
                <h3 id="rq-new-check" className="mb-2 text-sm font-semibold text-slate-900">Registrar verificação</h3>
                <form onSubmit={register} className="space-y-3 rounded-lg border p-3">
                  <fieldset>
                    <legend className="mb-1.5 text-sm font-medium text-slate-900">Resultado</legend>
                    <div className="flex flex-wrap gap-2">
                      {RESULTS.map((value) => (
                        <label key={value} className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${result === value ? RESULT_INFO[value].badge + ' ring-2 ring-slate-900/10' : 'border-slate-200 text-slate-700 hover:border-slate-400'}`}>
                          <input type="radio" name="rq-result" value={value} checked={result === value} onChange={() => setResult(value)} className="h-4 w-4" />
                          {RESULT_INFO[value].label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                    <div className="space-y-1.5">
                      <Label htmlFor="rq-date">Data</Label>
                      <Input id="rq-date" type="date" value={checkedAt} max={today} onChange={(e) => setCheckedAt(e.target.value)} required />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rq-ref">Documento que comprova</Label>
                      <Input id="rq-ref" value={evidenceRef} maxLength={300} onChange={(e) => setEvidenceRef(e.target.value)} placeholder="Ex.: planilha de CNHs, pasta RH/2026, laudo nº 123" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="rq-notes">O que foi conferido</Label>
                    <textarea id="rq-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} className={textarea} placeholder="Ex.: 12 motoristas conferidos, todas as CNHs válidas." />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input ref={fileInput} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => addPhotos(e.target.files)} aria-label="Fotos da evidência" />
                    {photos.map((url) => (
                      <span key={url} className="relative">
                        <img src={photoAtWidth(url, 320)} alt="Foto da evidência" className="h-14 w-14 rounded object-cover" />
                        <button type="button" onClick={() => setPhotos((prev) => prev.filter((p) => p !== url))} className="absolute -right-1.5 -top-1.5 rounded-full bg-white p-0.5 text-slate-700 shadow" aria-label="Tirar esta foto">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    ))}
                    {photos.length < MAX_PHOTOS && (
                      <Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()} disabled={uploading}>
                        {uploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-1.5 h-4 w-4" aria-hidden="true" />} Foto da evidência
                      </Button>
                    )}
                  </div>
                  {!needsAction && <p className="text-xs text-slate-500">Para marcar como atendido, anexe a foto da evidência ou informe o documento que comprova.</p>}

                  {needsAction && (
                    <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50/60 p-3">
                      <p className="text-sm font-semibold text-amber-950">Ação corretiva</p>
                      <div className="space-y-1.5">
                        <Label htmlFor="rq-plan">O que vai ser feito</Label>
                        <textarea id="rq-plan" value={actionPlan} onChange={(e) => setActionPlan(e.target.value)} rows={2} maxLength={2000} className={`${textarea} bg-white`} placeholder="Ex.: renovar as 2 CNHs vencidas e afastar os motoristas até a renovação." />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                        <div className="space-y-1.5">
                          <Label htmlFor="rq-owner">Responsável pela ação</Label>
                          <Input id="rq-owner" value={actionOwner} maxLength={120} onChange={(e) => setActionOwner(e.target.value)} className="bg-white" />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="rq-due">Prazo</Label>
                          <Input id="rq-due" type="date" value={actionDueAt} min={checkedAt} onChange={(e) => setActionDueAt(e.target.value)} className="bg-white" required />
                        </div>
                      </div>
                    </div>
                  )}

                  {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={!canSubmit}>
                      <ClipboardCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />{saving ? 'Registrando...' : 'Registrar verificação'}
                    </Button>
                  </div>
                </form>
              </section>
            )}

            <section aria-labelledby="rq-history">
              <h3 id="rq-history" className="mb-2 text-sm font-semibold text-slate-900">Verificações ({r.checks.length})</h3>
              {r.checks.length === 0 ? (
                <p className="text-sm text-slate-600">Nenhuma verificação registrada ainda.</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {r.checks.map((c) => (
                    <li key={c.id} className="space-y-2 p-3 text-sm">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-slate-900">{dayBr(c.checkedAt)}</span>
                            <ResultBadge result={c.result} />
                          </p>
                          <p className="text-xs text-slate-600">{[c.byName && `por ${c.byName}`, c.evidenceRef && `documento: ${c.evidenceRef}`].filter(Boolean).join(' · ')}</p>
                          {c.notes && <p className="whitespace-pre-line text-slate-700">{c.notes}</p>}
                          {c.indicatorText && <p className="text-xs text-slate-500">Indicador na hora: {c.indicatorText}</p>}
                        </div>
                        {manager && (
                          <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-rose-700" onClick={() => removeCheck(c)} aria-label={`Excluir verificação de ${dayBr(c.checkedAt)}`}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                      {c.evidenceUrls.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {c.evidenceUrls.map((url, i) => (
                            <a key={url} href={photoAtWidth(url, 900)} target="_blank" rel="noreferrer">
                              <img src={photoAtWidth(url, 320)} alt={`Evidência ${i + 1} de ${dayBr(c.checkedAt)}`} className="h-14 w-14 rounded object-cover" />
                            </a>
                          ))}
                        </div>
                      )}
                      {c.actionPlan && (
                        <div className={`rounded-md border p-2 ${c.actionDoneAt ? 'border-emerald-200 bg-emerald-50/60' : c.actionOverdue ? 'border-rose-200 bg-rose-50/60' : 'border-amber-200 bg-amber-50/60'}`}>
                          <p className="text-xs font-semibold text-slate-800">
                            Ação corretiva · {c.actionOwner} · prazo {dayBr(c.actionDueAt)}
                            {c.actionDoneAt ? ' · concluída' : c.actionOverdue ? ' · atrasada' : ''}
                          </p>
                          <p className="text-slate-800">{c.actionPlan}</p>
                          {c.actionDoneAt && <p className="mt-1 text-xs text-emerald-900"><CheckCircle2 className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />{c.actionDoneBy ? `${c.actionDoneBy}: ` : ''}{c.actionDoneNote}</p>}
                          {!c.actionDoneAt && manager && (closing === c.id ? (
                            <form onSubmit={(e) => completeAction(e, c.id)} className="mt-2 flex flex-col gap-2 sm:flex-row">
                              <Input value={closeNote} onChange={(e) => setCloseNote(e.target.value)} maxLength={1000} placeholder="O que foi feito" aria-label="O que foi feito na ação corretiva" className="bg-white" autoFocus />
                              <div className="flex gap-2">
                                <Button type="submit" size="sm" disabled={closeNote.trim().length < 5}>Concluir</Button>
                                <Button type="button" size="sm" variant="ghost" onClick={() => setClosing(null)}>Cancelar</Button>
                              </div>
                            </form>
                          ) : (
                            <Button size="sm" variant="outline" className="mt-2 bg-white" onClick={() => { setClosing(c.id); setCloseNote(''); }}>Concluir ação</Button>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
