# Nat 1 Radar

A lightweight, self-hosted Discord companion for D&D 5e campaigns, combat, and character tracking.

## Key Features

- **Advanced Dice Rolling** — roll standard and keep/drop dice expressions with readable results.
- **Interactive Combat Tracker** — manage initiative, turns, combatants, and conditions with buttons.
- **Multi-Campaign Session Lock & Join Codes** — keep campaign state separate, invite players, and prevent overlapping sessions in a channel.
- **Character HP & Spell Slot Management** — track hit points, temporary HP, armor class, and spell slots.
- **Persistent 24/7 Voice Presence** — configure a voice connection that automatically reconnects and returns after restarts.
- **Admin Diagnostics** — inspect bot, host, and database health, review recent logs, and recover stuck sessions.

## Slash Commands

| Command | Description |
| --- | --- |
| `/roll` | Roll dice with optional label and private results. |
| `/combat start` | Start an encounter and post its interactive tracker. |
| `/combat add` | Add a player or monster to the encounter. |
| `/combat condition` | Add or remove a condition on a combatant. |
| `/combat remove` | Remove a combatant from the encounter. |
| `/combat end` | End the encounter. |
| `/character create` | Create a character with HP, AC, and optional spell slots. |
| `/character view` | View a character sheet summary. |
| `/character delete` | Delete one of your characters. |
| `/hp damage` | Apply damage to a character. |
| `/hp heal` | Restore a character's HP. |
| `/hp temp` | Set temporary HP. |
| `/spell use` | Use a spell slot. |
| `/spell recover` | Recover a spell slot. |
| `/spell long-rest` | Restore HP and spell slots. |
| `/spell status` | View remaining spell slots. |
| `/campaign create` | Create and activate a campaign in the current channel. |
| `/campaign join` | Join a campaign using its code or name. |
| `/campaign leave` | Leave a campaign party. |
| `/campaign pause` | Save session notes and unlock the channel. |
| `/campaign end` | End a campaign. |
| `/campaign resume` | Resume a campaign in the current channel. |
| `/campaign status` | View the campaign active in the current channel. |
| `/campaign list` | List campaigns in the server. |
| `/voice join` | Configure persistent voice presence in a voice channel. Admin only. |
| `/voice leave` | Disconnect and clear persistent voice settings. Admin only. |
| `/admin status` | View uptime, resource usage, database size, and campaign totals. Admin only. |
| `/admin ping` | View Discord, host, and database latency diagnostics. Admin only. |
| `/admin logs` | Review recent warning and error logs. Admin only. |
| `/admin force-end-combat` | End a stuck encounter in the current channel. Admin only. |
| `/admin force-pause-campaign` | Pause the active campaign in the current channel. Admin only. |

## Quick Start

### Prerequisites

- Node.js 22 LTS and npm
- A Discord application and bot token

Clone the project and install dependencies:

```sh
git clone <repository-url>
cd Nat-1-Radar
npm install
```

Create a `.env` file from the example:

```sh
cp .env.example .env
```

Set `DISCORD_TOKEN` and `DISCORD_CLIENT_ID` in `.env`. Optionally configure `DEV_GUILD_ID` for guild-scoped command deployment, `ADMIN_ROLE_ID` for a trusted admin role, `ERROR_LOG_CHANNEL_ID` for error alerts, and `DATABASE_URL` for the SQLite file location.

Register the slash commands and start the bot:

```sh
npm run deploy
npm run start
```

## Tech Stack

- TypeScript with strict type checking
- discord.js v14
- SQLite via better-sqlite3 and Drizzle ORM
- Node.js with `tsx`
