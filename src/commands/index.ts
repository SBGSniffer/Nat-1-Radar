import type { BotCommand } from './types.js';
import character from './phase1/character.js';
import combat from './phase1/combat.js';
import hp from './phase1/hp.js';
import roll from './phase1/roll.js';
import spell from './phase1/spell.js';
import campaign from './phase1/campaign.js';
import voice from './phase1/voice.js';
import admin from './phase1/admin.js';

export const commands: BotCommand[] = [roll, combat, character, hp, spell, campaign, voice, admin];
