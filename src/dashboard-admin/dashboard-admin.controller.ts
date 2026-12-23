// import {
//   Controller,
//   Get,
//   Post,
//   Body,
//   Patch,
//   Param,
//   Delete,
//   Query,
// } from '@nestjs/common';
// import { DashboardAdminService } from './dashboard-admin.service';
// @Controller('api/dashboardAdmin')
// export class DashboardAdminController {
//   constructor(private readonly dashboardAdminService: DashboardAdminService) {}

//   // ----- LẤY THÔNG TIN LINK BI ----- //
//   @Get('getAllDashboardAdmin')
//   getAllDashboardAdmin() {
//     return this.dashboardAdminService.getAllDashboardAdmin();
//   }

//   // ----- TẠO LINK BI ----- //
//   @Post('createDashboardLink')
//   createDashboardLink(@Body() body: any) {
//     return this.dashboardAdminService.createDashboardLink(body);
//   }

//   // ----- EDIT LINK BI ----- //
//   @Post('editDashboardLink')
//   editDashboardLink(@Body() body: any) {
//     return this.dashboardAdminService.editDashboardLink(body);
//   }

//   // ----- DEL LINK BI ----- //
//   @Delete('delDashboardLink')
//   delDashboardLink(@Query('id') id: number) {
//     return this.dashboardAdminService.delDashboardLink(id);
//   }
// }
import {
  Controller,
  Get,
  Post,
  Body,
  Delete,
  Query,
  Req,
} from '@nestjs/common';
import { DashboardAdminService } from './dashboard-admin.service';

@Controller('api/dashboardAdmin')
export class DashboardAdminController {
  constructor(private readonly dashboardAdminService: DashboardAdminService) {}

  // ----- LẤY DANH SÁCH BÁO CÁO USER ĐƯỢC XEM (dùng cho menu + trang xem) ----- //
  @Get('getMyReports')
  getMyReports(@Req() req: any) {
    return this.dashboardAdminService.getMyReports(this.perms(req));
  }

  // ----- DANH SÁCH BÁO CÁO + NHÓM (cho màn phân quyền vai trò) ----- //
  @Get('getReportTree')
  getReportTree(@Req() req: any) {
    this.dashboardAdminService.assertAny(this.perms(req), [
      'REPORT_VIEW',
      'ROLE_VIEW',
    ]);
    return this.dashboardAdminService.getReportTree();
  }

  // ----- LẤY TẤT CẢ LINK BI (chỉ trang quản lý, cần REPORT_VIEW) ----- //
  @Get('getAllDashboardAdmin')
  getAllDashboardAdmin(@Req() req: any) {
    this.dashboardAdminService.assertAdmin(this.perms(req));
    return this.dashboardAdminService.getAllDashboardAdmin();
  }

  // ----- TẠO LINK BI ----- //
  @Post('createDashboardLink')
  createDashboardLink(@Body() body: any, @Req() req: any) {
    this.dashboardAdminService.assertAdmin(this.perms(req));
    return this.dashboardAdminService.createDashboardLink(body);
  }

  // ----- EDIT LINK BI ----- //
  @Post('editDashboardLink')
  editDashboardLink(@Body() body: any, @Req() req: any) {
    this.dashboardAdminService.assertAdmin(this.perms(req));
    return this.dashboardAdminService.editDashboardLink(body);
  }

  // ----- DEL LINK BI ----- //
  @Delete('delDashboardLink')
  delDashboardLink(@Query('id') id: number, @Req() req: any) {
    this.dashboardAdminService.assertAdmin(this.perms(req));
    return this.dashboardAdminService.delDashboardLink(id);
  }

  // ----- CHẠY 1 LẦN: tạo quyền cho báo cáo cũ, xong thì xoá route này ----- //
  @Post('syncReportPermissions')
  syncReportPermissions(@Req() req: any) {
    this.dashboardAdminService.assertAdmin(this.perms(req));
    return this.dashboardAdminService.syncReportPermissions();
  }

  // TODO: sửa cho khớp cách AuthGuard của bạn gắn user vào request
  // (frontend đọc quyền từ token nên thường là req.user.permissions)
  private perms(req: any): string[] {
    return req.user?.permissions ?? [];
  }
}
