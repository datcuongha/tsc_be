import {
  Controller,
  Get,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { SyncNasService } from './sync-nas.service';

@Controller('api/sync-nas')
export class SyncNasController {
  constructor(private readonly syncNasService: SyncNasService) {}

  /**
   * Admin bấm đồng bộ quyền từ NAS về DB.
   * TODO: gắn guard/mã quyền dành cho admin giống các API khác trong dự án.
   */
  @Post('sync')
  sync() {
    return this.syncNasService.sync();
  }

  /** Người dùng xem các thư mục mình có quyền */
  @Get('thu-muc')
  thuMucCuaToi(@Req() req: any) {
    // Tên trường trong token có thể khác: console.log(req.user) để kiểm tra
    const tenDangNhap = String(
      req.user?.userName ?? req.user?.data?.userName ?? '',
    ).trim();

    if (!tenDangNhap) {
      throw new UnauthorizedException('Không xác định được người dùng');
    }

    return this.syncNasService.layThuMuc(tenDangNhap);
  }

  /** Duyệt thư mục: không truyền duongDan thì bắt đầu từ NAS_ROOT */
  @Get('danh-sach')
  danhSach(@Req() req: any, @Query('duongDan') duongDan?: string) {
    const tenDangNhap = String(
      req.user?.userName ?? req.user?.data?.userName ?? '',
    ).trim();

    if (!tenDangNhap) {
      throw new UnauthorizedException('Không xác định được người dùng');
    }

    return this.syncNasService.danhSach(tenDangNhap, duongDan);
  }
}
