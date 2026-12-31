import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import type { BotCommand } from '../types.js';
import { rollDice, type DiceResult } from '../../services/diceService.js';
import { createEmbed } from '../../utils/embeds.js';
import { DND_COLORS, DND_EMOJIS } from '../../utils/constants.js';

const formulaSchema = z.string().trim().min(1).max(100);

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName('roll')
    .setDescription('Roll dice using standard RPG notation')
    .addStringOption((option) => option.setName('formula').setDescription('For example: 1d20+5 or 4d6dl1').setRequired(true))
    .addStringOption((option) => option.setName('label').setDescription('Optional roll label').setMaxLength(80))
    .addBooleanOption((option) => option.setName('secret').setDescription('Only show this roll to you')),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const formula = formulaSchema.parse(interaction.options.getString('formula', true));
    let result: DiceResult;
    try {
      result = rollDice(formula);
    } catch (error: unknown) {
      throw new Error('Invalid dice formula. Use notation such as `1d20+5`, `2d20kh1`, or `4d6dl1`.', { cause: error });
    }
    const label = interaction.options.getString('label');
    const embed = createEmbed(`${DND_EMOJIS.dice} ${label ?? 'Dice Roll'}`, `Formula: \`${result.formula}\`\n${result.breakdown}\n\n**Total: ${result.total}**`, DND_COLORS.primary);
    await interaction.reply({ embeds: [embed], ephemeral: interaction.options.getBoolean('secret') ?? false });
  },
};

export default command;
