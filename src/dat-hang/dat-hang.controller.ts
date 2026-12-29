import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { DatHangService } from './dat-hang.service';
import { Permissions } from 'src/config/permissions';

@Controller('api/dat-hang')
export class DatHangController {
  constructor(private readonly datHangService: DatHangService) {}

  // ----- LẤY TÁT CẢ ĐƠN ĐẶT HÀNG ----- //
  @Get('getAllDatHang')
  getAllDatHang(
    @Req() req: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('ncc') ncc?: string,
    @Query('trangThai') trangThai?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
  ) {
    return this.datHangService.getAllDonDatHang(
      Number(req.user.userId),
      Number(page) || 1,
      Number(limit) || 50,
      search ?? '',
      {
        ncc: String(ncc ?? '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),

        trangThai,
        fromDate,
        toDate,
        month,
        year,
      },
    );
  }

  // ----- CẬP NHẬP THÔNG TIN ĐƠN ĐỀ XUẤT ----- //
  @Post('editDonDeXuat')
  @Permissions('DAT_HANG_PIVOT')
  editDonDeXuat(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.fullName;
    return this.datHangService.editDonDeXuat(body, currentUser);
  }

  // ----- PGD DUYỆT SỐ LƯỢNG ----- //
  @Post('editSLPGD')
  editSLPGD(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.userId;
    const fullName = req.user.fullName;
    return this.datHangService.editSLPGD(body, currentUser, fullName);
  }

  // ----- GD DUYỆT SỐ LƯỢNG ----- //
  @Post('editSLGD')
  editSLGD(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.userId;
    const fullName = req.user.fullName;
    return this.datHangService.editSLGD(body, currentUser, fullName);
  }

  // ----- CẬP NHẬT THÔNG TIN TM DUYỆT SỐ LƯỢNG ----- //
  @Post('editDatHangTM')
  @Permissions('DAT_HANG_PIVOT')
  editDatHangTM(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.fullName;
    return this.datHangService.editDatHangTM(body, currentUser);
  }

  // ----- CẬP NHẬT THỜI GIAN GIAO HÀNG ----- //
  // Màn hình In đặt hàng tự lưu thời hạn khi in
  @Patch(':id/thoiGianGiaoHang')
  @Permissions('IN_DAT_HANG_VIEW')
  updateThoiHan(
    @Param('id') id: number,
    @Body() body: { thoiGianGiaoHang: string },
    @Req() req: any,
  ) {
    const currentUser = req.user.fullName;
    return this.datHangService.updateThoiHan(
      Number(id),
      body.thoiGianGiaoHang,
      currentUser,
    );
  }

  // ----- DUYỆT PHIẾU CẤP 1 ----- //
  @Get('getPhieuById')
  getPhieuById(@Query('id', ParseIntPipe) id: number, @Req() req: any) {
    const currentUser = req.user.userId;
    return this.datHangService.getPhieuById(id, currentUser);
  }

  // ----- XỬ LÝ PHÊ DUYỆT ----- //
  @Post('xuLyPheDuyet')
  xuLyPheDuyet(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.userId;
    const fullName = req.user.fullName;
    return this.datHangService.xuLyPheDuyet(body, currentUser, fullName);
  }

  // ----- XOÁ PHIẾU ----- //
  @Delete('xoaPhieu')
  xoaPhieu(@Query('id', ParseIntPipe) id: number, @Req() req: any) {
    const currentUser = req.user.userId;
    return this.datHangService.xoaPhieu(id, currentUser);
  }
}
