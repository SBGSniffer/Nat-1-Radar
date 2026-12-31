import { Events, type Client } from 'discord.js';
import { logger } from '../utils/logger.js';
import { restoreSavedVoice } from '../services/voiceService.js';

export function registerReadyEvent(client: Client): void {
  client.once(Events.ClientReady, (readyClient) => {
    logger.info(`Logged in as ${readyClient.user.tag}`);
    readyClient.user.setActivity('D&D 5e campaigns');
    void restoreSavedVoice(client).catch((error: unknown) => {
      logger.error('Could not restore the saved voice connection', error, 'voice:startup');
    });
  });
}
