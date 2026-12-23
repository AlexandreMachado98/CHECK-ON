'use client';

/**
 * Seções de uma página: no celular, um seletor com o nome inteiro (sem abas cortadas); a partir de telas
 * médias, a fileira de abas. A seção ativa vem da URL (?aba=), igual nos dois formatos.
 */
export function SectionTabs<T extends string>({ tabs, active, onChange, label }: {
  tabs: readonly { id: T; label: string }[]; active: T; onChange: (id: T) => void; label: string;
}) {
  return (
    <div className="mb-5">
      <label className="block sm:hidden">
        <span className="sr-only">{label}</span>
        <select
          className="h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-base font-medium text-slate-900"
          value={active}
          onChange={(e) => onChange(e.target.value as T)}
        >
          {tabs.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <nav className="hidden flex-wrap gap-1 border-b border-slate-200 sm:flex" aria-label={label}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            aria-current={active === t.id ? 'page' : undefined}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${active === t.id ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
