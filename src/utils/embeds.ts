import { EmbedBuilder } from 'discord.js';
import { DND_COLORS } from './constants.js';

export function createEmbed(title: string, description: string, color = DND_COLORS.primary): EmbedBuilder {
  return new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setTimestamp();
}

export function errorEmbed(message: string): EmbedBuilder {
  return createEmbed('Something went wrong', message, DND_COLORS.error);
}

export function fitEmbedDescription(text: string, maxLength = 4000): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 20)}\n\n[Content truncated]`;
}

export function hpBar(current: number, max: number): string {
  const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0;
  const filled = Math.round(ratio * 10);
  return `${'█'.repeat(filled)}${'░'.repeat(10 - filled)} ${current}/${max} HP`;
}
