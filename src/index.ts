import { Client, GatewayIntentBits } from 'discord.js';
import { env } from './config/env.js';
import { sqlite } from './db/index.js';
import { migrateDatabase } from './db/migrate.js';
import { registerInteractionCreateEvent } from './events/interactionCreate.js';
import { registerReadyEvent } from './events/ready.js';
import { shutdownVoiceService } from './services/voiceService.js';
import { logger, setErrorAlertClient } from './utils/logger.js';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

setErrorAlertClient(client);

let shutdownStarted = false;
let fatalShutdownScheduled = false;
function shutdown(): void {
  if (shutdownStarted) return;
  shutdownStarted = true;
  shutdownVoiceService();
  client.destroy();
  sqlite.close();
}

process.on('unhandledRejection', (reason: unknown) => {
  logger.error('Unhandled promise rejection', reason, 'process:unhandledRejection');
});
process.on('uncaughtException', (error: Error, origin: NodeJS.UncaughtExceptionOrigin) => {
  logger.error(`Uncaught exception (${origin})`, error, 'process:uncaughtException');
  if (fatalShutdownScheduled) return;
  fatalShutdownScheduled = true;
  setTimeout(() => {
    shutdown();
    process.exit(1);
  }, 5_000);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    logger.info(`Received ${signal}; shutting down.`);
    shutdown();
  });
}

migrateDatabase();
registerReadyEvent(client);
registerInteractionCreateEvent(client);

client.on('error', (error: Error) => logger.error('Discord client error', error, 'discord:client'));

await client.login(env.DISCORD_TOKEN);
