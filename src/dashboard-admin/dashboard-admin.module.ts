import { Module } from '@nestjs/common';
import { DashboardAdminService } from './dashboard-admin.service';
import { DashboardAdminController } from './dashboard-admin.controller';
import { PhanquyenModule } from 'src/phanquyen/phanquyen.module';

@Module({
  controllers: [DashboardAdminController],
  providers: [DashboardAdminService],
  imports: [PhanquyenModule],
})
export class DashboardAdminModule {}
