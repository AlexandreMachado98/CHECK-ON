'use client';

import { useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { AlertTriangle, KeyRound, LoaderCircle, ShieldCheck } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage, type ChecklistSignature } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Perfis que assinam a conferência dos checklists (basta um). */
export const SIGNER_ROLES = ['SUPERVISOR', 'TST', 'GESTOR', 'ADMIN_EMPRESA'];
export const SIGNER_LABEL: Record<string, string> = { SUPERVISOR: 'Supervisor', TST: 'TST', GESTOR: 'Gestor', ADMIN_EMPRESA: 'Administrador' };

export interface Signer { canSign: boolean; name: string; email: string | null; role: string; roleLabel: string; statement: string }

/** Quem está logado e vai assinar (nome, perfil, e-mail e a declaração aceita). */
export async function loadSigner(): Promise<Signer> {
  const { data } = await api.get<Signer>('/checklists/signature/me');
  return data;
}

/** Caminho da página pública de verificação. */
export const verificationPath = (code: string) => `/assinatura/${code}`;

/**
 * Assinatura eletrônica avançada da conferência: a pessoa revê quem está assinando, aceita a declaração e confirma
 * com a senha da conta. A plataforma sela o registro e gera o código de verificação impresso no PDF.
 */
export function DigitalSignForm({ checklistId, signer, onSigned }: { checklistId: string; signer: Signer; onSigned: (signatures: ChecklistSignature[]) => void }) {
  const [password, setPassword] = useState('');
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!accept) return setError('Marque a declaração para assinar.');
    if (!password) return setError('Digite a senha da sua conta.');
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post<ChecklistSignature[]>(`/checklists/${checklistId}/sign`, { password, accept });
      setPassword('');
      onSigned(data);
    } catch (e) {
      setError(apiErrorMessage(e, 'Não foi possível assinar.'));
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" aria-label="Assinar digitalmente a conferência">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white"><ShieldCheck className="h-5 w-5" aria-hidden="true" /></span>
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-slate-900">Assinatura digital</p>
          <p className="text-xs text-slate-600">{signer.name} · {signer.roleLabel}{signer.email ? ` · ${signer.email}` : ''}</p>
        </div>
      </div>
      <label className="flex cursor-pointer items-start gap-2 rounded-md border border-slate-200 bg-white p-2.5 text-xs leading-5 text-slate-700">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-brand-700" checked={accept} onChange={(e) => { setAccept(e.target.checked); setError(''); }} />
        <span>{signer.statement}</span>
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor="sign-password" className="mb-1 block text-xs font-medium text-slate-700">Senha da sua conta</label>
          <Input id="sign-password" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} className="bg-white" />
        </div>
        <Button type="submit" disabled={busy} className="sm:w-auto">
          {busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />}
          {busy ? 'Assinando…' : 'Assinar digitalmente'}
        </Button>
      </div>
      {error && <p role="alert" className="text-xs font-medium text-rose-700">{error}</p>}
      <p className="text-[11px] leading-4 text-slate-500">
        Assinatura eletrônica avançada (Lei 14.063/2020): ficam registrados seu nome, perfil, e-mail, data e hora, IP e o código (SHA-256) do
        conteúdo. Qualquer pessoa com o PDF confere a assinatura pelo código ou pelo QR Code.
      </p>
    </form>
  );
}

/** Selo da assinatura (estilo "documento assinado digitalmente"), com o aviso se algo mudou depois. */
export function SignatureStamp({ signature }: { signature: ChecklistSignature }) {
  const advanced = signature.method === 'AVANCADA';
  const broken = signature.seal === 'INVALIDO';
  const changed = signature.intact === false;
  return (
    <div className={`rounded-lg border p-3 text-left ${broken || changed ? 'border-rose-200 bg-rose-50/60' : 'border-slate-200 bg-white'}`}>
      {advanced ? (
        <div className="flex items-start gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${broken ? 'bg-rose-600' : 'bg-slate-900'} text-white`}>
            {broken ? <AlertTriangle className="h-5 w-5" aria-hidden="true" /> : <ShieldCheck className="h-5 w-5 text-signal-400" aria-hidden="true" />}
          </span>
          <div className="min-w-0 text-xs leading-5 text-slate-600">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Documento assinado digitalmente</p>
            <p className="text-sm font-semibold text-slate-900">{signature.userName}</p>
            <p>{signature.roleLabel ?? signature.role}</p>
            <p>Data: {format(new Date(signature.signedAt), 'dd/MM/yyyy HH:mm:ss')}</p>
            {signature.code && (
              <>
                <p className="whitespace-nowrap">Código: <span className="font-mono text-slate-800">{signature.code}</span></p>
                <Link href={verificationPath(signature.code)} target="_blank" className="font-semibold text-brand-700 underline">Verificar assinatura</Link>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="text-center">
          {signature.imageUrl && <img src={signature.imageUrl} alt={`Assinatura de ${signature.userName}`} className="mx-auto h-20 w-auto max-w-full object-contain" />}
          <div className="mx-auto mt-1 w-56 max-w-full border-t border-slate-300 pt-1 text-sm font-medium text-slate-800">{signature.userName}</div>
          <p className="text-xs text-slate-500">{signature.roleLabel ?? signature.role} · {format(new Date(signature.signedAt), "dd/MM/yyyy 'às' HH:mm")}</p>
          <p className="text-[10px] text-slate-400">Assinatura desenhada (versão anterior)</p>
        </div>
      )}
      {broken && <p className="mt-2 text-xs font-semibold text-rose-700">O selo não confere: o registro desta assinatura foi alterado.</p>}
      {!broken && changed && <p className="mt-2 text-xs font-semibold text-rose-700">O checklist mudou depois desta assinatura.</p>}
    </div>
  );
}
