import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import type { BotCommand } from '../types.js';
import { getCharacter, updateCharacter } from '../../services/characterService.js';
import { getActiveCampaign } from '../../services/campaignService.js';
import { requireCampaignAccess } from '../../utils/campaignAccess.js';
import { createEmbed, hpBar } from '../../utils/embeds.js';

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName('hp')
    .setDescription('Update your active character hit points')
    .addSubcommand((sub) => sub.setName('damage').setDescription('Take damage')
      .addIntegerOption((option) => option.setName('amount').setDescription('Damage amount').setRequired(true).setMinValue(0).setMaxValue(9999))
      .addStringOption((option) => option.setName('character_name').setDescription('Character name')))
    .addSubcommand((sub) => sub.setName('heal').setDescription('Restore hit points')
      .addIntegerOption((option) => option.setName('amount').setDescription('Healing amount').setRequired(true).setMinValue(0).setMaxValue(9999))
      .addStringOption((option) => option.setName('character_name').setDescription('Character name')))
    .addSubcommand((sub) => sub.setName('temp').setDescription('Set temporary hit points')
      .addIntegerOption((option) => option.setName('amount').setDescription('Temporary HP').setRequired(true).setMinValue(0).setMaxValue(9999))
      .addStringOption((option) => option.setName('character_name').setDescription('Character name'))),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.channelId) throw new Error('This command can only be used in a server channel.');
    const campaign = getActiveCampaign(interaction.guildId, interaction.channelId);
    requireCampaignAccess(campaign, interaction.user.id, interaction.member);
    const name = interaction.options.getString('character_name') ?? undefined;
    const character = getCharacter(campaign.id, interaction.guildId, interaction.user.id, name);
    const amount = z.number().int().nonnegative().parse(interaction.options.getInteger('amount', true));
    const action = interaction.options.getSubcommand();
    const updated = action === 'temp'
      ? updateCharacter(character, { tempHp: amount })
      : updateCharacter(character, {
        currentHp: action === 'heal'
          ? Math.min(character.maxHp, character.currentHp + amount)
          : Math.max(0, character.currentHp - Math.max(0, amount - character.tempHp)),
        ...(action === 'damage' ? { tempHp: Math.max(0, character.tempHp - amount) } : {}),
      });
    await interaction.reply({ embeds: [createEmbed(`${updated.name} — ${action}`, `${hpBar(updated.currentHp, updated.maxHp)}${updated.tempHp > 0 ? `\nTemporary HP: ${updated.tempHp}` : ''}`)], ephemeral: true });
  },
};

export default command;
