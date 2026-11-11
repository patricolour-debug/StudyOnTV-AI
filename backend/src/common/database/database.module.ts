import { Global, Module } from '@nestjs/common';
import { DatabaseHealthController } from './database.health.js';
import { DatabaseService } from './database.service.js';

/**
 * Global database infrastructure.
 *
 * Feature modules inject {@link DatabaseService} instead of creating their own
 * Prisma clients or connection pools.
 */
@Global()
@Module({
  controllers: [DatabaseHealthController],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
