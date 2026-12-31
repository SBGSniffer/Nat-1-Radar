import type { ColorResolvable } from 'discord.js';

export const DND_COLORS = {
  primary: 0x7b2d26,
  success: 0x2e8b57,
  warning: 0xd4a017,
  error: 0xb22222,
  muted: 0x6b7280,
} satisfies Record<string, ColorResolvable>;

export const DND_EMOJIS = {
  activeTurn: '▶️',
  heart: '❤️',
  shield: '🛡️',
  dice: '🎲',
  spell: '✨',
  combat: '⚔️',
} as const;

export const CONDITIONS = [
  'Blinded', 'Charmed', 'Deafened', 'Frightened', 'Grappled', 'Incapacitated',
  'Invisible', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained',
  'Stunned', 'Unconscious', 'Concentrating',
] as const;
export type Condition = (typeof CONDITIONS)[number];
