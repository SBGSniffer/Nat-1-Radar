import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from 'discord.js';
import type { Combat } from '../services/combatService.js';
import { getCombatants } from '../services/combatService.js';
import { DND_COLORS, DND_EMOJIS } from './constants.js';

export function trackerEmbed(combat: Combat): EmbedBuilder {
  const roster = getCombatants(combat.id);
  const active = roster[combat.currentTurnIndex];
  const lines = roster.length === 0
    ? ['No combatants yet. Add one with `/combat add`.']
    : roster.map((combatant, index) => {
      const conditions: unknown = JSON.parse(combatant.conditionsJson);
      if (!Array.isArray(conditions) || !conditions.every((item): item is string => typeof item === 'string')) {
        throw new Error(`Conditions stored for ${combatant.name} are invalid.`);
      }
      const conditionText = conditions.length > 0 ? ` — ${conditions.join(', ')}` : '';
      const marker = index === combat.currentTurnIndex ? `${DND_EMOJIS.activeTurn} ` : '';
      return `${marker}**${combatant.name}** — init ${combatant.initiative} — ${combatant.hp}/${combatant.maxHp} HP${conditionText}`;
    });
  return new EmbedBuilder()
    .setColor(DND_COLORS.primary)
    .setTitle(`${DND_EMOJIS.combat} Combat Tracker — Round ${combat.round}`)
    .setDescription(lines.join('\n'))
    .setFooter({ text: active ? `Current turn: ${active.name}` : 'Add combatants to begin' })
    .setTimestamp();
}

export function trackerButtons(combatId: number, disabled = false): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`combat:prev_turn:${combatId}`).setLabel('Prev Turn').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`combat:next_turn:${combatId}`).setLabel('Next Turn').setStyle(ButtonStyle.Primary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`combat:end:${combatId}`).setLabel('End Combat').setStyle(ButtonStyle.Danger).setDisabled(disabled),
  );
}
