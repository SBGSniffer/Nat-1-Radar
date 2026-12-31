import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import type { BotCommand } from '../types.js';
import {
  createCampaign,
  endCampaign,
  findActiveCampaign,
  findCampaign,
  getActiveCampaignCombat,
  getActiveCampaign,
  getCampaignCombatState,
  getCampaignMembers,
  getCampaignMembersSummary,
  getMemberCampaigns,
  joinCampaign,
  leaveCampaign,
  listCampaigns,
  pauseCampaign,
  resumeCampaign,
} from '../../services/campaignService.js';
import { createEmbed, fitEmbedDescription } from '../../utils/embeds.js';
import { isCampaignDmOrAdmin } from '../../utils/campaignAccess.js';
import { parseSpellSlots } from '../../services/characterService.js';
import { setTrackerMessage } from '../../services/combatService.js';
import { trackerButtons, trackerEmbed } from '../../utils/combatTracker.js';
import { hasAdminAccess } from '../../utils/permissions.js';

const command: BotCommand = {
  data: new SlashCommandBuilder()
    .setName('campaign')
    .setDescription('Manage independent campaign sessions')
    .addSubcommand((sub) => sub.setName('create').setDescription('Create a campaign in this channel')
      .addStringOption((option) => option.setName('name').setDescription('Campaign name').setRequired(true).setMaxLength(80)))
    .addSubcommand((sub) => sub.setName('join').setDescription('Join a campaign by code or name')
      .addStringOption((option) => option.setName('code_or_name').setDescription('Join code (e.g. DND-X9A) or campaign name').setRequired(true).setMaxLength(80))
      .addStringOption((option) => option.setName('character_name').setDescription('Optional character to link').setMaxLength(40)))
    .addSubcommand((sub) => sub.setName('leave').setDescription('Leave a campaign party'))
    .addSubcommand((sub) => sub.setName('pause').setDescription('Save the session and unlock this channel')
      .addStringOption((option) => option.setName('session_notes').setDescription('Notes to save for the campaign').setMaxLength(1000)))
    .addSubcommand((sub) => sub.setName('end').setDescription('End this campaign'))
    .addSubcommand((sub) => sub.setName('resume').setDescription('Resume a paused campaign in this channel')
      .addStringOption((option) => option.setName('code_or_name').setDescription('Join code or campaign name').setRequired(true).setMaxLength(80)))
    .addSubcommand((sub) => sub.setName('status').setDescription('Show the active campaign in this channel'))
    .addSubcommand((sub) => sub.setName('list').setDescription('List guild campaigns')),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const guildId = interaction.guildId;
    const channelId = interaction.channelId;
    if (!guildId || !channelId) throw new Error('Campaign commands can only be used in a server channel.');
    const action = interaction.options.getSubcommand();
    if (action === 'create') {
      if (!interaction.channel?.isTextBased()) throw new Error('Create campaigns in a server text channel.');
      assertChannelFree(guildId, channelId);
      const name = z.string().trim().min(1).max(80).parse(interaction.options.getString('name', true));
      const campaign = createCampaign({
        guildId,
        channelId,
        dmUserId: interaction.user.id,
        name,
        isAdmin: hasAdminAccess(interaction.member),
      });
      await interaction.reply({
        embeds: [createEmbed('Campaign created', `**${campaign.name}** is active in this channel.\nJoin code: \`${campaign.joinCode}\`\nDM: <@${campaign.dmUserId}>`)],
        ephemeral: true,
      });
      return;
    }

    if (action === 'join') {
      const lookup = z.string().trim().min(1).max(80).parse(interaction.options.getString('code_or_name', true));
      const campaign = findCampaign(guildId, lookup);
      const characterName = interaction.options.getString('character_name');
      const membership = joinCampaign(campaign, interaction.user.id, characterName ?? undefined);
      const linkedCharacter = membership.characterId === null ? 'No character linked yet.' : 'Your character is linked.';
      await interaction.reply({ embeds: [createEmbed('Campaign joined', `You joined **${campaign.name}**. ${linkedCharacter}`)], ephemeral: true });
      return;
    }

    if (action === 'leave') {
      const active = findActiveCampaign(guildId, channelId);
      const memberships = active
        ? getMemberCampaigns(guildId, interaction.user.id).filter((campaign) => campaign.id === active.id)
        : getMemberCampaigns(guildId, interaction.user.id);
      if (memberships.length === 0) throw new Error(active ? 'You are not a member of this channel’s active campaign.' : 'You are not a member of a campaign.');
      if (memberships.length > 1) throw new Error('You belong to multiple campaigns. Run this command in the active campaign channel, or ask a DM to switch that campaign first.');
      const [campaign] = memberships;
      if (!campaign) throw new Error('Campaign membership could not be found.');
      leaveCampaign(campaign.id, interaction.user.id);
      await interaction.reply({ embeds: [createEmbed('Campaign left', `You left **${campaign.name}**.`)], ephemeral: true });
      return;
    }

    if (action === 'pause' || action === 'end') {
      const campaign = getActiveCampaign(guildId, channelId);
      if (!isCampaignDmOrAdmin(campaign, interaction.user.id, interaction.member)) {
        throw new Error('Only this campaign’s DM or an Admin can pause or end it.');
      }
      if (action === 'pause') {
        const notes = interaction.options.getString('session_notes') ?? undefined;
        const paused = pauseCampaign(campaign, notes);
        await interaction.reply({
          embeds: [createEmbed('Session Saved & Channel Unlocked', `**${paused.name}** is paused. The channel is now free for another campaign.${notes ? `\n\nSaved notes: ${notes}` : ''}`)],
        });
      } else {
        const ended = endCampaign(campaign);
        await interaction.reply({
          embeds: [createEmbed('Campaign ended', `**${ended.campaign.name}** has ended.\nParty members: ${getCampaignMembers(ended.campaign.id).length}\nActive combats ended: ${ended.combatCount}`)],
        });
      }
      return;
    }

    if (action === 'resume') {
      if (!interaction.channel?.isTextBased()) throw new Error('Resume campaigns in a server text channel.');
      assertChannelFree(guildId, channelId);
      const lookup = z.string().trim().min(1).max(80).parse(interaction.options.getString('code_or_name', true));
      const campaign = findCampaign(guildId, lookup);
      if (!isCampaignDmOrAdmin(campaign, interaction.user.id, interaction.member)) {
        throw new Error('Only this campaign’s DM or an Admin can resume it.');
      }
      const resumed = resumeCampaign(campaign, channelId);
      const summary = getCampaignMembers(resumed.id).map((member) => {
        if (member.characterName === null) return `<@${member.userId}> — no character linked`;
        const slotSummary = member.spellSlotsJson
          ? Object.entries(parseSpellSlots(member.spellSlotsJson))
            .sort(([left], [right]) => Number(left) - Number(right))
            .map(([level, slot]) => `L${level} ${Math.max(0, slot.max - slot.used)}/${slot.max}`)
            .join(', ')
          : '';
        return `<@${member.userId}> — **${member.characterName}**, HP ${member.currentHp}/${member.maxHp}${slotSummary ? ` · Slots ${slotSummary}` : ''}`;
      }).join('\n') || 'No registered party members.';
      const activeCombat = getActiveCampaignCombat(resumed.id);
      await interaction.reply({
        embeds: [
          createEmbed('Campaign resumed', fitEmbedDescription(`**${resumed.name}** is active in this channel.\nJoin code: \`${resumed.joinCode}\`${resumed.notes ? `\n\nSaved notes:\n${resumed.notes}` : ''}\n\nParty:\n${summary}\n\nCombat: ${getCampaignCombatState(resumed.id)}`)),
          ...(activeCombat ? [trackerEmbed(activeCombat)] : []),
        ],
        components: activeCombat ? [trackerButtons(activeCombat.id)] : [],
      });
      if (activeCombat) {
        const message = await interaction.fetchReply();
        setTrackerMessage(activeCombat.id, message.id);
      }
      return;
    }

    if (action === 'status') {
      const campaign = getActiveCampaign(guildId, channelId);
      const party = getCampaignMembersSummary(campaign.id);
      await interaction.reply({
        embeds: [createEmbed(`Campaign: ${campaign.name}`, fitEmbedDescription(`Join code: \`${campaign.joinCode}\`\nDM: <@${campaign.dmUserId}>\nStatus: **${campaign.status}**\n\nParty:\n${party}\n\nCombat: ${getCampaignCombatState(campaign.id)}`))],
        ephemeral: true,
      });
      return;
    }

    const entries = listCampaigns(guildId);
    const description = entries.map(({ campaign, memberCount }) => {
      const channel = campaign.status === 'ACTIVE' && campaign.activeChannelId
        ? ` in <#${campaign.activeChannelId}>`
        : '';
      return `**${campaign.name}** — ${campaign.status}${channel}\nDM: <@${campaign.dmUserId}> · ${memberCount} member(s) · \`${campaign.joinCode}\``;
    }).join('\n\n') || 'No campaigns have been created in this server.';
    await interaction.reply({ embeds: [createEmbed('Guild Campaigns', fitEmbedDescription(description))], ephemeral: true });
  },
};

function assertChannelFree(guildId: string, channelId: string): void {
  const occupied = findActiveCampaign(guildId, channelId);
  if (occupied) {
    throw new Error(`Channel is locked by **${occupied.name}**, DM <@${occupied.dmUserId}>. The current DM or an Admin must run /campaign pause or /campaign end first, or use a different free text channel.`);
  }
}

export default command;
