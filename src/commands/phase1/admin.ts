import fs from 'node:fs';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  AttachmentBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import type { BotCommand } from '../types.js';
import { sqlite, databasePath } from '../../db/index.js';
import { findActiveCampaign, pauseCampaign } from '../../services/campaignService.js';
import { endCombat, getActiveCombatInChannel } from '../../services/combatService.js';
import { getVoiceStatus } from '../../services/voiceService.js';
import { createEmbed, fitEmbedDescription } from '../../utils/embeds.js';
import { hasAdminAccess } from '../../utils/permissions.js';
import { getRecentLogs } from '../../utils/logger.js';

interface CountRow {
  count: number;
}

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName('admin')
    .setDescription('Administrative diagnostics and recovery')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) => sub.setName('status').setDescription('Show bot and database diagnostics'))
    .addSubcommand((sub) => sub.setName('ping').setDescription('Measure Discord, host, and SQLite latency'))
    .addSubcommand((sub) => sub.setName('logs').setDescription('Inspect recent warnings and errors')
      .addIntegerOption((option) => option.setName('count').setDescription('Entries to show (default 10, maximum 25)')
        .setMinValue(1).setMaxValue(25)))
    .addSubcommand((sub) => sub.setName('force-end-combat').setDescription('End combat in this channel'))
    .addSubcommand((sub) => sub.setName('force-pause-campaign').setDescription('Pause the active campaign in this channel')),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!hasAdminAccess(interaction.member)) throw new Error('This command requires the configured Admin role or server administrator permissions.');
    const action = interaction.options.getSubcommand();
    if (action === 'ping') {
      const acknowledgementStarted = performance.now();
      await interaction.deferReply({ ephemeral: true });
      const interactionRoundTripMs = performance.now() - acknowledgementStarted;

      const readStarted = performance.now();
      sqlite.prepare('SELECT COUNT(*) AS count FROM campaigns').get();
      const readMs = performance.now() - readStarted;
      const writeStarted = performance.now();
      const probeKey = `__admin_ping_${randomUUID()}`;
      sqlite.transaction(() => {
        sqlite.prepare('INSERT INTO bot_settings (key, value) VALUES (?, ?)').run(probeKey, '1');
        sqlite.prepare('DELETE FROM bot_settings WHERE key = ?').run(probeKey);
      })();
      const writeMs = performance.now() - writeStarted;
      const loads = os.loadavg().map((load) => load.toFixed(2)).join(' / ');
      const description = [
        `Discord WebSocket API: **${interaction.client.ws.ping} ms**`,
        `Interaction acknowledgement round-trip: **${interactionRoundTripMs.toFixed(1)} ms**`,
        `Host uptime: **${Math.floor(os.uptime() / 3600)}h ${Math.floor((os.uptime() % 3600) / 60)}m**`,
        `Host load average (1/5/15m): **${loads}**`,
        `SQLite read: **${readMs.toFixed(2)} ms**`,
        `SQLite write: **${writeMs.toFixed(2)} ms**`,
      ].join('\n');
      await interaction.editReply({ embeds: [createEmbed('Live Diagnostics', description)] });
      return;
    }

    if (action === 'logs') {
      const count = interaction.options.getInteger('count') ?? 10;
      const entries = getRecentLogs(count);
      const text = entries.map((entry) => [
        `${entry.timestamp} [${entry.level}] [${entry.source}] ${entry.message}`,
        entry.detail,
      ].filter(Boolean).join('\n')).join('\n\n') || 'No warning or error entries are currently stored.';
      if (text.length <= 3_800) {
        await interaction.reply({ embeds: [createEmbed('Recent Bot Logs', text)], ephemeral: true });
      } else {
        const attachment = new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: 'recent-bot-logs.txt' });
        await interaction.reply({
          embeds: [createEmbed('Recent Bot Logs', `${entries.length} entries attached as a text file.`)],
          files: [attachment],
          ephemeral: true,
        });
      }
      return;
    }

    if (action === 'status') {
      const memory = process.memoryUsage();
      const size = fs.existsSync(databasePath) ? fs.statSync(databasePath).size : 0;
      const voice = getVoiceStatus();
      const campaignCount = (sqlite.prepare('SELECT COUNT(*) AS count FROM campaigns').get() as CountRow).count;
      const characterCount = (sqlite.prepare('SELECT COUNT(*) AS count FROM characters').get() as CountRow).count;
      const uptimeSeconds = Math.floor(process.uptime());
      const uptime = `${Math.floor(uptimeSeconds / 3600)}h ${Math.floor((uptimeSeconds % 3600) / 60)}m ${uptimeSeconds % 60}s`;
      const toMb = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
      await interaction.reply({
        embeds: [createEmbed('Bot Diagnostics', [
          `Uptime: ${uptime}`,
          `WebSocket ping: ${interaction.client.ws.ping} ms`,
          `Memory: RSS ${toMb(memory.rss)} · Heap ${toMb(memory.heapUsed)}/${toMb(memory.heapTotal)}`,
          `SQLite file: ${toMb(size)}`,
          `Persistent voice: ${voice.connected ? 'connected' : voice.configured ? 'configured, reconnecting' : 'not configured'}${voice.channelId ? ` (<#${voice.channelId}>)` : ''}`,
          `Campaigns: ${campaignCount} · Characters: ${characterCount}`,
        ].join('\n'))],
        ephemeral: true,
      });
      return;
    }

    if (!interaction.guildId || !interaction.channelId) throw new Error('Recovery commands require a server text channel.');
    if (action === 'force-end-combat') {
      const combat = getActiveCombatInChannel(interaction.guildId, interaction.channelId);
      if (!combat) throw new Error('There is no active combat in this channel.');
      endCombat(combat.id);
      await interaction.reply({ embeds: [createEmbed('Combat force-ended', `Encounter ${combat.id} was closed by an Admin.`)], ephemeral: true });
      return;
    }
    const campaign = findActiveCampaign(interaction.guildId, interaction.channelId);
    if (!campaign) throw new Error('There is no active campaign in this channel.');
    const paused = pauseCampaign(campaign, 'Emergency admin override.');
    await interaction.reply({ embeds: [createEmbed('Campaign force-paused', `**${paused.name}** was paused by an Admin. This channel is unlocked.`)] });
  },
};

export default command;
