/** Tira ids internos (uuid) antes de mandar dados consolidados para a IA: não servem para a análise. */
export function stripIds(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripIds);
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => k !== 'id' && !k.endsWith('Id') && k !== 'texts').map(([k, x]) => [k, stripIds(x)]));
  }
  return v;
}
