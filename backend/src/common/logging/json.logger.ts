import {
  Inject,
  Injectable,
  Optional,
  type LoggerService,
} from '@nestjs/common';
import { getCurrentRequestId } from './request-context.js';
import { sanitizeForLogging } from './sensitive-data.js';

export type JsonLogLevel = 'debug' | 'info' | 'warn' | 'error' | 'verbose';

export interface LogWriter {
  write(line: string): void;
}

export const LOG_WRITER = Symbol('LOG_WRITER');

/**
 * Structured JSON-lines logger.
 *
 * Every entry is a single JSON object containing at least `timestamp`,
 * `level` and `message`. When logging happens inside a request context the
 * `request_id` is added automatically. All values are sanitized before
 * serialization.
 */
@Injectable()
export class JsonLogger implements LoggerService {
  private readonly writer: LogWriter;

  constructor(@Optional() @Inject(LOG_WRITER) writer?: LogWriter) {
    this.writer = writer ?? process.stdout;
  }

  write(
    level: JsonLogLevel,
    message: unknown,
    context?: string,
    fields: Record<string, unknown> = {},
  ): void {
    const { request_id: explicitRequestId, ...rest } = fields;
    const requestId = explicitRequestId ?? getCurrentRequestId();

    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      ...(context ? { context } : {}),
      ...(requestId === undefined ? {} : { request_id: requestId }),
      message,
      ...rest,
    };

    this.writer.write(`${JSON.stringify(sanitizeForLogging(entry))}\n`);
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.writeFromNest('info', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.writeFromNest('error', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.writeFromNest('warn', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.writeFromNest('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.writeFromNest('verbose', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.writeFromNest('error', message, optionalParams);
  }

  private writeFromNest(
    level: JsonLogLevel,
    message: unknown,
    optionalParams: unknown[],
  ): void {
    if (level === 'error') {
      // NestJS calls `error(message, stack?, context?)`.
      const stack =
        typeof optionalParams[0] === 'string' ? optionalParams[0] : undefined;
      const context =
        typeof optionalParams[1] === 'string' ? optionalParams[1] : undefined;

      this.write(level, message, context, stack ? { stack } : undefined);
      return;
    }

    const strings = optionalParams.filter(
      (param): param is string => typeof param === 'string',
    );

    this.write(level, message, strings.at(-1));
  }
}
