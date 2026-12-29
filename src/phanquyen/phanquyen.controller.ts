import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  ParseIntPipe,
  Req,
} from '@nestjs/common';
import { PhanquyenService } from './phanquyen.service';
import { Permissions } from 'src/config/permissions';

@Controller('api/phanquyen')
export class PhanquyenController {
  constructor(private readonly phanquyenService: PhanquyenService) {}

  // ----- LẤY TẤT CẢ PHÂN QUYỀN ----- //
  @Get('getAllPq')
  getAllPq() {
    return this.phanquyenService.getAllPq();
  }

  // ----- TẠO PHÂN QUYỀN ----- //
  @Post('createPq')
  @Permissions('PHAN_QUYEN_CREATE')
  createPq(@Body() body: any) {
    return this.phanquyenService.createPq(body);
  }

  // ----- LẤY VAI TRÒ + QUYỀN RIÊNG CỦA 1 NGƯỜI ----- //
  @Get('getQuyenUser/:userId')
  getQuyenUser(@Param('userId', ParseIntPipe) userId: number, @Req() req: any) {
    return this.phanquyenService.getQuyenUser(userId, req.user);
  }

  // ----- LƯU VAI TRÒ + QUYỀN RIÊNG CỦA 1 NGƯỜI (rồi đăng xuất người đó) ----- //
  @Post('luuQuyenUser')
  luuQuyenUser(
    @Body()
    body: {
      userId: number;
      vaiTroId?: number | null;
      quyenRieng?: { code: string; loai?: string }[];
    },
    @Req() req: any,
  ) {
    return this.phanquyenService.luuQuyenUser(body, req.user);
  }

  // ----- LẤY PHẠM VI XEM (KHỐI / BỘ PHẬN / THƯ KÝ CỦA AI) CỦA 1 NGƯỜI ----- //
  @Get('getPhamViXem/:userId')
  getPhamViXem(@Param('userId', ParseIntPipe) userId: number, @Req() req: any) {
    return this.phanquyenService.getPhamViXem(userId, req.user);
  }

  // ----- LƯU PHẠM VI XEM (không đăng xuất người đó) ----- //
  @Post('luuPhamViXem')
  luuPhamViXem(
    @Body()
    body: {
      userId: number;
      khoi?: string[];
      boPhan?: number[];
      thuKyCuaId?: number | null;
    },
    @Req() req: any,
  ) {
    return this.phanquyenService.luuPhamViXem(body, req.user);
  }
}
