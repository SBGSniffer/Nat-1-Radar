import { Events, type Client, type Interaction } from 'discord.js';
import { commands } from '../commands/index.js';
import { handleCombatButton } from '../components/buttons/combat.js';
import { logger } from '../utils/logger.js';
import { errorEmbed } from '../utils/embeds.js';

export function registerInteractionCreateEvent(client: Client): void {
  client.on(Events.InteractionCreate, (interaction: Interaction) => {
    void routeInteraction(interaction).catch((error: unknown) => {
      logger.error('Failed to respond to interaction', error, interactionSource(interaction));
    });
  });
}

function interactionSource(interaction: Interaction): string {
  if (interaction.isChatInputCommand()) return `command:/${interaction.commandName}`;
  if (interaction.isButton()) return `button:${interaction.customId}`;
  return `interaction:${interaction.type}`;
}

async function routeInteraction(interaction: Interaction): Promise<void> {
  try {
    if (interaction.isChatInputCommand()) {
      const command = commands.find((candidate) => candidate.data.name === interaction.commandName);
      if (!command) throw new Error(`Command "${interaction.commandName}" is not registered.`);
      await command.execute(interaction);
      return;
    }
    if (interaction.isButton()) {
      const handled = await handleCombatButton(interaction);
      if (!handled) return;
    }
  } catch (error: unknown) {
    logger.error('Interaction failed', error, interactionSource(interaction));
    const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
    const payload = { embeds: [errorEmbed(message)], ephemeral: true };
    if (interaction.isRepliable()) {
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
      else await interaction.reply(payload);
    }
  }
}
