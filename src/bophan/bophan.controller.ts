import {
  Controller,
  Get,
  Post,
  Body,
  Delete,
  Query,
  Req,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { BophanService } from './bophan.service';
import { Permissions } from 'src/config/permissions';
import { FileInterceptor } from '@nestjs/platform-express';
import * as XLSX from 'xlsx';

@Controller('api/bophan')
export class BophanController {
  constructor(private readonly bophanService: BophanService) {}

  // ----- LẤY DANH SÁCH KHỐI ----- //
  @Get('getDataKhoi')
  getDataKhoi() {
    return this.bophanService.getDataKhoi();
  }

  // ----- LẤY THÔNG TIN BỘ PHẬN ----- //
  @Get('getDataBp')
  getDataBp() {
    return this.bophanService.getDataBp();
  }

  // ----- TẠO BỘ PHẬN ----- //
  @Post('createBp')
  @Permissions('BO_PHAN_CREATE')
  createBp(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.fullName;
    return this.bophanService.createBp(body, currentUser);
  }

  // ----- SỬA THÔNG TIN BỘ PHẬN ----- //
  @Post('editBp')
  @Permissions('BO_PHAN_EDIT')
  editBp(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.fullName;
    return this.bophanService.editBp(body, currentUser);
  }

  // ----- TẠM NGƯNG BỘ PHẬN ----- //
  @Delete('delBp')
  @Permissions('BO_PHAN_DELETE')
  delBp(@Query('id') id: number) {
    return this.bophanService.delBp(id);
  }

  // ----- IMPORT ----- //
  @Post('importBp')
  @Permissions('BO_PHAN_IMPORT')
  @UseInterceptors(FileInterceptor('file'))
  async importBp(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('Không nhận được file');
    }

    const workbook = XLSX.read(file.buffer, {
      type: 'buffer',
    });

    const sheetName = workbook.SheetNames[0];

    const worksheet = workbook.Sheets[sheetName];

    const data = XLSX.utils.sheet_to_json(worksheet);

    return this.bophanService.importBp(data);
  }
}
