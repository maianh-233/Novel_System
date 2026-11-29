import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AssignmentsModule } from './assignments/assignments.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ContentModule } from './content/content.module.js';
import { validateEnv } from './config/env.js';
import { ExamsModule } from './exams/exams.module.js';
import { HealthModule } from './health/health.module.js';
import { MasteryModule } from './mastery/mastery.module.js';
import { MediaModule } from './media/media.module.js';
import { PlayModule } from './play/play.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { QuestionsModule } from './questions/questions.module.js';
import { StudentAuthModule } from './student-auth/student-auth.module.js';
import { StudentsModule } from './students/students.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // Giới hạn chung 120 request/phút/IP; route đăng nhập có giới hạn chặt hơn.
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 120 }] }),
    PrismaModule,
    HealthModule,
    AuthModule,
    ContentModule,
    QuestionsModule,
    MediaModule,
    StudentsModule,
    StudentAuthModule,
    PlayModule,
    ExamsModule,
    AssignmentsModule,
    MasteryModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
