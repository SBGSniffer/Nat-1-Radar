import { inspect } from 'node:util';
import { EmbedBuilder, type Client } from 'discord.js';
import { env } from '../config/env.js';
import { DND_COLORS } from './constants.js';

export type LogLevel = 'WARN' | 'ERROR';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  source: string;
  message: string;
  detail: string;
}

const LOG_CAPACITY = 25;
const ALERT_INTERVAL_MS = 5_000;
const MAX_STORED_DETAIL_LENGTH = 4_000;
const MAX_ALERT_DESCRIPTION_LENGTH = 3_800;
const logBuffer: Array<LogEntry | undefined> = new Array(LOG_CAPACITY);
let writeIndex = 0;
let storedCount = 0;
let alertClient: Client | null = null;
let nextAlertAt = 0;

function truncate(value: string, maxLength: number): string {
  return value.length <= maxLength ? value : `${value.slice(0, maxLength - 3)}...`;
}

function formatDetail(detail: unknown): string {
  if (detail instanceof Error) return detail.stack ?? `${detail.name}: ${detail.message}`;
  if (typeof detail === 'string') return detail;
  if (detail === undefined) return '';
  return inspect(detail, { depth: 3, breakLength: 120, maxArrayLength: 30 });
}

function buildEntry(level: LogLevel, message: string, detail: unknown, source: string): LogEntry {
  return {
    timestamp: new Date().toISOString(),
    level,
    source: truncate(source, 120),
    message: truncate(message, 500),
    detail: truncate(formatDetail(detail), MAX_STORED_DETAIL_LENGTH),
  };
}

function writeToConsole(entry: LogEntry): void {
  const line = `${entry.timestamp} [${entry.level}] [${entry.source}] ${entry.message}`;
  const output = entry.detail ? `${line}\n${entry.detail}` : line;
  if (entry.level === 'ERROR') console.error(output);
  else console.warn(output);
}

function addToBuffer(entry: LogEntry): void {
  logBuffer[writeIndex] = entry;
  writeIndex = (writeIndex + 1) % LOG_CAPACITY;
  storedCount = Math.min(storedCount + 1, LOG_CAPACITY);
}

function alertDescription(entry: LogEntry): string {
  const detail = entry.detail.replace(/```/g, "'''");
  return truncate([
    `**Source:** ${entry.source}`,
    `**Time:** ${entry.timestamp}`,
    `**Message:** ${entry.message}`,
    detail ? `\n\`\`\`\n${detail}\n\`\`\`` : '',
  ].join('\n'), MAX_ALERT_DESCRIPTION_LENGTH);
}

async function sendErrorAlert(entry: LogEntry): Promise<void> {
  if (!alertClient || !env.ERROR_LOG_CHANNEL_ID) return;
  const now = Date.now();
  if (now < nextAlertAt) return;
  nextAlertAt = now + ALERT_INTERVAL_MS;

  try {
    const channel = await alertClient.channels.fetch(env.ERROR_LOG_CHANNEL_ID);
    if (!channel?.isSendable()) {
      console.error(`${new Date().toISOString()} [ERROR] [logger] Error log channel is missing or cannot receive messages.`);
      return;
    }
    const embed = new EmbedBuilder()
      .setColor(DND_COLORS.error)
      .setTitle('Bot Error Alert')
      .setDescription(alertDescription(entry))
      .setTimestamp();
    await channel.send({ embeds: [embed] });
  } catch (error: unknown) {
    console.error(`${new Date().toISOString()} [ERROR] [logger] Could not send error alert: ${formatDetail(error)}`);
  }
}

function log(level: LogLevel, message: string, detail?: unknown, source = 'app'): void {
  const entry = buildEntry(level, message, detail, source);
  addToBuffer(entry);
  writeToConsole(entry);
  if (level === 'ERROR') void sendErrorAlert(entry);
}

export function setErrorAlertClient(client: Client): void {
  alertClient = client;
}

export function getRecentLogs(count = 10): LogEntry[] {
  const requestedCount = Math.max(0, Math.min(LOG_CAPACITY, Math.floor(count)));
  const result: LogEntry[] = [];
  for (let offset = 0; offset < Math.min(requestedCount, storedCount); offset += 1) {
    const index = (writeIndex - 1 - offset + LOG_CAPACITY) % LOG_CAPACITY;
    const entry = logBuffer[index];
    if (entry) result.push(entry);
  }
  return result.reverse();
}

export const logger = {
  info(message: string, source = 'app'): void {
    console.info(`${new Date().toISOString()} [INFO] [${source}] ${message}`);
  },
  warn(message: string, detail?: unknown, source = 'app'): void {
    log('WARN', message, detail, source);
  },
  error(message: string, detail?: unknown, source = 'app'): void {
    log('ERROR', message, detail, source);
  },
};
