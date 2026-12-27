'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Mail, Printer } from 'lucide-react';
import api from '@/lib/api';
import { announcement, censusUrl, dayBr, plainAnnouncement, type CensusDetail } from '@/lib/census';
import { endDay } from '@/lib/esg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { notify } from '@/components/feedback';

export type Logo = { companyName: string; logoUrl: string | null };

/** Divulgação gerada a partir do censo publicado: link, WhatsApp, e-mail, QR Code e cartaz (com a logo cadastrada). */
export function CommunicationDialog({ census, onClose }: { census: CensusDetail; onClose: () => void }) {
  const [logo, setLogo] = useState<Logo | null>(null);
  useEffect(() => {
    let alive = true;
    api.get<Logo>('/censo/logo').then((r) => { if (alive) setLogo(r.data); }).catch(() => { if (alive) setLogo({ companyName: '', logoUrl: null }); });
    return () => { alive = false; };
  }, []);
  const url = censusUrl(census.publicToken);
  const text = announcement(census, logo?.companyName || 'empresa');
  const copy = (value: string, what: string) => { void navigator.clipboard?.writeText(value); notify(`${what} copiado.`, 'success'); };
  const subject = `Censo de Diversidade e Inclusão – ${logo?.companyName ?? ''}`;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Divulgar — {census.title}</DialogTitle>
          <DialogDescription>{census.status !== 'PUBLISHED' ? 'Publique o censo para o link receber respostas. ' : ''}Link, empresa e prazo entram sozinhos no comunicado.{census.endsAt ? ` Prazo: ${dayBr(endDay(census.endsAt))}.` : ''}</DialogDescription>
        </DialogHeader>
        {!logo ? <p className="text-sm text-slate-500">Carregando…</p> : (
          <div className="grid gap-4 md:grid-cols-[1fr_220px]">
            <div className="space-y-3">
              <div className="flex gap-2">
                <Input readOnly value={url} className="text-xs" onFocus={(e) => e.target.select()} aria-label="Link direto" />
                <Button variant="outline" onClick={() => copy(url, 'Link')}><Copy className="mr-1 h-4 w-4" />Link</Button>
              </div>
              <div>
                <p className="mb-1 text-sm font-medium">Texto para WhatsApp</p>
                <textarea readOnly rows={11} className="w-full rounded-md border border-slate-300 p-2 text-xs" value={text} />
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => copy(text, 'Texto')}><Copy className="mr-1 h-4 w-4" />Copiar</Button>
                  <a className="inline-flex h-8 items-center rounded-md bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Enviar pelo WhatsApp</a>
                </div>
              </div>
              <div>
                <p className="mb-1 text-sm font-medium">Texto para e-mail</p>
                <p className="text-xs text-slate-500">Assunto: {subject}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => copy(plainAnnouncement(text), 'Texto do e-mail')}><Copy className="mr-1 h-4 w-4" />Copiar</Button>
                  <a className="inline-flex h-8 items-center rounded-md border border-slate-300 px-3 text-sm hover:bg-slate-50" href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(plainAnnouncement(text))}`}><Mail className="mr-1 h-4 w-4" />Abrir no e-mail</a>
                </div>
              </div>
            </div>
            <div className="flex flex-col items-center gap-2">
              <div className="rounded-lg border bg-white p-2"><QRCodeSVG value={url} size={190} level="M" includeMargin /></div>
              <a className="inline-flex h-9 w-full items-center justify-center rounded-md bg-slate-900 px-3 text-sm font-semibold text-white" href={`/imprimir/censo?id=${census.id}`} target="_blank" rel="noreferrer"><Printer className="mr-1.5 h-4 w-4" />Cartaz / QR para imprimir</a>
              {!logo.logoUrl && <p className="text-center text-xs text-amber-700">Sem logo cadastrada: envie a logo oficial em Relatórios e evidências (o cartaz sai sem logo, nunca com outra).</p>}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
