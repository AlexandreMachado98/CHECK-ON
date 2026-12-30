'use client';

import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import api from '@/lib/api';

export type DriverAverage = { driverId: string; average: number; count: number };

/**
 * Média de estrelas de cada motorista (todas as avaliações dos passageiros). Só gestor e administrador:
 * a API recusa os demais, e [enabled] evita a chamada para eles.
 */
export function useDriverAverages(enabled: boolean): Map<string, DriverAverage> {
  const [map, setMap] = useState<Map<string, DriverAverage>>(new Map());
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api
      .get<DriverAverage[]>('/driving-feedback/drivers-average')
      .then((res) => { if (alive) setMap(new Map(res.data.map((d) => [d.driverId, d]))); })
      .catch(() => { /* sem a média, a lista continua normal */ });
    return () => { alive = false; };
  }, [enabled]);
  return map;
}

/** "★ 4,3 · 12 avaliações" (nada quando o motorista ainda não foi avaliado). */
export function DriverRatingLine({ value }: { value?: DriverAverage }) {
  if (!value || !value.count) return null;
  const low = value.average < 3;
  return (
    <p className={`mt-0.5 flex items-center gap-1 text-xs ${low ? 'text-rose-700' : 'text-amber-700'}`} title="Média das avaliações dos passageiros (visível só para gestor e administrador)">
      <Star className="h-3 w-3 fill-current" aria-hidden="true" />
      <span className="font-semibold tabular-nums">{value.average.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</span>
      <span className="text-slate-500">· {value.count} {value.count === 1 ? 'avaliação' : 'avaliações'}</span>
    </p>
  );
}
