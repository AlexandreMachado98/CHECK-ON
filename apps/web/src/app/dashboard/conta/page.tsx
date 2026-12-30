'use client';

import { useEffect, useState } from 'react';
import { SIGNER_ROLES, SignaturePad, loadMySignature } from '@/components/signature-pad';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChangePasswordForm } from '@/components/change-password-form';
import { ChangeEmailForm } from '@/components/change-email-form';
import { getStoredUser } from '@/lib/session';
import { roleLabel } from '@/lib/roles';
import { PageHeader } from '@/components/ops';
import { MyAvatar } from '@/components/my-avatar';
import type { AuthUser } from '@/lib/types';
import { notifyStoredUserChange, useStoredUser } from '@/lib/use-stored-user';

/** Minha conta: quem é você, troca de senha e de e-mail e a assinatura de conferência. */
export default function AccountPage() {
  const user = useStoredUser();
  const [changed, setChanged] = useState(false);
  const [emailChanged, setEmailChanged] = useState('');

  function onEmailChanged(email: string) {
    const updated = { ...(getStoredUser() ?? user), email } as AuthUser;
    localStorage.setItem('user', JSON.stringify(updated));
    notifyStoredUserChange();
    setEmailChanged(email);
  }

  if (!user) return null;

  return (
    <>
      <PageHeader title="Minha conta" subtitle="Seus dados de acesso, a sua senha e, para quem confere checklists, a sua assinatura." />
      {/* Quem é você: faixa compacta no topo (antes era um cartão alto e quase vazio). */}
      <Card className="mb-6 border-slate-200 shadow-sm">
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
          <MyAvatar user={user} className="h-14 w-14 rounded-full bg-rail-950 text-xl text-rail-50 dark:bg-rail-800" />
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold text-slate-900">{user.name}</p>
            <p className="text-sm text-slate-500">{roleLabel(user.role)}</p>
          </div>
          <dl className="grid flex-1 gap-x-8 gap-y-2 text-sm sm:ml-6 sm:grid-cols-2 sm:border-l sm:border-slate-100 sm:pl-6">
            {user.email && <div className="min-w-0"><dt className="text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">E-mail</dt><dd className="truncate text-slate-800">{user.email}</dd></div>}
            {user.tenantName && <div className="min-w-0"><dt className="text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">Empresa</dt><dd className="truncate text-slate-800">{user.tenantName}{user.tenantCode ? <span className="plate ml-1.5 text-xs text-slate-500">{user.tenantCode}</span> : ''}</dd></div>}
          </dl>
          <p className="text-xs text-slate-500 sm:max-w-[11rem]">Clique na foto para trocar o emoji de perfil.</p>
        </CardContent>
      </Card>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="border-b border-slate-100 pb-4">
            <CardTitle className="text-lg text-slate-800">Alterar senha</CardTitle>
            <CardDescription>Use pelo menos 8 caracteres. Não use a mesma senha de outros sistemas.</CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            {user.impersonating ? (
              <p className="text-sm text-slate-600">Você está dentro de uma empresa. Volte à plataforma para alterar a sua senha.</p>
            ) : changed ? (
              <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                Senha alterada. Os outros aparelhos foram desconectados; este continua conectado.
              </p>
            ) : (
              <ChangePasswordForm onDone={() => { notifyStoredUserChange(); setChanged(true); }} />
            )}
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="border-b border-slate-100 pb-4">
            <CardTitle className="text-lg text-slate-800">E-mail de acesso</CardTitle>
            <CardDescription>Use um e-mail que você abre: é para ele que vai o código de &quot;Esqueci minha senha&quot;.</CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            {user.impersonating ? (
              <p className="text-sm text-slate-600">Você está dentro de uma empresa. Volte à plataforma para alterar o seu e-mail.</p>
            ) : emailChanged ? (
              <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                E-mail alterado para <strong>{emailChanged}</strong>. Use-o no próximo login.
              </p>
            ) : (
              <ChangeEmailForm currentEmail={user.email} onChanged={onEmailChanged} />
            )}
          </CardContent>
        </Card>
        {SIGNER_ROLES.includes(user.role ?? '') && <MySignatureCard />}
      </div>
    </>
  );
}

/** Assinatura usada na conferência dos checklists (Supervisor, TST, gestor e administrador). */
function MySignatureCard() {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => { loadMySignature().then((s) => setUrl(s.signatureUrl)).catch(() => setUrl(null)); }, []);
  return (
    <Card className="border-slate-200 shadow-sm lg:col-span-2">
      <CardHeader className="border-b border-slate-100 pb-4">
        <CardTitle className="text-lg text-slate-800">Minha assinatura</CardTitle>
        <CardDescription>Usada para assinar a conferência dos checklists dos colaboradores (tela Inspeções). Desenhe ou importe uma imagem uma vez; cada conferência guarda uma cópia, com data, hora e o código do conteúdo.</CardDescription>
      </CardHeader>
      <CardContent className="max-w-xl pt-5">
        {url === undefined ? <p className="text-sm text-slate-500">Carregando…</p> : <SignaturePad current={url} onSaved={setUrl} />}
      </CardContent>
    </Card>
  );
}
