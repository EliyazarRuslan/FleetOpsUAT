type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: string;
  correlationId?: string;
  userId?: number;
  module?: string;
  duration?: number;
  [key: string]: unknown;
}

function createLogger(module: string) {
  const log = (level: LogLevel, message: string, meta?: Record<string, unknown>) => {
    const entry: LogEntry = {
      level,
      message,
      timestamp: new Date().toISOString(),
      module,
      ...meta,
    };

    if (process.env.NODE_ENV === 'production') {
      // JSON structured logging for production — parseable by log aggregators
      const out = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      out(JSON.stringify(entry));
    } else {
      // Human-readable for development
      const prefix = `[${entry.module}]`;
      const out = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      out(prefix, message, meta || '');
    }
  };

  return {
    debug: (msg: string, meta?: Record<string, unknown>) => log('debug', msg, meta),
    info: (msg: string, meta?: Record<string, unknown>) => log('info', msg, meta),
    warn: (msg: string, meta?: Record<string, unknown>) => log('warn', msg, meta),
    error: (msg: string, meta?: Record<string, unknown>) => log('error', msg, meta),
  };
}

export { createLogger };
export type { LogEntry };
