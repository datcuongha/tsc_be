import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  Query,
  UseInterceptors,
  UnauthorizedException,
  BadRequestException,
  ParseIntPipe,
  UploadedFile,
  Res,
} from '@nestjs/common';
import { SoHoaService } from './so-hoa.service';
import { Permissions } from 'src/config/permissions';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response as ExpressResponse } from 'express';

const pdfUpload = FileInterceptor('file', {
  storage: memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = file.mimetype === 'application/pdf';
    cb(ok ? null : new BadRequestException('Chỉ cho phép file PDF'), ok);
  },
});

@Controller('api/so-hoa')
export class SoHoaController {
  constructor(private readonly soHoaService: SoHoaService) {}

  // userId luôn lấy từ token, không lấy từ query/body
  private getUserId(req: any): number {
    const userId = Number(req.user?.userId ?? req.user?.data?.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new UnauthorizedException('Không xác định được người dùng');
    }
    return userId;
  }

  // ----- UPLOAD FILE SCAN ----- //
  @Post('uploadFileScan')
  @UseInterceptors(pdfUpload)
  uploadFileScan(
    @Req() req: any,
    @Query('id', ParseIntPipe) id: number,
    @Query('folder') folder: string | undefined,
    @UploadedFile() file: Express.Multer.File,
    // Mã bảo mật gửi trong FormData (không đặt trên URL để khỏi lộ trong log)
    @Body('maBaoMat') maBaoMat?: string,
    // Mã hiện tại, chỉ cần khi thay file đang có mã
    @Body('maCu') maCu?: string,
    // them=1: thêm file vào bộ file chính của văn bản thay vì thay file cũ
    @Query('them') them?: string,
  ) {
    return this.soHoaService.saveFile(
      this.getUserId(req),
      'soHoa',
      id,
      file,
      folder ?? '',
      maBaoMat,
      maCu,
      them === '1' || them === 'true',
    );
  }

  @Post('uploadFileDinhKem')
  @UseInterceptors(pdfUpload)
  uploadFileDinhKem(
    @Req() req: any,
    @Query('id', ParseIntPipe) id: number,
    @Query('folder') folder: string | undefined,
    @UploadedFile() file: Express.Multer.File,
    @Body('maBaoMat') maBaoMat?: string,
    // Mã hiện tại, chỉ cần khi thay file đang có mã
    @Body('maCu') maCu?: string,
    // them=1: thêm file vào bộ của hồ sơ đính kèm thay vì thay file cũ
    @Query('them') them?: string,
  ) {
    return this.soHoaService.saveFile(
      this.getUserId(req),
      'dinhKem',
      id,
      file,
      folder ?? '',
      maBaoMat,
      maCu,
      them === '1' || them === 'true',
    );
  }

  // Duyệt thư mục từ gốc (NAS_ROOT): ?path=CNTT/2026 (bỏ trống = thư mục gốc)
  @Get('listFolders')
  listFolders(@Req() req: any, @Query('path') path?: string) {
    return this.soHoaService.listFolders(this.getUserId(req), path ?? '');
  }

  // Tạo thư mục con: body { path?: 'CNTT/2026', name: 'Tên mới' }
  @Post('createFolder')
  createFolder(@Req() req: any, @Body() body: { path?: string; name: string }) {
    return this.soHoaService.createFolder(
      this.getUserId(req),
      body?.path ?? '',
      body?.name ?? '',
    );
  }

  @Get('viewFile')
  async viewFile(
    @Req() req: any,
    @Query('id', ParseIntPipe) id: number,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    return this.soHoaService.streamFile(this.getUserId(req), 'soHoa', id, res);
  }

  @Get('viewFileDinhKem')
  async viewFileDinhKem(
    @Req() req: any,
    @Query('id', ParseIntPipe) id: number,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    return this.soHoaService.streamFile(
      this.getUserId(req),
      'dinhKem',
      id,
      res,
    );
  }

