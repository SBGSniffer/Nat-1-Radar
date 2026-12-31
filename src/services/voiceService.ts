import {
  entersState,
  joinVoiceChannel,
  VoiceConnectionStatus,
  type VoiceConnection,
} from '@discordjs/voice';
import type { Client, Guild } from 'discord.js';
import { sqlite } from '../db/index.js';
import { logger } from '../utils/logger.js';

const GUILD_SETTING = 'voiceGuildId';
const CHANNEL_SETTING = 'voiceChannelId';
const RETRY_DELAY_MS = 5_000;
const RECONNECT_WAIT_MS = 15_000;

export interface VoiceStatus {
  configured: boolean;
  connected: boolean;
  guildId: string | null;
  channelId: string | null;
}

let managedConnection: VoiceConnection | null = null;
let reconnecting = false;
let shuttingDown = false;

function getSetting(key: string): string | null {
  const row = sqlite.prepare('SELECT value FROM bot_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function setSetting(key: string, value: string): void {
  sqlite.prepare(`
    INSERT INTO bot_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

function createConnection(guild: Guild, channelId: string): VoiceConnection {
  const connection = joinVoiceChannel({
    channelId,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false,
  });
  managedConnection = connection;
  connection.on('error', (error: Error) => logger.error('Voice connection error', error, 'voice:connection'));
  connection.on(VoiceConnectionStatus.Disconnected, () => {
    if (managedConnection !== connection || reconnecting) return;
    startRecovery(guild, channelId, connection);
  });
  return connection;
}

function startRecovery(guild: Guild, channelId: string, connection?: VoiceConnection): void {
  if (reconnecting) return;
  reconnecting = true;
  void recoverConnection(guild, channelId, connection)
    .catch((error: unknown) => logger.error('Voice reconnection failed', error, 'voice:reconnect'))
    .finally(() => { reconnecting = false; });
}

async function recoverConnection(guild: Guild, channelId: string, connection?: VoiceConnection): Promise<void> {
  if (connection) {
    try {
      await entersState(connection, VoiceConnectionStatus.Connecting, RECONNECT_WAIT_MS);
      if (managedConnection === connection) return;
    } catch {
      if (managedConnection !== connection || getSetting(CHANNEL_SETTING) !== channelId) return;
      connection.destroy();
      managedConnection = null;
    }
  }

  while (!shuttingDown && getSetting(GUILD_SETTING) === guild.id && getSetting(CHANNEL_SETTING) === channelId) {
    await new Promise<void>((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    try {
      const replacement = createConnection(guild, channelId);
      await entersState(replacement, VoiceConnectionStatus.Ready, RECONNECT_WAIT_MS);
      logger.info(`Reconnected to voice channel ${channelId}`);
      return;
    } catch (error: unknown) {
      logger.warn(`Voice reconnection attempt failed: ${String(error)}`, undefined, 'voice:reconnect');
      const current = managedConnection;
      current?.destroy();
      managedConnection = null;
    }
  }
}

export async function joinPersistentVoice(guild: Guild, channelId: string): Promise<void> {
  shuttingDown = false;
  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isVoiceBased()) throw new Error('Select a voice or stage channel in this server.');
  if (managedConnection && getSetting(GUILD_SETTING) === guild.id && getSetting(CHANNEL_SETTING) === channelId) {
    if (managedConnection.state.status === VoiceConnectionStatus.Ready) return;
    const current = managedConnection;
    try {
      await entersState(current, VoiceConnectionStatus.Ready, RECONNECT_WAIT_MS);
      return;
    } catch (error: unknown) {
      startRecovery(guild, channelId, current);
      throw new Error('The saved voice connection is recovering. Automatic reconnect will continue.', { cause: error });
    }
  }
  managedConnection?.destroy();
  setSetting(GUILD_SETTING, guild.id);
  setSetting(CHANNEL_SETTING, channelId);
  let connection: VoiceConnection | null = null;
  try {
    connection = createConnection(guild, channelId);
    await entersState(connection, VoiceConnectionStatus.Ready, RECONNECT_WAIT_MS);
  } catch (error: unknown) {
    connection?.destroy();
    if (managedConnection === connection) managedConnection = null;
    startRecovery(guild, channelId);
    throw new Error('Could not connect to the voice channel. The saved channel will be retried automatically.', { cause: error });
  }
}

export function leavePersistentVoice(): void {
  sqlite.prepare('DELETE FROM bot_settings WHERE key IN (?, ?)').run(GUILD_SETTING, CHANNEL_SETTING);
  managedConnection?.destroy();
  managedConnection = null;
}

export function shutdownVoiceService(): void {
  shuttingDown = true;
  managedConnection?.destroy();
  managedConnection = null;
}

export function getVoiceStatus(): VoiceStatus {
  const guildId = getSetting(GUILD_SETTING);
  const channelId = getSetting(CHANNEL_SETTING);
  return {
    configured: Boolean(guildId && channelId),
    connected: managedConnection?.state.status === VoiceConnectionStatus.Ready,
    guildId: guildId || null,
    channelId: channelId || null,
  };
}

export async function restoreSavedVoice(client: Client): Promise<void> {
  const guildId = getSetting(GUILD_SETTING);
  const channelId = getSetting(CHANNEL_SETTING);
  if (!guildId || !channelId) return;
  const guild = await client.guilds.fetch(guildId);
  await joinPersistentVoice(guild, channelId);
  logger.info(`Restored persistent voice connection in ${channelId}`);
}
