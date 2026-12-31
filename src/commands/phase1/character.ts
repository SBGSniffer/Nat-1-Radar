import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import type { BotCommand } from '../types.js';
import { createCharacter, deleteCharacter, getCharacter, listCharacters, parseSpellSlots } from '../../services/characterService.js';
import type { SpellSlots } from '../../services/characterService.js';
import { createEmbed, hpBar } from '../../utils/embeds.js';
import { DND_COLORS, DND_EMOJIS } from '../../utils/constants.js';
import { getActiveCampaign, getMemberCampaigns, setMemberCharacter } from '../../services/campaignService.js';
import { requireCampaignAccess } from '../../utils/campaignAccess.js';
import { hasAdminAccess } from '../../utils/permissions.js';

function readSlotMaxima(raw: string | null): SpellSlots {
  const slots: SpellSlots = {};
  if (!raw) return slots;
  const values: unknown = JSON.parse(raw);
  if (typeof values !== 'object' || values === null || Array.isArray(values)) {
    throw new Error('Spell slots must be a JSON object mapping levels 1–9 to counts.');
  }
  for (const [levelText, count] of Object.entries(values)) {
    const level = Number(levelText);
    if (!Number.isInteger(level) || level < 1 || level > 9 || typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > 20) {
      throw new Error('Spell slots must map levels 1–9 to counts from 0–20.');
    }
    slots[level] = { max: count, used: 0 };
  }
  return slots;
}

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName('character')
    .setDescription('Manage your campaign characters')
    .addSubcommand((sub) => sub.setName('create').setDescription('Create a character')
      .addStringOption((option) => option.setName('name').setDescription('Character name').setRequired(true).setMaxLength(40))
      .addIntegerOption((option) => option.setName('max_hp').setDescription('Maximum hit points').setRequired(true).setMinValue(1).setMaxValue(9999))
      .addIntegerOption((option) => option.setName('ac').setDescription('Armor class').setRequired(true).setMinValue(0).setMaxValue(99))
      .addStringOption((option) => option.setName('spell_slots').setDescription('Optional JSON, e.g. {"1":4,"2":2}').setMaxLength(200)))
    .addSubcommand((sub) => sub.setName('view').setDescription('View a character sheet')
      .addStringOption((option) => option.setName('name').setDescription('Character name')))
    .addSubcommand((sub) => sub.setName('delete').setDescription('Delete a character')
      .addStringOption((option) => option.setName('name').setDescription('Character name').setRequired(true))),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const guildId = interaction.guildId;
    if (!guildId || !interaction.channelId) throw new Error('This command can only be used in a server channel.');
    const campaign = getActiveCampaign(guildId, interaction.channelId);
    requireCampaignAccess(campaign, interaction.user.id, interaction.member);
    const action = interaction.options.getSubcommand();
    if (action === 'create') {
      if (!getMemberCampaigns(guildId, interaction.user.id).some((membership) => membership.id === campaign.id)) {
        throw new Error('Join this campaign before creating a character.');
      }
      const name = z.string().trim().min(1).max(40).parse(interaction.options.getString('name', true));
      const character = createCharacter({
        campaignId: campaign.id,
        guildId,
        userId: interaction.user.id,
        name,
        maxHp: interaction.options.getInteger('max_hp', true),
        ac: interaction.options.getInteger('ac', true),
        spellSlots: readSlotMaxima(interaction.options.getString('spell_slots')),
        isAdmin: hasAdminAccess(interaction.member),
      });
      setMemberCharacter(campaign.id, interaction.user.id, character.id);
      await interaction.reply({ embeds: [createEmbed('Character created', `**${character.name}** — ${hpBar(character.currentHp, character.maxHp)}\nAC ${character.ac}`)], ephemeral: true });
      return;
    }
    if (action === 'delete') {
      const name = z.string().trim().min(1).max(40).parse(interaction.options.getString('name', true));
      deleteCharacter(campaign.id, guildId, interaction.user.id, name);
      await interaction.reply({ embeds: [createEmbed('Character deleted', `**${name}** was removed.`)], ephemeral: true });
      return;
    }

    const character = getCharacter(campaign.id, guildId, interaction.user.id, interaction.options.getString('name') ?? undefined);
    const owned = listCharacters(campaign.id, guildId, interaction.user.id);
    const slotData = parseSpellSlots(character.spellSlotsJson);
    const slots = Object.entries(slotData).sort(([a], [b]) => Number(a) - Number(b))
      .map(([level, slot]) => `Level ${level}: ${Math.max(0, slot.max - slot.used)}/${slot.max}`).join('\n') || 'No spell slots configured.';
    const description = `${hpBar(character.currentHp, character.maxHp)}${character.tempHp > 0 ? ` (+${character.tempHp} temp)` : ''}\nAC ${character.ac}\n\n${DND_EMOJIS.spell} Spell slots\n${slots}${owned.length > 1 ? `\n\n${owned.length} characters on this account.` : ''}`;
    await interaction.reply({ embeds: [createEmbed(character.name, description, DND_COLORS.primary)], ephemeral: true });
  },
};

export default command;
