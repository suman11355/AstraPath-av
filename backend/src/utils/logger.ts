/* Minimal structured logger. In production swap out for winston/pino. */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

class Logger {
  constructor(private level: LogLevel = 'info') {}

  setLevel(level: LogLevel) {
    this.level = level;
  }

  private emit(level: LogLevel, msg: string, meta?: Record<string, unknown>) {
    if (LEVELS[level] < LEVELS[this.level]) return;
    const ts = new Date().toISOString();
    const line = `[${ts}] [${level.toUpperCase()}] ${msg}${meta ? ' ' + JSON.stringify(meta) : ''}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }

  debug(msg: string, meta?: Record<string, unknown>) {
    this.emit('debug', msg, meta);
  }
  info(msg: string, meta?: Record<string, unknown>) {
    this.emit('info', msg, meta);
  }
  warn(msg: string, meta?: Record<string, unknown>) {
    this.emit('warn', msg, meta);
  }
  error(msg: string, meta?: Record<string, unknown>) {
    this.emit('error', msg, meta);
  }
}

export const logger = new Logger();

export interface AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;
}

export function httpError(statusCode: number, code: string, message: string, details?: unknown): AppError {
  const err = new Error(message) as AppError;
  err.statusCode = statusCode;
  err.code = code;
  err.details = details;
  return err;
}