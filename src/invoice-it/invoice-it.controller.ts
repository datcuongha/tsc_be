import {
  Controller,
  Get,
  Post,
  Body,
  Delete,
  Query,
  UseInterceptors,
  UploadedFile,
  UploadedFiles,
  Req,
  UnauthorizedException,
  ParseIntPipe,
  StreamableFile,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InvoiceItService } from './invoice-it.service';
import { Permissions } from 'src/config/permissions';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage, memoryStorage } from 'multer';
import { createReadStream, existsSync, mkdirSync } from 'fs';
import { basename, join } from 'path';

const THU_MUC_SCAN = join(process.cwd(), 'uploads', 'invoice-scan');

// Nhiều file XML hoá đơn, đọc thẳng trong bộ nhớ (không lưu ra đĩa)
const xmlUpload = FilesInterceptor('files', 50, {
  storage: memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 50 }, // mỗi file tối đa 2MB
});

@Controller('api/invoice-it')
export class InvoiceItController {
  constructor(private readonly invoiceItService: InvoiceItService) {}

  // userId luôn lấy từ token, không lấy từ query/body
  private getUserId(req: any): number {
    const userId = Number(req.user?.userId ?? req.user?.data?.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new UnauthorizedException('Không xác định được người dùng');
    }
    return userId;
  }

  // ----- LẤY THÔNG TIN HÓA ĐƠN ----- //
  @Get('getDataXml')
  getDataXml() {
    return this.invoiceItService.getDataXml();
  }

  // ----- IMPORT XML (1 file, form Import Invoice cũ) ----- //
  @Post('importXml')
  @Permissions('INVOICE_IMPORT')
  importXml(@Body() body: any) {
    return this.invoiceItService.importXml(body);
  }

  // ----- IMPORT NHIỀU FILE XML -> PHIẾU ĐỀ XUẤT SỐ HOÁ ----- //
  @Post('importXmlSoHoa')
  @UseInterceptors(xmlUpload)
  importXmlSoHoa(
    @Req() req: any,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() body: any, // boPhan, maPhi, ptThanhToan, noiDung (FormData)
  ) {
    return this.invoiceItService.importXmlSoHoa(
      files,
      body,
      this.getUserId(req),
    );
  }

  // ----- CÁC HOÁ ĐƠN XML CỦA MỘT PHIẾU ĐỀ XUẤT ----- //
  @Get('getXmlSoHoa')
  getXmlSoHoa(
    @Req() req: any,
    @Query('dataSoHoaId', ParseIntPipe) dataSoHoaId: number,
  ) {
    return this.invoiceItService.getXmlSoHoa(dataSoHoaId, this.getUserId(req));
  }

  // ----- BÁO CÁO CHI PHÍ ----- //
  @Get('getBaoCaoChiPhi')
  getBaoCaoChiPhi(@Req() req: any) {
    return this.invoiceItService.getBaoCaoChiPhi(this.getUserId(req));
  }

  // ----- ĐỊNH MỨC CHI PHÍ THEO NĂM ----- //
  @Get('getDinhMucChiPhi')
  getDinhMucChiPhi(@Req() req: any, @Query('nam') nam: string) {
    return this.invoiceItService.getDinhMucChiPhi(nam, this.getUserId(req));
  }

  @Post('luuDinhMucChiPhi')
  luuDinhMucChiPhi(@Req() req: any, @Body() body: any) {
    return this.invoiceItService.luuDinhMucChiPhi(body, this.getUserId(req));
  }

  // ----- XOÁ HOÁ ĐƠN XML KHỎI PHIẾU ĐỀ XUẤT ----- //
  @Post('xoaXmlSoHoa')
  xoaXmlSoHoa(@Req() req: any, @Body() body: any) {
    return this.invoiceItService.xoaXmlSoHoa(body, this.getUserId(req));
  }

  // ----- KIỂM TRA TRƯỚC FILE XML ĐÃ NHẬP CHƯA (không lưu) ----- //
  @Post('kiemTraXmlSoHoa')
  @UseInterceptors(xmlUpload)
  kiemTraXmlSoHoa(
    @Req() req: any,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    this.getUserId(req); // phải đăng nhập
    return this.invoiceItService.kiemTraXmlSoHoa(files);
  }

  // ----- CREATE INV ----- //
  @Post('createInv')
  @Permissions('INVOICE_CREATE')
  createInv(@Body() body: any) {
    return this.invoiceItService.createInv(body);
  }

  // ----- REMOVE INV ----- //
  @Delete('removeInv')
  @Permissions('INVOICE_DELETE')
  removeInv(@Query('id') id: number) {
    return this.invoiceItService.removeInv(id);
  }

  // ----- EDIT INV ----- //
  @Post('editInv')
  @Permissions('INVOICE_EDIT')
  editInv(@Body() body: any) {
    return this.invoiceItService.editInv(body);
  }

  // ----- UPLOAD FILE SCAN ----- //
  @Post('uploadScan')
  @Permissions('INVOICE_EDIT')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          mkdirSync(THU_MUC_SCAN, { recursive: true });
          cb(null, THU_MUC_SCAN);
        },
        // Tên do máy chủ đặt nên không trùng và không chứa ký tự lạ
        filename: (req, _file, cb) =>
          cb(null, `hd-${Number(req.query.id) || 0}-${Date.now()}.pdf`),
      }),
      limits: { fileSize: 50 * 1024 * 1024 },
      fileFilter: (_req, file, cb) =>
        /\.pdf$/i.test(file.originalname)
          ? cb(null, true)
          : cb(new BadRequestException('Chỉ nhận file PDF'), false),
    }),
  )
  async uploadScan(
    @Query('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Không có file upload');
    return this.invoiceItService.uploadScan(id, file.filename);
  }

  // ----- XEM FILE SCAN (phải đăng nhập, thay cho link /uploads công khai) ----- //
  @Get('viewScan')
  @Permissions('INVOICE_VIEW')
  async viewScan(@Query('id', ParseIntPipe) id: number) {
    const ten = await this.invoiceItService.tenFileScan(id);
    const duongDan = join(THU_MUC_SCAN, basename(ten));
    if (!existsSync(duongDan)) {
      throw new NotFoundException('Không tìm thấy file scan trên máy chủ');
    }
    return new StreamableFile(createReadStream(duongDan), {
      type: 'application/pdf',
    });
  }
}
