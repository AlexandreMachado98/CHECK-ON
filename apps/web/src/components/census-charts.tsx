'use client';

// Gráficos do censo em SVG/HTML leves: barras horizontais (uma cor), rosca (cores categóricas em ordem fixa) e linhas.
// Valores e percentuais sempre escritos ao lado (o texto vale como tabela); grupos ocultos aparecem como "oculto".

import { useState } from 'react';
import type { Distribution, HistoryPoint } from '@/lib/census';
import { pctText, ppText } from '@/lib/census';
import { nOf } from '@/lib/utils';

/** Ordem fixa das cores categóricas (paleta validada para daltonismo nas posições adjacentes). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const BAR = SERIES[0];

export function Insufficient({ k, what = 'respostas válidas' }: { k: number; what?: string }) {
  return <p className="rounded-md border border-dashed border-slate-300 p-3 text-sm text-slate-500">Dados insuficientes (menos de {k} {what}). Nada é exibido para proteger o anonimato.</p>;
}

/** Rodapé com denominador, válidas e abstenções (exigido em cada indicador). */
export function Denominator({ d }: { d: { valid: number; abstentions: number; respondents: number } }) {
  return <p className="mt-1 text-xs text-slate-500">Base: {nOf(d.valid, 'resposta válida', 'respostas válidas')} de {nOf(d.respondents, 'participante', 'participantes')} · {d.abstentions} em branco ou &quot;Prefiro não responder&quot; (não contam como negativas).</p>;
}

/** Barras horizontais com quantidade e percentual; grupos pequenos ocultos. */
export function BarList({ dist, k }: { dist: Distribution | null; k: number }) {
  if (!dist) return <p className="text-sm text-slate-500">Pergunta não encontrada neste censo.</p>;
  if (dist.insufficient) return <><Insufficient k={k} /><Denominator d={dist} /></>;
  const max = Math.max(1, ...dist.items.map((i) => i.pct ?? 0));
  return (
    <div>
      <ul className="space-y-1.5">
        {dist.items.map((i) => (
          <li key={i.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm sm:grid-cols-[minmax(0,14rem)_1fr_auto]" title={i.suppressed ? `${i.label}: oculto (grupo com menos de ${k})` : `${i.label}: ${i.count} (${pctText(i.pct)})`}>
            <span className="truncate text-slate-700">{i.label}</span>
            <span className="h-3 rounded bg-slate-100">
              {!i.suppressed && <span className="block h-3 rounded" style={{ width: `${Math.max(i.pct ? 2 : 0, ((i.pct ?? 0) / max) * 100)}%`, background: BAR }} />}
            </span>
            <span className="w-24 text-right tabular-nums text-slate-700">{i.suppressed ? <span className="text-xs text-slate-400">oculto (&lt;{k})</span> : `${i.count} · ${pctText(i.pct)}`}</span>
          </li>
        ))}
      </ul>
      <Denominator d={dist} />
      {dist.multi && <p className="text-xs text-slate-500">Múltipla escolha: cada alternativa sobre o total de respondentes válidos; a soma pode passar de 100%.</p>}
    </div>
  );
}

/** Rosca para resposta única com poucas categorias (legenda com valores; ocultos ficam fora do desenho). */
export function Donut({ dist, k, size = 150 }: { dist: Distribution | null; k: number; size?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!dist) return <p className="text-sm text-slate-500">Pergunta não encontrada neste censo.</p>;
  if (dist.insufficient) return <><Insufficient k={k} /><Denominator d={dist} /></>;
  if (dist.multi || dist.items.length > SERIES.length) return <BarList dist={dist} k={k} />;
  const r = size / 2 - 8;
  const c = 2 * Math.PI * r;
  const visible = dist.items.map((i, idx) => ({ ...i, color: SERIES[idx] })).filter((i) => !i.suppressed && (i.count ?? 0) > 0);
  const hidden = dist.items.filter((i) => i.suppressed);
  // Início de cada fatia (soma das anteriores), calculado antes do desenho.
  const starts = visible.map((_, idx) => visible.slice(0, idx).reduce((sum, i) => sum + ((i.count ?? 0) / dist.valid) * c, 0));
  return (
    <div>
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Distribuição">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={16} />
        {visible.map((i, idx) => {
          const len = ((i.count ?? 0) / dist.valid) * c;
          return (
            <circle key={i.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={i.color} strokeWidth={hover === idx ? 20 : 16}
              strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-starts[idx]} transform={`rotate(-90 ${size / 2} ${size / 2})`}
              onMouseEnter={() => setHover(idx)} onMouseLeave={() => setHover(null)}>
              <title>{`${i.label}: ${i.count} (${pctText(i.pct)})`}</title>
            </circle>
          );
        })}
        <text x="50%" y="48%" textAnchor="middle" className="fill-slate-900 text-lg font-semibold">{hover != null ? pctText(visible[hover]?.pct) : dist.valid}</text>
        <text x="50%" y="62%" textAnchor="middle" className="fill-slate-500 text-[10px]">{hover != null ? visible[hover]?.label.slice(0, 18) : 'válidas'}</text>
      </svg>
      <ul className="space-y-1 text-sm">
        {dist.items.map((i, idx) => (
          <li key={i.label} className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: i.suppressed ? 'transparent' : SERIES[idx], border: i.suppressed ? '1px dashed #94a3b8' : undefined }} />
            <span className="text-slate-700">{i.label}</span>
            <span className="tabular-nums text-slate-500">{i.suppressed ? `oculto (<${k})` : `${i.count} · ${pctText(i.pct)}`}</span>
          </li>
        ))}
        {hidden.length > 0 && <li className="text-xs text-slate-500">Grupos ocultos somam {Math.max(0, dist.valid - visible.reduce((s, i) => s + (i.count ?? 0), 0))} respostas.</li>}
      </ul>
    </div>
    <Denominator d={dist} />
    </div>
  );
}

