import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';
import { AppConfigService } from '../config/config.service.js';
import { JsonLogger } from '../logging/json.logger.js';

export interface DatabaseHealth {
  status: 'up' | 'down';
  latencyMs?: number;
  reason?: 'not_configured' | 'unreachable' | 'timeout';
}

const HEALTH_CHECK_TIMEOUT_MS = 3000;

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Database health check timed out')),
      timeoutMs,
    );
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

/**
 * Splits the schema query parameter out of the connection string: Prisma's pg
 * adapter takes the schema as an option while `pg` must not receive it.
 */
export function parseDatabaseUrl(url: string): {
  connectionString: string;
  schema: string;
} {
  const parsed = new URL(url);
  const schema = parsed.searchParams.get('schema') ?? 'public';
  parsed.searchParams.delete('schema');
  return { connectionString: parsed.toString(), schema };
}

/**
 * Owns the single PostgreSQL connection pool of the application.
 *
 * The Prisma client is created once and shared by every module; feature code
 * must not create its own clients. The connection is opened during Nest's
 * `onModuleInit` and closed on `onModuleDestroy`.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly client?: PrismaClient;
  private connected = false;

  constructor(
    config: AppConfigService,
    private readonly logger: JsonLogger,
  ) {
    const url = config.databaseUrl;
    if (!url) {
      return;
    }

    try {
      const { connectionString, schema } = parseDatabaseUrl(url);
      const adapter = new PrismaPg(
        {
          connectionString,
          max: 10,
          connectionTimeoutMillis: 5000,
        },
        { schema },
      );
      this.client = new PrismaClient({ adapter });
    } catch {
      // Never include the connection string (which contains credentials) or
      // the underlying error in the startup error.
      throw new Error(
        'Invalid DATABASE_URL: unable to initialize the PostgreSQL adapter.',
      );
    }
  }

  get isConfigured(): boolean {
    return this.client !== undefined;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  /**
   * Shared Prisma client. Throws when the database is not configured so
   * feature modules fail loudly instead of silently running without storage.
   */
  get prisma(): PrismaClient {
    if (!this.client) {
      throw new Error(
        'Database is not configured. Set DATABASE_URL to enable database access.',
      );
    }
    return this.client;
  }

  async onModuleInit(): Promise<void> {
    if (!this.client) {
      this.logger.write(
        'warn',
        'DATABASE_URL is not set: database features are disabled and readiness checks will fail',
        'Database',
      );
      return;
    }

    try {
      await this.client.$connect();
      // `$connect()` can resolve lazily with a driver adapter, so verify the
      // connection with a read-only probe before declaring the app ready.
      await this.client.$queryRawUnsafe('SELECT 1');
      this.connected = true;
      this.logger.write(
        'info',
        'PostgreSQL connection established',
        'Database',
      );
    } catch (error) {
      // Log the sanitized driver message only; the connection string is never
      // written to logs.
      this.logger.write(
        'error',
        `PostgreSQL connection failed: ${toErrorMessage(error)}`,
        'Database',
      );
      // eslint-disable-next-line preserve-caught-error -- attaching the cause could expose the connection string
      throw new Error(
        'Unable to connect to PostgreSQL. Verify DATABASE_URL and that the database is running.',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) {
      return;
    }

    try {
      await this.client.$disconnect();
      this.logger.write('info', 'PostgreSQL connection closed', 'Database');
    } catch (error) {
      this.logger.write(
        'error',
        `PostgreSQL disconnect failed: ${toErrorMessage(error)}`,
        'Database',
      );
    } finally {
      this.connected = false;
    }
  }

  /**
   * Read-only connectivity probe used by readiness checks. It never writes
   * and never exposes the driver error to callers.
   */
  async checkHealth(): Promise<DatabaseHealth> {
    if (!this.client) {
      return { status: 'down', reason: 'not_configured' };
    }

    const startedAt = performance.now();

    try {
      await withTimeout(
        this.client.$queryRawUnsafe('SELECT 1'),
        HEALTH_CHECK_TIMEOUT_MS,
      );
      return {
        status: 'up',
        latencyMs: Math.round((performance.now() - startedAt) * 100) / 100,
      };
    } catch (error) {
      const reason =
        error instanceof Error && /timed out/i.test(error.message)
          ? 'timeout'
          : 'unreachable';
      this.logger.write(
        'error',
        `PostgreSQL health check failed: ${toErrorMessage(error)}`,
        'Database',
        { database_status: 'down', reason },
      );
      return { status: 'down', reason };
    }
  }
}
