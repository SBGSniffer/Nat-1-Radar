import { REST, Routes } from 'discord.js';
import { env } from './config/env.js';
import { commands } from './commands/index.js';
import { logger } from './utils/logger.js';

const rest = new REST({ version: '10' }).setToken(env.DISCORD_TOKEN);
const route = env.DEV_GUILD_ID
  ? Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DEV_GUILD_ID)
  : Routes.applicationCommands(env.DISCORD_CLIENT_ID);

try {
  await rest.put(route, { body: commands.map((command) => command.data.toJSON()) });
  logger.info(`Deployed ${commands.length} slash commands${env.DEV_GUILD_ID ? ' to the development guild' : ' globally'}.`);
} catch (error: unknown) {
  logger.error('Slash command deployment failed', error, 'commands:deploy');
  throw error;
}
