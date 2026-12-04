'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Download, Smartphone } from 'lucide-react';
import api from '@/lib/api';
import { useStoredUser } from '@/lib/use-stored-user';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { notify } from '@/components/feedback';

/** Versão mais nova do app, como a API devolve em GET /public/app-version. */
interface AppVersion {
  versionName: string;
  versionCode: number;
  url: string;
  size: number;
  publishedAt: string | null;
}

const publishedText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : null;

/**
 * Instalar o app no celular do motorista: QR Code com o link do APK da versão mais nova (o motorista aponta a câmera
 * e baixa), o link para copiar e o código da empresa para entrar. Depois de instalado, o app se atualiza sozinho.
 */
export function AppDownloadDialog({ onClose }: { onClose: () => void }) {
  const companyCode = useStoredUser()?.tenantCode;
  // undefined: carregando; null: não deu para saber a versão agora.
  const [latest, setLatest] = useState<AppVersion | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    api
      .get<{ latest: AppVersion | null }>('/public/app-version')
      .then((res) => { if (alive) setLatest(res.data.latest); })
      .catch(() => { if (alive) setLatest(null); });
    return () => { alive = false; };
  }, []);

  // Link fixo do portal (/app): não muda a cada versão, bom para mandar no grupo dos motoristas.
  // O diálogo só abre por clique (nunca na renderização do servidor), então window existe.
  const [fixedLink] = useState(() => (typeof window === 'undefined' ? '' : `${window.location.origin}/app`));

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      notify('Link copiado. Envie para o motorista (WhatsApp, e-mail...).', 'success');
    } catch {
      notify('Não foi possível copiar. Segure o dedo no link para copiar.');
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-8"><Smartphone className="h-5 w-5 text-emerald-700" aria-hidden="true" />Instalar o app no celular do motorista</DialogTitle>
          <DialogDescription>Aponte a câmera do celular (Android) para o QR Code e baixe o aplicativo.</DialogDescription>
        </DialogHeader>

        {latest === undefined && <div className="mx-auto h-48 w-48 animate-pulse rounded-xl bg-slate-100" aria-label="Carregando" />}

        {latest === null && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Não foi possível consultar a versão do aplicativo agora. Tente de novo em alguns minutos.
          </p>
        )}

        {latest && (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-2">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <QRCodeSVG value={fixedLink || latest.url} size={184} level="M" includeMargin={false} />
              </div>
              <p className="text-sm text-slate-600">
                Versão <strong className="text-slate-900">{latest.versionName}</strong>
                {publishedText(latest.publishedAt) && <> · publicada em {publishedText(latest.publishedAt)}</>}
              </p>
            </div>

            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
              <li>No celular do motorista, aponte a câmera para o QR Code, abra o link e toque em <strong>Baixar o app</strong>.</li>
              <li>Abra o arquivo baixado. Na primeira vez, o Android pede para permitir instalar apps do navegador.</li>
              <li>
                Entre com o código da empresa
                {companyCode ? <> <strong className="font-mono text-slate-900">{companyCode}</strong></> : ''} e a matrícula
                (o colaborador precisa ter o acesso criado em <em>Criar acesso</em>).
              </li>
            </ol>
            <p className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">
              Depois de instalado, o app procura e baixa as versões novas sozinho: não precisa mandar o arquivo de novo.
            </p>

            {fixedLink && (
              <div className="rounded-lg border border-slate-200 p-3 text-sm">
                <p className="text-slate-600">Link fixo para mandar aos motoristas (sempre a versão mais nova):</p>
                <div className="mt-1 flex items-center gap-2">
                  <a href={fixedLink} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium text-emerald-700 underline">{fixedLink}</a>
                  <Button variant="outline" size="sm" onClick={() => copyLink(fixedLink)} aria-label="Copiar o link fixo">
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="outline" className="flex-1" onClick={() => copyLink(latest.url)}>
                <Copy className="mr-2 h-4 w-4" aria-hidden="true" />Copiar link
              </Button>
              <a
                href={latest.url}
                className="inline-flex flex-1 items-center justify-center rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <Download className="mr-2 h-4 w-4" aria-hidden="true" />Baixar o APK
              </a>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
