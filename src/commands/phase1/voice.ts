import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import type { BotCommand } from '../types.js';
import { getVoiceStatus, joinPersistentVoice, leavePersistentVoice } from '../../services/voiceService.js';
import { hasAdminAccess } from '../../utils/permissions.js';
import { createEmbed } from '../../utils/embeds.js';

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName('voice')
    .setDescription('Manage the persistent voice connection')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) => sub.setName('join').setDescription('Keep the bot connected to a voice channel')
      .addChannelOption((option) => option.setName('channel').setDescription('Voice channel; defaults to your current channel')
        .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)))
    .addSubcommand((sub) => sub.setName('leave').setDescription('Disconnect and clear the saved voice channel')),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild) throw new Error('Voice commands can only be used in a server.');
    if (!hasAdminAccess(interaction.member)) throw new Error('Only configured Admin-role members or server administrators can manage persistent voice.');

    if (interaction.options.getSubcommand() === 'leave') {
      leavePersistentVoice();
      await interaction.reply({ embeds: [createEmbed('Voice disconnected', 'The persistent voice connection was disconnected and cleared.')], ephemeral: true });
      return;
    }

    const selected = interaction.options.getChannel('channel');
    let channelId = selected?.id ?? null;
    if (!channelId) {
      const member = await interaction.guild.members.fetch(interaction.user.id);
      channelId = member.voice.channelId;
    }
    if (!channelId) throw new Error('Join a voice channel first or specify one with `/voice join channel`.');
    await joinPersistentVoice(interaction.guild, channelId);
    await interaction.reply({ embeds: [createEmbed('Persistent voice connected', `The bot will remain connected to <#${channelId}> and retry after disconnects.`)], ephemeral: true });
  },
};

export default command;
