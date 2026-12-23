// import {
//   Controller,
//   Get,
//   Post,
//   Body,
//   Patch,
//   Param,
//   Delete,
// } from '@nestjs/common';
// import { PhanquyenService } from './phanquyen.service';

// @Controller('api/phanquyen')
// export class PhanquyenController {
//   constructor(private readonly phanquyenService: PhanquyenService) {}

//   // ----- LẤY TÂT CẢ PHÂN QUYỀN ----- //
//   @Get('getAllPq')
//   getAllPq() {
//     return this.phanquyenService.getAllPq();
//   }

//   // ----- TẠO PHÂN QUYỀN ----- //
//   @Post('createPq')
//   createPq(@Body() body: any) {
//     return this.phanquyenService.createPq(body);
//   }
// }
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
}
