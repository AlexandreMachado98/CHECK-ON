/** Emojis de perfil (a mesma lista da API e do app). Nada de foto: sem dados sensíveis. */
export const AVATARS = [
  '🙂', '😎', '🤠', '🧔', '👷', '👨‍🔧', '👩‍🔧', '🧑‍💼',
  '🚚', '🚛', '🚐', '🚗', '🛻', '🚜', '🏍️', '🚌',
  '🦁', '🐯', '🐺', '🦅', '🐻', '🐴', '🐶', '🐱',
  '⚽', '🎸', '⭐', '🔥', '⚡', '🌵', '☀️', '🌙',
] as const;

/** Iniciais do nome (primeiro e último), usadas quando a pessoa ainda não escolheu um emoji. */
export function initials(name?: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
