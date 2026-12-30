'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { Printer } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { censusUrl, dayBr, type CensusDetail } from '@/lib/census';
import { endDay } from '@/lib/esg';
import type { Logo } from '@/app/dashboard/censo/communication';

/** Cartaz A4 de divulgação do censo: logo oficial cadastrada (sem alteração), convite, QR Code, link e prazo. */
function Poster() {
  const id = useSearchParams().get('id') ?? '';
  const [census, setCensus] = useState<CensusDetail | null>(null);
  const [logo, setLogo] = useState<Logo | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    Promise.all([api.get<CensusDetail>(`/censo/censuses/${id}`), api.get<Logo>('/censo/logo')])
      .then(([c, l]) => { if (alive) { setCensus(c.data); setLogo(l.data); } })
      .catch((e) => { if (alive) setError(apiErrorMessage(e, 'Não foi possível abrir o censo.')); });
    return () => { alive = false; };
  }, [id]);
  if (error) return <p className="p-8 text-rose-700">{error}</p>;
  if (!census || !logo) return <p className="p-8 text-slate-500">Carregando…</p>;
  const url = censusUrl(census.publicToken);
  return (
    <main className="min-h-screen bg-white text-slate-900">
      <div className="mx-auto flex max-w-3xl justify-end gap-2 p-4 print:hidden">
        <button type="button" onClick={() => window.print()} className="inline-flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white"><Printer className="mr-2 h-4 w-4" />Imprimir</button>
      </div>
      <article className="mx-auto flex max-w-[190mm] flex-col items-center gap-6 px-8 py-10 text-center print:py-6">
        {logo.logoUrl && (
          // Logo oficial como foi cadastrada: sem recorte, filtro ou troca.
          <img src={logo.logoUrl} alt={`Logo ${logo.companyName}`} className="max-h-24 max-w-[60%] object-contain" />
        )}
        <h1 className="text-3xl font-bold leading-tight">Censo de Diversidade e Inclusão – {logo.companyName}</h1>
        <p className="text-lg">Queremos conhecer melhor nossos colaboradores e construir um ambiente de trabalho cada vez mais respeitoso, inclusivo e igualitário.</p>
        <p className="text-lg">Por isso, convidamos você a participar do nosso Censo de Diversidade e Inclusão.</p>
        <p className="text-base text-slate-700">A pesquisa é rápida, voluntária e anônima. Os resultados serão utilizados de forma consolidada para identificar oportunidades de melhoria e fortalecer nossas ações sociais.</p>
        <p className="text-xl font-semibold">Sua participação é muito importante!</p>
        <QRCodeSVG value={url} size={260} level="M" includeMargin />
        <p className="text-base">Acesse o link ou escaneie o QR Code para participar:</p>
        <p className="break-all font-mono text-sm">{url}</p>
        {census.endsAt && <p className="text-lg font-semibold">Participe até {dayBr(endDay(census.endsAt))}.</p>}
      </article>
    </main>
  );
}

export default function CensusPosterPage() {
  return <Suspense fallback={null}><Poster /></Suspense>;
}
