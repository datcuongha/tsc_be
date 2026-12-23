import { Module } from '@nestjs/common';
import { SyncNasService } from './sync-nas.service';
import { SyncNasController } from './sync-nas.controller';

@Module({
  controllers: [SyncNasController],
  providers: [SyncNasService],
  exports: [SyncNasService],
})
export class SyncNasModule {}
