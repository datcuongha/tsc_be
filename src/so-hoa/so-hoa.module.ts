import { Module } from '@nestjs/common';
import { SoHoaService } from './so-hoa.service';
import { SoHoaController } from './so-hoa.controller';
import { SyncNasModule } from 'src/sync-nas/sync-nas.module';

@Module({
  controllers: [SoHoaController],
  providers: [SoHoaService],
  imports: [SyncNasModule],
})
export class SoHoaModule {}
