'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { FileText } from 'lucide-react';
import api from '@/lib/api';
import { DECISION_LABEL, breathImage, mgL, needsDecision, resultText, type BreathDecision, type BreathTest } from '@/lib/breath';
import { downloadBreathTestPdf } from '@/lib/breath-pdf';
import { apiErrorMessage } from '@/lib/types';
import { useStoredUser } from '@/lib/use-stored-user';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { StatusBadge } from './status-badge';

const stamp = (iso: string) => format(new Date(iso), 'dd/MM/yyyy HH:mm');

/** Imagem que só abre com login: baixa pela API e descarta ao fechar. */
function ProtectedImage({ id, kind, alt, className }: { id: string; kind: 'photo' | 'signature'; alt: string; className: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let current: string | null = null;
    breathImage(id, kind)
      .then((value) => {
        current = value;
        if (active) setUrl(value);
        else URL.revokeObjectURL(value);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
      if (current) URL.revokeObjectURL(current);
    };
  }, [id, kind]);
  if (failed) return <p className="text-sm text-rose-700">Não foi possível carregar a imagem.</p>;
  if (!url) return <p className="text-sm text-slate-500">Carregando...</p>;
  return <img src={url} alt={alt} className={className} />;
}

/** Detalhe do teste: dados, foto, assinatura, decisão e correção do gestor. */
export function TestDialog({ test, manager, onClose, onSaved }: { test: BreathTest; manager: boolean; onClose: () => void; onSaved: () => void }) {
  const user = useStoredUser();
  const [mode, setMode] = useState<'VIEW' | 'DECIDE' | 'CORRECT'>(manager && needsDecision(test) ? 'DECIDE' : 'VIEW');
  const [note, setNote] = useState('');
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [pdf, setPdf] = useState(false);
  const noteOk = note.trim().length >= 5;
  const result = value.trim() === '' ? Number.NaN : Number(value.trim().replace(',', '.'));
  const resultOk = Number.isFinite(result) && result >= 0 && result <= 5;

  async function send(path: 'decision' | 'correction', body: object, message: string) {
    setSaving(true);
    try {
      await api.put(`/breath-tests/${test.id}/${path}`, body);
      notify(message, 'success');
      onSaved();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível salvar.'));
      setSaving(false);
    }
  }
  const decide = (decision: BreathDecision) => send('decision', { decision, note: note.trim() }, decision === 'LIBERADO' ? 'Motorista liberado.' : 'Motorista afastado.');

  async function exportPdf() {
    setPdf(true);
    try {
      await downloadBreathTestPdf(test, { companyName: user?.tenantName, generatedBy: user?.name });
    } catch {
      notify('Não foi possível gerar o PDF. Tente de novo.');
    } finally {
      setPdf(false);
    }
  }

  const facts: [string, string][] = [
    [test.resultMgL != null ? 'Resultado' : 'Motivo', resultText(test)],
    ['Limite', mgL(test.limitMgL)],
    ['Aparelho', test.device ? `${test.device.label}${test.calibrationExpired ? ' (calibração vencida)' : ''}` : '—'],
    ['Nº do teste', test.testNumber ?? '—'],
    ['Feito em', stamp(test.testedAt)],
    ['Recebido em', stamp(test.receivedAt)],
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{test.driver.name}</DialogTitle>
          <DialogDescription>{[test.driver.matricula && `Matrícula ${test.driver.matricula}`, test.contracts.join(', ')].filter(Boolean).join(' · ') || 'Teste de bafômetro'}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <StatusBadge test={test} />
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {facts.map(([label, text]) => (
              <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-sm font-medium text-slate-900">{text}</dd></div>
            ))}
          </dl>
          {test.note && <p className="text-sm text-slate-700"><strong>Observação:</strong> {test.note}</p>}
          {test.originalResult != null && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Valor original: <strong>{mgL(test.originalResult)}</strong>. Corrigido por {test.editedByName} em {test.editedAt && stamp(test.editedAt)}: {test.editNote}
            </p>
          )}
          {test.decision && (
            <p className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-800">
              <strong>{DECISION_LABEL[test.decision]}</strong> por {test.decidedByName} em {test.decidedAt && stamp(test.decidedAt)}: {test.decisionNote}
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {test.hasPhoto && <div><p className="mb-1 text-xs text-slate-500">Foto do visor ou comprovante</p><ProtectedImage id={test.id} kind="photo" alt="Foto do visor do bafômetro" className="max-h-72 rounded-md border border-slate-200 object-contain" /></div>}
            {test.hasSignature && <div><p className="mb-1 text-xs text-slate-500">Assinatura</p><ProtectedImage id={test.id} kind="signature" alt={`Assinatura de ${test.driver.name}`} className="max-h-28 rounded-md border border-slate-200 bg-[#ffffff] object-contain" /></div>}
          </div>

          {mode !== 'VIEW' && (
            <div className="space-y-3 rounded-lg border border-slate-200 p-4">
              <p className="text-sm font-semibold text-slate-900">{mode === 'DECIDE' ? 'Decisão do gestor' : 'Corrigir o resultado digitado'}</p>
              {mode === 'CORRECT' && (
                <div className="space-y-1.5">
                  <Label htmlFor="breath-value">Resultado que está na foto (mg/L) *</Label>
                  <Input id="breath-value" inputMode="decimal" placeholder="0,00" value={value} onChange={(e) => setValue(e.target.value)} className="w-40" />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="breath-note">{mode === 'DECIDE' ? 'Justificativa *' : 'Motivo da correção *'}</Label>
                <Input id="breath-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                <p className="text-xs text-slate-500">Fica registrada com o seu nome e a hora{mode === 'CORRECT' ? '. O valor original continua guardado' : ''}.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {mode === 'DECIDE' ? (
                  <>
                    <Button size="sm" disabled={saving || !noteOk} onClick={() => decide('LIBERADO')}>Liberar</Button>
                    <Button size="sm" variant="destructive" disabled={saving || !noteOk} onClick={() => decide('AFASTADO')}>Afastar</Button>
                  </>
                ) : (
                  <Button size="sm" disabled={saving || !noteOk || !resultOk} onClick={() => send('correction', { resultMgL: result, note: note.trim() }, 'Resultado corrigido.')}>Salvar correção</Button>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          {manager && test.status !== 'APROVADO' && mode !== 'DECIDE' && <Button variant="outline" onClick={() => { setNote(''); setMode('DECIDE'); }}>{test.decision ? 'Mudar a decisão' : 'Decidir'}</Button>}
          {manager && test.resultMgL != null && mode !== 'CORRECT' && <Button variant="outline" onClick={() => { setNote(''); setMode('CORRECT'); }}>Corrigir resultado</Button>}
          <Button variant="outline" disabled={pdf} onClick={exportPdf}><FileText className="mr-2 h-4 w-4" />{pdf ? 'Gerando...' : 'Baixar PDF'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
