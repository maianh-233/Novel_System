import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  classMasteryQuerySchema,
  practiceAnswerSchema,
  startPracticeSchema,
  type PracticeAnswerRequest,
} from '@novel/shared';
import type { z } from 'zod';
import { CurrentStudent } from '../student-auth/decorators.js';
import type { AuthenticatedStudent } from '../student-auth/student-auth.service.js';
import { MasteryService } from './mastery.service.js';

// Dưới /api/play/* → đã được StudentAuthGuard bảo vệ.
@Controller('play')
export class PlayMasteryController {
  constructor(private readonly mastery: MasteryService) {}

  /** "Em hay sai dạng nào". */
  @Get('mastery')
  mine(@CurrentStudent() student: AuthenticatedStudent) {
    return this.mastery.studentMastery(student.id);
  }

  @Post('practice')
  start(
    @CurrentStudent() student: AuthenticatedStudent,
    @Body({ schema: startPracticeSchema })
    body: z.output<typeof startPracticeSchema>,
  ) {
    return this.mastery.startPractice(student.id, body.type ?? null);
  }

  @Get('practice/:id')
  get(
    @CurrentStudent() student: AuthenticatedStudent,
    @Param('id') id: string,
  ) {
    return this.mastery.getPractice(student.id, id);
  }

  @Post('practice/:id/answers')
  @HttpCode(200)
  answer(
    @CurrentStudent() student: AuthenticatedStudent,
    @Param('id') id: string,
    @Body({ schema: practiceAnswerSchema }) body: PracticeAnswerRequest,
  ) {
    return this.mastery.answer(student.id, id, body);
  }
}

// Dưới /api/admin/* → đã được AdminAuthGuard bảo vệ.
@Controller('admin/mastery')
export class AdminMasteryController {
  constructor(private readonly mastery: MasteryService) {}

  /** Bảng lớp × dạng bài. */
  @Get()
  byClass(
    @Query({ schema: classMasteryQuerySchema })
    query: z.output<typeof classMasteryQuerySchema>,
  ) {
    return this.mastery.classMastery(query.classId);
  }
}
