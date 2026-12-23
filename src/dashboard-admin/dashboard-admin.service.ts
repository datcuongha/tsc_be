// import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
// import { PrismaClient } from '@prisma/client';
// import { toSlug } from 'src/units/units';

// @Injectable()
// export class DashboardAdminService {
//   prisma = new PrismaClient();

//   // ----- LẤY THÔNG TIN LINK BI ----- //
//   async getAllDashboardAdmin() {
//     const content = await this.prisma.powerBi.findMany();
//     return { message: 'Thành công', content, date: new Date() };
//   }

//   // ----- TẠO LINK BI ----- //
//   async createDashboardLink(body: any) {
//     const checkLink = await this.prisma.powerBi.findFirst({
//       where: {
//         link: body.link,
//       },
//     });

//     if (checkLink) {
//       throw new HttpException(
//         {
//           status: HttpStatus.BAD_REQUEST,
//           message: 'Link này đã tồn tại',
//         },
//         HttpStatus.BAD_REQUEST,
//       );
//     }
//     const location = toSlug(body.title);
//     const data = await this.prisma.powerBi.create({
//       data: {
//         title: body.title,
//         link: body.link,
//         userId: body.userId,
//         status: true,
//         location: location,
//         createDate: new Date(),
//       },
//     });
//     return { message: ' Thành công', data, date: new Date() };
//   }

//   // ----- EDIT LINK BI ----- //
//   async editDashboardLink(body: any) {
//     console.log(body);
//     const checkEdit = await this.prisma.powerBi.findFirst({
//       where: {
//         id: body.id,
//       },
//     });

//     if (!checkEdit) {
//       throw new HttpException(
//         {
//           status: HttpStatus.BAD_REQUEST,
//           message: 'Link này không tồn tại',
//         },
//         HttpStatus.BAD_REQUEST,
//       );
//     }
//     const location = toSlug(body.title);
//     const data = await this.prisma.powerBi.update({
//       where: {
//         id: checkEdit.id,
//       },
//       data: {
//         title: body.title,
//         link: body.link,
//         location: location,
//         status: Boolean(body.status),
//         modifiedDate: new Date(),
//       },
//     });
//     return { message: 'Thành công', data, date: new Date() };
//   }

//   // ----- DEL LINK BI ----- //
//   async delDashboardLink(id: number) {
//     const checkLink = await this.prisma.powerBi.findFirst({
//       where: {
//         id: Number(id),
//       },
//     });
//     if (!checkLink) {
//       throw new HttpException(
//         {
//           status: HttpStatus.BAD_REQUEST,
//           message: 'Link này không tồn tại',
//         },
//         HttpStatus.BAD_REQUEST,
//       );
//     }

//     const data = await this.prisma.powerBi.update({
//       where: {
//         id: Number(id),
//       },
//       data: {
//         status: false,
//         modifiedDate: new Date(),
//       },
//     });
//     return { message: 'Thành công', data, date: new Date() };
//   }
// }
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { toSlug } from 'src/units/units';
import { PhanquyenService } from '../phanquyen/phanquyen.service'; // TODO chỉnh đường dẫn cho đúng

@Injectable()
export class DashboardAdminService {
  prisma = new PrismaClient();

  constructor(private readonly phanquyenService: PhanquyenService) {}

  // Mã quyền của 1 báo cáo (phải giống getReportPermission ở frontend)
  private getCode(r: any): string {
    return r.permissionCode || `REPORT_BI_${r.id}_VIEW`;
  }

  // Chỉ người có REPORT_VIEW mới được vào trang quản lý
  assertAdmin(permissions: string[]) {
    if (!permissions.includes('REPORT_VIEW')) {
      throw new ForbiddenException('Bạn không có quyền quản lý báo cáo');
    }
  }

  // Cần ít nhất 1 trong các quyền
  assertAny(permissions: string[], codes: string[]) {
    if (!codes.some((c) => permissions.includes(c))) {
      throw new ForbiddenException('Bạn không có quyền');
    }
  }

  // ----- DANH SÁCH BÁO CÁO + NHÓM (màn phân quyền vai trò) ----- //
  async getReportTree() {
    const all = await this.prisma.powerBi.findMany({ where: { status: true } });
    const content = all.map((r) => ({
      id: r.id,
      title: r.title,
      nhom: (r as any).nhom || 'BTD',
      code: this.getCode(r),
    }));
    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- LẤY BÁO CÁO USER ĐƯỢC XEM ----- //
  async getMyReports(permissions: string[]) {
    const all = await this.prisma.powerBi.findMany({ where: { status: true } });
    // Được xem nếu có quyền riêng của báo cáo HOẶC quyền của cả nhóm
    const content = all.filter(
      (r) =>
        permissions.includes(this.getCode(r)) ||
        permissions.includes(`REPORT_BI_NHOM_${(r as any).nhom || 'BTD'}_VIEW`),
    );
    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- LẤY THÔNG TIN LINK BI (trang quản lý) ----- //
  async getAllDashboardAdmin() {
    const content = await this.prisma.powerBi.findMany();
    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- TẠO LINK BI ----- //
  async createDashboardLink(body: any) {
    const checkLink = await this.prisma.powerBi.findFirst({
      where: { link: body.link },
    });

    if (checkLink) {
      throw new HttpException(
        { status: HttpStatus.BAD_REQUEST, message: 'Link này đã tồn tại' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const location = toSlug(body.title);
    const data = await this.prisma.powerBi.create({
      data: {
        title: body.title,
        link: body.link,
        userId: body.userId,
        status: true,
        location: location,
        nhom: body.nhom || 'BTD',
        createDate: new Date(),
      },
    });

    // Tạo dòng quyền để admin tick trong Quản lý phân quyền
    await this.phanquyenService.syncReportPermission(data as any);

    return { message: ' Thành công', data, date: new Date() };
  }

  // ----- EDIT LINK BI ----- //
  async editDashboardLink(body: any) {
    const checkEdit = await this.prisma.powerBi.findFirst({
      where: { id: body.id },
    });

    if (!checkEdit) {
      throw new HttpException(
        { status: HttpStatus.BAD_REQUEST, message: 'Link này không tồn tại' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const location = toSlug(body.title);
    const data = await this.prisma.powerBi.update({
      where: { id: checkEdit.id },
      data: {
        title: body.title,
        link: body.link,
        location: location,
        status: Boolean(body.status),
        nhom: body.nhom || checkEdit['nhom'] || 'BTD',
        modifiedDate: new Date(),
      },
    });

    // Cập nhật tên quyền; bật/tắt quyền theo trạng thái báo cáo
    await this.phanquyenService.syncReportPermission(data as any);
    if (!data.status) {
      await this.phanquyenService.disableReportPermission(data as any);
    }

    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- DEL LINK BI (xoá mềm) ----- //
  async delDashboardLink(id: number) {
    const checkLink = await this.prisma.powerBi.findFirst({
      where: { id: Number(id) },
    });
    if (!checkLink) {
      throw new HttpException(
        { status: HttpStatus.BAD_REQUEST, message: 'Link này không tồn tại' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const data = await this.prisma.powerBi.update({
      where: { id: Number(id) },
      data: { status: false, modifiedDate: new Date() },
    });

    await this.phanquyenService.disableReportPermission(data as any);

    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- BỔ SUNG QUYỀN CHO BÁO CÁO CŨ (chạy 1 lần) ----- //
  async syncReportPermissions() {
    const reports = await this.prisma.powerBi.findMany({
      where: { status: true },
    });
    return this.phanquyenService.syncAllReportPermissions(reports as any);
  }
}
