import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import type { BotCommand } from '../types.js';
import {
  addCombatant,
  endCombat,
  getActiveCombat,
  getCombatants,
  removeCombatant,
  setTrackerMessage,
  startCombat,
  toggleCondition,
} from '../../services/combatService.js';
import { CONDITIONS } from '../../utils/constants.js';
import { createEmbed } from '../../utils/embeds.js';
import { trackerButtons, trackerEmbed } from '../../utils/combatTracker.js';
import { getActiveCampaign } from '../../services/campaignService.js';
import { isCampaignDmOrAdmin, requireCampaignAccess } from '../../utils/campaignAccess.js';
import { getCharacter } from '../../services/characterService.js';

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName('combat')
    .setDescription('Manage the encounter in this channel')
    .addSubcommand((sub) => sub.setName('start').setDescription('Start a new encounter'))
    .addSubcommand((sub) => sub.setName('add').setDescription('Add a player or monster')
      .addStringOption((option) => option.setName('name').setDescription('Combatant name').setRequired(true).setMaxLength(40))
      .addIntegerOption((option) => option.setName('initiative').setDescription('Initiative score').setRequired(true).setMinValue(-99).setMaxValue(999))
      .addIntegerOption((option) => option.setName('hp').setDescription('Hit points').setRequired(true).setMinValue(1).setMaxValue(99999))
      .addBooleanOption((option) => option.setName('is_player').setDescription('Is this a player character?').setRequired(true))
      .addStringOption((option) => option.setName('character_name').setDescription('Link your own campaign character').setMaxLength(40)))
    .addSubcommand((sub) => sub.setName('condition').setDescription('Toggle a condition on a combatant')
      .addStringOption((option) => option.setName('name').setDescription('Combatant name').setRequired(true).setMaxLength(40))
      .addStringOption((option) => {
        option.setName('condition').setDescription('Condition').setRequired(true);
        for (const condition of CONDITIONS) option.addChoices({ name: condition, value: condition });
        return option;
      }))
    .addSubcommand((sub) => sub.setName('remove').setDescription('Remove a combatant')
      .addStringOption((option) => option.setName('name').setDescription('Combatant name').setRequired(true).setMaxLength(40)))
    .addSubcommand((sub) => sub.setName('end').setDescription('End the encounter')),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.channelId) throw new Error('Combat commands can only be used in a server channel.');
    if (!interaction.channel?.isTextBased()) throw new Error('Combat trackers require a server text channel.');
    const campaign = getActiveCampaign(interaction.guildId, interaction.channelId);
    requireCampaignAccess(campaign, interaction.user.id, interaction.member);
    const action = interaction.options.getSubcommand();
    if (action === 'start') {
      const combat = startCombat(campaign.id, interaction.guildId, interaction.channelId);
      await interaction.reply({ embeds: [trackerEmbed(combat)], components: [trackerButtons(combat.id)] });
      const message = await interaction.fetchReply();
      setTrackerMessage(combat.id, message.id);
      return;
    }

    const combat = getActiveCombat(campaign.id, interaction.guildId, interaction.channelId);
    if (action === 'add') {
      const name = z.string().trim().min(1).max(40).parse(interaction.options.getString('name', true));
      const characterName = interaction.options.getString('character_name');
      const linkedCharacter = characterName
        ? getCharacter(campaign.id, interaction.guildId, interaction.user.id, characterName)
        : undefined;
      addCombatant(combat.id, {
        name,
        initiative: interaction.options.getInteger('initiative', true),
        hp: interaction.options.getInteger('hp', true),
        isPlayer: interaction.options.getBoolean('is_player', true),
        userId: interaction.user.id,
        ...(linkedCharacter ? { characterId: linkedCharacter.id } : {}),
      });
      await interaction.reply({ embeds: [createEmbed('Combatant added', `**${name}** joined the encounter.`)], ephemeral: true });
      await refreshTracker(interaction, campaign.id, interaction.guildId, interaction.channelId, combat.id);
      return;
    }
    if (action === 'condition') {
      requireDmOrAdmin(campaign, interaction.user.id, interaction.member);
      const name = z.string().trim().min(1).max(40).parse(interaction.options.getString('name', true));
      const condition = interaction.options.getString('condition', true);
      const validCondition = CONDITIONS.find((candidate) => candidate === condition);
      if (!validCondition) throw new Error('Choose a valid condition.');
      const added = toggleCondition(combat.id, name, validCondition);
      await interaction.reply({ embeds: [createEmbed('Condition updated', `${name}: **${validCondition}** ${added ? 'added' : 'removed'}.`)], ephemeral: true });
      await refreshTracker(interaction, campaign.id, interaction.guildId, interaction.channelId, combat.id);
      return;
    }
    if (action === 'remove') {
      requireDmOrAdmin(campaign, interaction.user.id, interaction.member);
      const name = z.string().trim().min(1).max(40).parse(interaction.options.getString('name', true));
      removeCombatant(combat.id, name);
      await interaction.reply({ embeds: [createEmbed('Combatant removed', `**${name}** left the encounter.`)], ephemeral: true });
      await refreshTracker(interaction, campaign.id, interaction.guildId, interaction.channelId, combat.id);
      return;
    }
    requireDmOrAdmin(campaign, interaction.user.id, interaction.member);
    endCombat(combat.id);
    const roster = getCombatants(combat.id);
    await interaction.reply({ embeds: [createEmbed('Combat ended', `Encounter ended with ${roster.length} combatant${roster.length === 1 ? '' : 's'}.`)], ephemeral: true });
    await disableTracker(interaction, combat.id, combat.messageId);
  },
};

async function refreshTracker(interaction: ChatInputCommandInteraction, campaignId: number, guildId: string, channelId: string, combatId: number): Promise<void> {
  const combat = getActiveCombat(campaignId, guildId, channelId);
  if (combat.id !== combatId || !combat.messageId) return;
  const channel = interaction.channel;
  if (!channel || !('messages' in channel)) throw new Error('Could not access the combat tracker message.');
  const message = await channel.messages.fetch(combat.messageId);
  await message.edit({ embeds: [trackerEmbed(combat)], components: [trackerButtons(combat.id)] });
}

function requireDmOrAdmin(
  campaign: ReturnType<typeof getActiveCampaign>,
  userId: string,
  member: ChatInputCommandInteraction['member'],
): void {
  if (!isCampaignDmOrAdmin(campaign, userId, member)) {
    throw new Error('Only this campaign’s DM or an Admin can manage combat conditions, remove combatants, or end combat.');
  }
}

async function disableTracker(interaction: ChatInputCommandInteraction, combatId: number, messageId: string | null): Promise<void> {
  const channel = interaction.channel;
  if (!messageId) return;
  if (!channel || !('messages' in channel)) throw new Error('Could not access the combat tracker message.');
  const message = await channel.messages.fetch(messageId);
  await message.edit({ components: [trackerButtons(combatId, true)] });
}

export default command;
