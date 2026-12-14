'use client';

import { cn } from '@/lib/utils';
import { AVATARS, initials } from '@/lib/avatars';

/** Emoji de perfil da pessoa, ou as iniciais quando ainda não escolheu. */
export function Avatar({ emoji, name, className }: { emoji?: string | null; name?: string | null; className?: string }) {
  return (
    <span
      className={cn('flex shrink-0 select-none items-center justify-center rounded-xl bg-slate-100 font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300', className)}
      aria-hidden="true"
    >
      {emoji ? <span className="leading-none">{emoji}</span> : <span className="text-[0.8em]">{initials(name)}</span>}
    </span>
  );
}

/** Grade com os emojis disponíveis. "Sem emoji" volta para as iniciais. */
export function AvatarPicker({ value, onChange, name }: { value: string | null; onChange: (emoji: string | null) => void; name?: string | null }) {
  return (
    <div role="radiogroup" aria-label="Emoji de perfil" className="grid grid-cols-8 gap-1.5">
      <button
        type="button"
        role="radio"
        aria-checked={!value}
        title="Sem emoji (mostra as iniciais)"
        onClick={() => onChange(null)}
        className={cn('flex aspect-square items-center justify-center rounded-lg border text-xs font-bold text-slate-600 transition', !value ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-600/30' : 'border-slate-200 hover:bg-slate-50')}
      >
        {initials(name)}
      </button>
      {AVATARS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          role="radio"
          aria-checked={value === emoji}
          aria-label={emoji}
          onClick={() => onChange(emoji)}
          className={cn('flex aspect-square items-center justify-center rounded-lg border text-xl transition', value === emoji ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-600/30' : 'border-slate-200 hover:bg-slate-50')}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
