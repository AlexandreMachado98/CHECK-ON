'use client';

import { useEffect, useState } from 'react';
import { Download, ShieldCheck, Smartphone } from 'lucide-react';
import api from '@/lib/api';

interface AppVersion {
  versionName: string;
  url: string;
  size: number;
  publishedAt: string | null;
}

const sizeText = (bytes: number) => (bytes > 0 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : null);
const dateText = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : null);

/** Página pública de download: o motorista abre o link no celular Android e baixa a versão mais nova. */
export default function InstallPage() {
  // undefined: carregando; null: não deu para consultar agora.
  const [latest, setLatest] = useState<AppVersion | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    api
      .get<{ latest: AppVersion | null }>('/public/app-version')
      .then((res) => { if (alive) setLatest(res.data.latest); })
      .catch(() => { if (alive) setLatest(null); });
    return () => { alive = false; };
  }, []);

  const details = latest ? [sizeText(latest.size), dateText(latest.publishedAt) && `publicada em ${dateText(latest.publishedAt)}`].filter(Boolean).join(' · ') : '';

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Smartphone className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Aplicativo CHECK-ON</h1>
            <p className="text-sm text-slate-600">Inspeções e rotas do motorista (Android)</p>
          </div>
        </div>

        {latest === undefined && <div className="h-12 animate-pulse rounded-lg bg-slate-100" aria-label="Carregando" />}

        {latest === null && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Não foi possível consultar a versão do aplicativo agora. Tente de novo em alguns minutos.
          </p>
        )}

        {latest && (
          <>
            <a
              href={latest.url}
              className="flex w-full items-center justify-center rounded-lg bg-emerald-700 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-800"
            >
              <Download className="mr-2 h-5 w-5" aria-hidden="true" />Baixar o app (versão {latest.versionName})
            </a>
            {details && <p className="-mt-2 text-center text-xs text-slate-500">{details}</p>}
          </>
        )}

        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
          <li>Toque em <strong>Baixar o app</strong> e abra o arquivo baixado.</li>
          <li>Na primeira vez, o Android pede para permitir instalar apps do navegador: permita.</li>
          <li>Entre com o código da empresa e a sua matrícula (peça ao seu gestor).</li>
        </ol>
        <p className="flex gap-2 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          Depois de instalado, o app procura e instala as versões novas sozinho: não precisa baixar de novo.
        </p>
      </div>
    </main>
  );
}