  // Xem file CÓ mã bảo mật: gửi mã trong body (không đặt trên URL).
  // body: { target: 'soHoa' | 'dinhKem', id, maBaoMat }
  @Post('viewFileBaoMat')
  async viewFileBaoMat(
    @Req() req: any,
    @Body() body: { target: string; id: number | string; maBaoMat?: string },
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    if (body?.target !== 'soHoa' && body?.target !== 'dinhKem') {
      throw new BadRequestException('target không hợp lệ');
    }
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new BadRequestException('id không hợp lệ');
    }
    return this.soHoaService.streamFile(
      this.getUserId(req),
      body.target,
      id,
      res,
      body.maBaoMat,
    );
  }

  // Đặt / đổi / bỏ mã bảo mật của file đã upload.
  @Post('datMaBaoMat')
  datMaBaoMat(
    @Req() req: any,
    @Body()
    body: {
      target: string;
      id: number | string;
      maMoi?: string;
      maCu?: string;
    },
  ) {
    if (body?.target !== 'soHoa' && body?.target !== 'dinhKem') {
      throw new BadRequestException('target không hợp lệ');
    }
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new BadRequestException('id không hợp lệ');
    }
    return this.soHoaService.datMaBaoMat(
      this.getUserId(req),
      body.target,
      id,
      body.maMoi,
      body.maCu,
    );
  }

  // ----- GIÁM ĐỐC KHỐI CỦA VĂN BẢN (in phiếu đề xuất) ----- //
  @Get('getGiamDocKhoi')
  getGiamDocKhoi(@Req() req: any, @Query('id', ParseIntPipe) id: number) {
    return this.soHoaService.getGiamDocKhoi(this.getUserId(req), id);
  }

  // ----- LẤY DANH SÁCH SỐ HOÁ ----- //
  @Get('getAllSoHoa')
  getAllSoHoa(
    @Req() req: any,
    @Query('page') page = '1',
    @Query('limit') limit = '100',
    @Query('search') search = '',
    @Query('boPhan') boPhan?: string | string[],
    @Query('file') file?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('loaiVb') loaiVb?: string, // loaiVb=1,2,3
  ) {
    // userId lấy từ token, không lấy từ query
    const userId = this.getUserId(req);

    // Tạm thời false: mọi user chỉ thấy bộ phận được gán trong khoiBpUser
    const canViewAll = false;

    // Nhận được: boPhan=1 | boPhan=1,2,3 | boPhan=1&boPhan=2
    const boPhanIds = (
      Array.isArray(boPhan) ? boPhan : String(boPhan ?? '').split(',')
    )
      .map((item) => Number(String(item).trim()))
      .filter((item) => Number.isInteger(item) && item > 0);

    const loaiVbIds = String(loaiVb ?? '')
      .split(',')
      .map((item) => Number(item.trim()))
      .filter((item) => Number.isInteger(item) && item > 0);

    return this.soHoaService.getAllSoHoa(
      userId,
      canViewAll,
      Number(page),
      Number(limit),
      search ?? '',
      {
        boPhan: boPhanIds,
        loaiVb: loaiVbIds,
        file,
        fromDate,
        toDate,
        month,
        year,
      },
    );
  }
  // ----- TẠO TÀI LIỆU SỐ HOÁ ----- //
  @Post('createSoHoa')
  @Permissions('SO_HOA_CREATE')
  createSoHoa(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.userId;
    return this.soHoaService.createSoHoa(body, currentUser);
  }

  // ----- CẬP NHẬT SỐ HOÁ ----- //
  @Post('editSoHoa')
  @Permissions('SO_HOA_EDIT')
  editSoHoa(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.userId;
    return this.soHoaService.editSoHoa(body, currentUser);
  }
  // ----- XOÁ SỐ HOÁ ----- //
  @Post('deleteSoHoa')
  @Permissions('SO_HOA_DELETE')
  deleteSoHoa(@Body('id') id: number[], @Req() req: any) {
    return this.soHoaService.deleteSoHoa(id, Number(req.user.userId));
  }

  // ----- CHI PHÍ KHÔNG CÓ HOÁ ĐƠN XML (nhập tay) ----- //
  // Service kiểm tra SO_HOA_CREATE hoặc SO_HOA_EDIT, và bộ phận của phiếu
  @Post('themChiPhiTay')
  themChiPhiTay(@Req() req: any, @Body() body: any) {
    return this.soHoaService.themChiPhiTay(this.getUserId(req), body);
  }
}