/** Linha da evolução anual de um indicador (%), com diferença em p.p. e aviso quando não é comparável. */
export function LineChart({ series, height = 180 }: { series: { label: string; points: HistoryPoint[] }[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const xs = series[0]?.points ?? [];
  if (!xs.length) return <p className="text-sm text-slate-500">Sem aplicações encerradas ou publicadas para comparar.</p>;
  const w = Math.max(320, xs.length * 120);
  const pad = { l: 36, r: 16, t: 12, b: 34 };
  const x = (i: number) => pad.l + (xs.length === 1 ? (w - pad.l - pad.r) / 2 : (i * (w - pad.l - pad.r)) / (xs.length - 1));
  const y = (v: number) => pad.t + (1 - v / 100) * (height - pad.t - pad.b);
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <svg width={w} height={height} role="img" aria-label="Evolução por aplicação" onMouseLeave={() => setHover(null)}>
          {[0, 25, 50, 75, 100].map((g) => (
            <g key={g}><line x1={pad.l} x2={w - pad.r} y1={y(g)} y2={y(g)} stroke="#e2e8f0" /><text x={pad.l - 6} y={y(g) + 3} textAnchor="end" className="fill-slate-400 text-[10px]">{g}%</text></g>
          ))}
          {xs.map((p, i) => (
            <g key={p.censusId}>
              <text x={x(i)} y={height - 18} textAnchor="middle" className="fill-slate-600 text-[10px]">{p.year}</text>
              <text x={x(i)} y={height - 6} textAnchor="middle" className="fill-slate-400 text-[9px]">{p.title.slice(0, 18)}</text>
              <rect x={x(i) - 30} y={pad.t} width={60} height={height - pad.t - pad.b} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} stroke="#94a3b8" strokeDasharray="3 3" />}
          {series.map((s, si) => {
            const color = series.length === 1 ? SERIES[0] : SERIES[si % SERIES.length];
            // Linha só liga pontos comparáveis (mesma pergunta e metodologia).
            const segs = s.points.map((p, i) => (i > 0 && p.comparable && p.value != null && s.points[i - 1].value != null ? <line key={i} x1={x(i - 1)} y1={y(s.points[i - 1].value!)} x2={x(i)} y2={y(p.value)} stroke={color} strokeWidth={2} /> : null));
            return (
              <g key={s.label}>
                {segs}
                {s.points.map((p, i) => (p.value == null ? null : <circle key={i} cx={x(i)} cy={y(p.value)} r={hover === i ? 6 : 4} fill={color} stroke="#fff" strokeWidth={2}><title>{`${s.label} · ${p.year}: ${pctText(p.value)}${p.diffPP != null ? ` (${ppText(p.diffPP)})` : ''}`}</title></circle>))}
              </g>
            );
          })}
        </svg>
      </div>
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">{series.map((s, si) => <li key={s.label} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[si % SERIES.length] }} />{s.label}</li>)}</ul>
      )}
      {hover != null && (
        <div className="rounded-md border bg-white p-2 text-xs shadow-sm">
          <p className="font-medium">{xs[hover].title} ({xs[hover].year})</p>
          {series.map((s) => <p key={s.label}>{series.length > 1 ? `${s.label}: ` : ''}{pctText(s.points[hover].value)}{s.points[hover].diffPP != null ? ` · ${ppText(s.points[hover].diffPP)}` : ''}{s.points[hover].note ? ` · ${s.points[hover].note}` : ''}</p>)}
        </div>
      )}
    </div>
  );
}

/** Tabela da evolução (vale como "visão em tabela" do gráfico). */
export function HistoryTable({ series }: { series: { label: string; points: HistoryPoint[] }[] }) {
  const xs = series[0]?.points ?? [];
  if (!xs.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead><tr className="text-left text-slate-500"><th className="py-1 pr-2">Aplicação</th>{series.map((s) => <th key={s.label} className="pr-2">{s.label}</th>)}</tr></thead>
        <tbody className="divide-y">
          {xs.map((p, i) => (
            <tr key={p.censusId}>
              <td className="py-1 pr-2">{p.year} · {p.title}</td>
              {series.map((s) => <td key={s.label} className="pr-2 tabular-nums">{pctText(s.points[i].value)}{s.points[i].diffPP != null ? ` (${ppText(s.points[i].diffPP)})` : ''}{s.points[i].note ? <span className="block text-amber-700">{s.points[i].note}</span> : null}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
