import { Module } from '@nestjs/common';

/**
 * Root module of the StudyOnTV AI backend.
 *
 * Feature modules (auth, families, devices, questions, ...) are registered
 * here as they are implemented. This iteration only wires the application
 * shell, so no feature module is registered yet.
 */
@Module({})
export class AppModule {}
