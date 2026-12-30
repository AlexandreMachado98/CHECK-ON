'use client';

import { useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage, type AuthUser } from '@/lib/types';
import { notifyStoredUserChange } from '@/lib/use-stored-user';
import { notify } from '@/components/feedback';
import { Avatar, AvatarPicker } from '@/components/avatar';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** Emoji de perfil de quem está logado no portal: clica e escolhe outro. */
/** editable=false: só mostra (ex.: botão do menu no topo, que já tem o próprio clique). */
export function MyAvatar({ user, className, editable = true }: { user: AuthUser; className?: string; editable?: boolean }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  async function choose(avatar: string | null) {
    setSaving(true);
    try {
      await api.put('/auth/me/avatar', { avatar });
      try {
        const raw = window.localStorage.getItem('user');
        if (raw) window.localStorage.setItem('user', JSON.stringify({ ...JSON.parse(raw), avatar }));
      } catch {
        // Sem acesso ao armazenamento: o emoji aparece no próximo login.
      }
      notifyStoredUserChange();
      setOpen(false);
    } catch (error) {
      notify(apiErrorMessage(error, 'Não foi possível salvar o emoji.'));
    } finally {
      setSaving(false);
    }
  }

  if (!editable) return <Avatar emoji={user.avatar} name={user.name} className={className} />;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Trocar emoji de perfil" aria-label="Trocar emoji de perfil" className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
        <Avatar emoji={user.avatar} name={user.name} className={className} />
      </button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && !saving && setOpen(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Seu emoji de perfil</DialogTitle>
              <DialogDescription>Aparece no portal no lugar de foto. Se você também é motorista, aparece no app e no crachá.</DialogDescription>
            </DialogHeader>
            <AvatarPicker value={user.avatar ?? null} name={user.name} onChange={(emoji) => { if (!saving) void choose(emoji); }} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
