import { Controller, Get, Post, Query, Req } from '@nestjs/common';
import { SyncNasService } from './sync-nas.service';
import { Permissions } from 'src/config/permissions';

@Controller('api/sync-nas')
export class SyncNasController {
  constructor(private readonly syncNasService: SyncNasService) {}

  /**
   * Admin bấm đồng bộ quyền từ NAS về DB.
   */
  @Post('sync')
  @Permissions('PHAN_QUYEN_EDIT')
  sync() {
    return this.syncNasService.sync();
  }

  /** Người dùng xem các thư mục mình có quyền */
  @Get('thu-muc')
  async thuMucCuaToi(@Req() req: any) {
    // Tên trường trong token có thể khác: console.log(req.user) để kiểm tra
    const tenDangNhap = await this.syncNasService.tenDangNhapCua(
      Number(req.user?.userId),
    );

    return this.syncNasService.layThuMuc(tenDangNhap);
  }

  /** Duyệt thư mục: không truyền duongDan thì bắt đầu từ NAS_ROOT */
  @Get('danh-sach')
  async danhSach(@Req() req: any, @Query('duongDan') duongDan?: string) {
    const tenDangNhap = await this.syncNasService.tenDangNhapCua(
      Number(req.user?.userId),
    );

    return this.syncNasService.danhSach(tenDangNhap, duongDan);
  }
}
