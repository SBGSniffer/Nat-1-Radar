import { z } from 'zod';
import type { ButtonInteraction } from 'discord.js';
import { changeTurn, endCombat, getActiveCombatById } from '../../services/combatService.js';
import { getActiveCombatCharacterOwner, getCampaignById } from '../../services/campaignService.js';
import { isCampaignDmOrAdmin } from '../../utils/campaignAccess.js';
import { createEmbed } from '../../utils/embeds.js';
import { trackerButtons, trackerEmbed } from '../../utils/combatTracker.js';

const customIdSchema = z.string().regex(/^combat:(next_turn|prev_turn|end):[1-9]\d*$/);

export async function handleCombatButton(interaction: ButtonInteraction): Promise<boolean> {
  const parsed = customIdSchema.safeParse(interaction.customId);
  if (!parsed.success) return false;
  const [namespace, action, idText] = parsed.data.split(':');
  if (namespace !== 'combat' || !action || !idText || !interaction.guildId) {
    throw new Error('This combat control is invalid or unavailable.');
  }
  const combatId = z.coerce.number().int().positive().parse(idText);
  if (!interaction.channelId) throw new Error('This combat control is unavailable outside a server channel.');
  const combat = getActiveCombatById(combatId);
  if (!combat || combat.guildId !== interaction.guildId || combat.channelId !== interaction.channelId) {
    throw new Error('This tracker does not belong to an active encounter in this channel.');
  }
  const campaign = getCampaignById(combat.campaignId);
  if (campaign.status !== 'ACTIVE' || campaign.activeChannelId !== interaction.channelId) {
    throw new Error('This campaign is paused or no longer active in this channel.');
  }
  const canManage = isCampaignDmOrAdmin(campaign, interaction.user.id, interaction.member);

  if (action === 'end') {
    if (!canManage) throw new Error('Only this campaign’s DM or an Admin can end combat.');
    endCombat(combatId);
    await interaction.update({
      embeds: [createEmbed('Combat ended', 'The encounter has ended.')],
      components: [trackerButtons(combatId, true)],
    });
  } else {
    const currentTurnOwner = getActiveCombatCharacterOwner(campaign.id);
    if (!canManage && currentTurnOwner !== interaction.user.id) {
      throw new Error('Only the DM, an Admin, or the player whose character has the active turn can advance or rewind combat.');
    }
    const updated = changeTurn(combatId, action === 'next_turn' ? 1 : -1);
    await interaction.update({
      embeds: [trackerEmbed(updated)],
      components: [trackerButtons(combatId)],
    });
  }
  return true;
}
