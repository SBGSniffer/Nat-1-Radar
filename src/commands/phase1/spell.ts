import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { BotCommand } from '../types.js';
import { getCharacter, parseSpellSlots, updateCharacter } from '../../services/characterService.js';
import { createEmbed, hpBar } from '../../utils/embeds.js';
import { DND_EMOJIS } from '../../utils/constants.js';
import { getActiveCampaign } from '../../services/campaignService.js';
import { requireCampaignAccess } from '../../utils/campaignAccess.js';

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName('spell')
    .setDescription('Track spell slots and rests')
    .addSubcommand((sub) => sub.setName('use').setDescription('Use a spell slot')
      .addIntegerOption((option) => option.setName('level').setDescription('Spell slot level').setRequired(true).setMinValue(1).setMaxValue(9))
      .addStringOption((option) => option.setName('character_name').setDescription('Character name')))
    .addSubcommand((sub) => sub.setName('recover').setDescription('Recover a spell slot')
      .addIntegerOption((option) => option.setName('level').setDescription('Spell slot level').setRequired(true).setMinValue(1).setMaxValue(9))
      .addStringOption((option) => option.setName('character_name').setDescription('Character name')))
    .addSubcommand((sub) => sub.setName('long-rest').setDescription('Restore HP and all spell slots')
      .addStringOption((option) => option.setName('character_name').setDescription('Character name')))
    .addSubcommand((sub) => sub.setName('status').setDescription('View remaining spell slots')
      .addStringOption((option) => option.setName('character_name').setDescription('Character name'))),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.channelId) throw new Error('This command can only be used in a server channel.');
    const campaign = getActiveCampaign(interaction.guildId, interaction.channelId);
    requireCampaignAccess(campaign, interaction.user.id, interaction.member);
    const character = getCharacter(campaign.id, interaction.guildId, interaction.user.id, interaction.options.getString('character_name') ?? undefined);
    const action = interaction.options.getSubcommand();
    const slots = parseSpellSlots(character.spellSlotsJson);
    if (action === 'long-rest') {
      for (const slot of Object.values(slots)) slot.used = 0;
      const updated = updateCharacter(character, { currentHp: character.maxHp, tempHp: 0, spellSlotsJson: JSON.stringify(slots) });
      await interaction.reply({ embeds: [createEmbed('Long rest complete', `**${updated.name}** is fully restored.\n${hpBar(updated.currentHp, updated.maxHp)}`)], ephemeral: true });
      return;
    }
    if (action === 'status') {
      const summary = Object.entries(slots).sort(([a], [b]) => Number(a) - Number(b))
        .map(([level, slot]) => `Level ${level}: ${Math.max(0, slot.max - slot.used)}/${slot.max}`).join('\n') || 'No spell slots configured.';
      await interaction.reply({ embeds: [createEmbed(`${DND_EMOJIS.spell} ${character.name} Spell Slots`, summary)], ephemeral: true });
      return;
    }
    const level = interaction.options.getInteger('level', true);
    const slot = slots[level];
    if (!slot) throw new Error(`No level ${level} spell slots are configured for ${character.name}.`);
    if (action === 'use') {
      if (slot.used >= slot.max) throw new Error(`No level ${level} spell slots remain.`);
      slot.used += 1;
    } else {
      if (slot.used <= 0) throw new Error(`No level ${level} spell slot is currently spent.`);
      slot.used -= 1;
    }
    updateCharacter(character, { spellSlotsJson: JSON.stringify(slots) });
    await interaction.reply({ embeds: [createEmbed('Spell slot updated', `${character.name}: level ${level} has **${slot.max - slot.used}/${slot.max}** remaining.`)], ephemeral: true });
  },
};

export default command;
