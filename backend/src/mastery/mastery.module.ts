import { Module } from '@nestjs/common';
import { PlayModule } from '../play/play.module.js';
import {
  AdminMasteryController,
  PlayMasteryController,
} from './mastery.controller.js';
import { MasteryService } from './mastery.service.js';

/** Vững mọi dạng bài (C5): tỉ lệ đúng theo dạng, luyện dạng yếu, bảng lớp × dạng. */
@Module({
  imports: [PlayModule],
  controllers: [PlayMasteryController, AdminMasteryController],
  providers: [MasteryService],
})
export class MasteryModule {}
