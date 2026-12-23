// import { BadRequestException, Injectable } from '@nestjs/common';
// import { PrismaClient } from '@prisma/client';

// @Injectable()
// export class PhanquyenService {
//   prisma = new PrismaClient();

//   // ----- LẤY THÔNG TIN PHÂN QUYỀN ----- //
//   async getAllPq() {
//     const content = await this.prisma.phanQuyen.findMany({
//       where: {
//         status: true,
//       },
//       orderBy: [
//         {
//           module: 'asc',
//         },
//         {
//           name: 'asc',
//         },
//       ],
//     });

//     return {
//       message: 'Thành công',
//       content,
//       date: new Date(),
//     };
//   }

//   // ----- TẠO PHÂN QUYỀN ----- //
//   async createPq(body: any) {
//     const check = await this.prisma.phanQuyen.findFirst({
//       where: {
//         code: body.code,
//       },
//     });

//     if (check) {
//       throw new BadRequestException('Phân quyền này đã tồn tại');
//     }

//     const data = await this.prisma.phanQuyen.create({
//       data: {
//         code: body.code,
//         name: body.name,
//         module: body.module,
//         status: Boolean(true),
//         createDate: new Date(),
//       },
//     });

//     return { message: 'Thành công', data, date: new Date() };
//   }

//   // Dán 2 hàm này BÊN TRONG class PhanquyenService (trước dấu } cuối cùng của class).

//   // ----- ĐỒNG BỘ QUYỀN CHO 1 BÁO CÁO ----- //
//   // Trả về mã quyền của báo cáo; chưa có dòng trong bảng phanQuyen thì tạo,
//   // đã có thì cập nhật lại tên cho khớp tiêu đề báo cáo.
//   async syncReportPermission(report: {
//     id: number;
//     title: string;
//     permissionCode?: string | null;
//   }) {
//     const code = report.permissionCode || `REPORT_BI_${report.id}_VIEW`;
//     const name = `Xem báo cáo: ${report.title}`;
//     // Mỗi báo cáo là 1 dòng (module) riêng trong ma trận vai trò, chỉ có cột "Xem"
//     const moduleName = `Báo cáo: ${report.title}`;

//     const exist = await this.prisma.phanQuyen.findFirst({ where: { code } });

//     if (exist) {
//       await this.prisma.phanQuyen.update({
//         where: { id: exist.id },
//         data: { name, module: moduleName, status: true },
//       });
//     } else {
//       await this.prisma.phanQuyen.create({
//         data: {
//           code,
//           name,
//           module: moduleName,
//           status: true,
//           createDate: new Date(),
//         },
//       });
//     }

//     return code;
//   }

//   // ----- BỔ SUNG QUYỀN CHO BÁO CÁO CŨ (chạy 1 lần) ----- //
//   async syncAllReportPermissions(
//     reports: { id: number; title: string; permissionCode?: string | null }[],
//   ) {
//     const codes: string[] = [];
//     for (const r of reports) {
//       codes.push(await this.syncReportPermission(r));
//     }
//     return { message: 'Thành công', total: codes.length, codes };
//   }

//   // ----- TẮT QUYỀN KHI BÁO CÁO BỊ XOÁ (xoá mềm) ----- //
//   async disableReportPermission(report: {
//     id: number;
//     permissionCode?: string | null;
//   }) {
//     const code = report.permissionCode || `REPORT_BI_${report.id}_VIEW`;
//     await this.prisma.phanQuyen.updateMany({
//       where: { code },
//       data: { status: false },
//     });
//   }
// }
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

import { dangXuatUsers, tinhQuyenUser } from '../config/quyen';

const chuanHoaMa = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toUpperCase();

@Injectable()
export class PhanquyenService {
  prisma = new PrismaClient();

  // ----- LẤY THÔNG TIN PHÂN QUYỀN ----- //
  async getAllPq() {
    const content = await this.prisma.phanQuyen.findMany({
      where: {
        status: true,
      },
      orderBy: [
        {
          module: 'asc',
        },
        {
          name: 'asc',
        },
      ],
    });

    return {
      message: 'Thành công',
      content,
      date: new Date(),
    };
  }

  // ----- TẠO PHÂN QUYỀN ----- //
  async createPq(body: any) {
    const check = await this.prisma.phanQuyen.findFirst({
      where: {
        code: body.code,
      },
    });

    if (check) {
      throw new BadRequestException('Phân quyền này đã tồn tại');
    }

    const data = await this.prisma.phanQuyen.create({
      data: {
        code: body.code,
        name: body.name,
        module: body.module,
        status: Boolean(true),
        createDate: new Date(),
      },
    });

    return { message: 'Thành công', data, date: new Date() };
  }

  // =====================================================================
  // PHÂN QUYỀN THEO NGƯỜI DÙNG
  // =====================================================================

  // Ai được xem / sửa phân quyền người dùng (chỉ cần thoả 1 trong các điều kiện):
  //  1. Có quyền thuộc module PHAN_QUYEN trong vai trò (đã tick ở trang Vai trò):
  //     - xem: có bất kỳ quyền PHAN_QUYEN_*
  //     - lưu: có quyền sửa (PHAN_QUYEN_UPDATE / _EDIT / _SUA)
  //  2. userName là 'admin';
  //  3. userName nằm trong .env:  PHAN_QUYEN_USERS=cuong.ha,abc.xyz
  //  4. Có mã quyền khai báo thêm ở .env:  PHAN_QUYEN_CODES=MA_1,MA_2
  // Không thoả cái nào thì báo 403.
  private async kiemTraNguoiThaoTac(
    actor: { userId: number; permissions?: string[] },
    ghi: boolean,
  ) {
    const danhSach = (v?: string) =>
      String(v ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);

    const chuanHoa = (v: unknown) => chuanHoaMa(v).replace(/[.\-:/\s]+/g, '_');

    const quyen = (actor.permissions ?? []).map(chuanHoa);

    // 1. Quyền module PHAN_QUYEN của vai trò
    const coQuyenModule = quyen.some((code) => {
      if (!code.startsWith('PHAN_QUYEN_')) return false;
      if (!ghi) return true;
      return /(^|_)(UPDATE|EDIT|SUA)(_|$)/.test(code);
    });
    if (coQuyenModule) return;

    // 4. Mã quyền khai báo thêm ở .env
    const maDuocPhep = danhSach(process.env.PHAN_QUYEN_CODES).map(chuanHoa);
    if (quyen.some((c) => maDuocPhep.includes(c))) return;

    // 2 + 3. Tài khoản admin hoặc nằm trong danh sách .env
    const u = await this.prisma.users.findUnique({
      where: { userId: Number(actor.userId) },
      select: { userName: true },
    });

    const ten = (u?.userName ?? '').toLowerCase();
    const userDuocPhep = danhSach(process.env.PHAN_QUYEN_USERS).map((x) =>
      x.toLowerCase(),
    );
    if (ten === 'admin' || userDuocPhep.includes(ten)) return;

    throw new ForbiddenException('Bạn không có quyền phân quyền người dùng');
  }

  // ----- LẤY VAI TRÒ + QUYỀN RIÊNG CỦA 1 NGƯỜI ----- //
  async getQuyenUser(
    userId: number,
    actor: { userId: number; permissions?: string[] },
  ) {
    await this.kiemTraNguoiThaoTac(actor, false);

    const user = await this.prisma.users.findUnique({
      where: { userId },
      select: {
        userId: true,
        userName: true,
        fullName: true,
        vaiTroId: true,
        boPhan: { select: { name: true } },
      },
    });

    if (!user) {
      throw new NotFoundException('Người dùng không tồn tại');
    }

    const rieng = await this.prisma.usersPhanQuyen.findMany({
      where: { userId },
      select: { loai: true, phanQuyen: { select: { code: true } } },
    });

    return {
      message: 'Thành công',
      content: {
        user,
        quyenRieng: rieng
          .filter((r) => r.phanQuyen?.code)
          .map((r) => ({
            code: r.phanQuyen!.code as string,
            loai: r.loai === 'DENY' ? 'DENY' : 'ALLOW',
          })),
      },
      date: new Date(),
    };
  }

  // ----- LƯU VAI TRÒ + QUYỀN RIÊNG CỦA 1 NGƯỜI ----- //
  async luuQuyenUser(
    body: {
      userId: number;
      vaiTroId?: number | null;
      quyenRieng?: { code: string; loai?: string }[];
    },
    actor: { userId: number; fullName?: string | null; permissions?: string[] },
  ) {
    await this.kiemTraNguoiThaoTac(actor, true);

    const userId = Number(body.userId);
    if (!userId) throw new BadRequestException('Người dùng không hợp lệ');

    const user = await this.prisma.users.findUnique({
      where: { userId },
      select: { userId: true, userName: true, fullName: true, vaiTroId: true },
    });
    if (!user) throw new NotFoundException('Người dùng không tồn tại');

    // Vai trò mới (null = bỏ vai trò)
    const vaiTroId =
      body.vaiTroId === null || body.vaiTroId === undefined
        ? null
        : Number(body.vaiTroId);

    if (vaiTroId) {
      const role = await this.prisma.vaiTro.findUnique({
        where: { id: vaiTroId },
        select: { id: true },
      });
      if (!role) throw new BadRequestException('Vai trò không tồn tại');
    }

    // Chuẩn hoá quyền riêng, mỗi mã chỉ giữ 1 dòng
    const map = new Map<string, 'ALLOW' | 'DENY'>();
    for (const q of body.quyenRieng ?? []) {
      const code = chuanHoaMa(q?.code);
      if (!code) continue;
      map.set(code, String(q.loai).toUpperCase() === 'DENY' ? 'DENY' : 'ALLOW');
    }

    const codes = [...map.keys()];
    const pqs = codes.length
      ? await this.prisma.phanQuyen.findMany({
          where: { code: { in: codes }, status: true },
          select: { id: true, code: true },
        })
      : [];

    const found = new Set(pqs.map((p) => chuanHoaMa(p.code)));
    const invalid = codes.filter((c) => !found.has(c));
    if (invalid.length) {
      throw new BadRequestException(
        `Quyền không tồn tại hoặc đã ngừng sử dụng: ${invalid.join(', ')}`,
      );
    }

    const truoc = await tinhQuyenUser(userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.users.update({
        where: { userId },
        data: { vaiTroId, modifiedDate: new Date() },
      });

      await tx.usersPhanQuyen.deleteMany({ where: { userId } });

      if (pqs.length) {
        await tx.usersPhanQuyen.createMany({
          data: pqs.map((p) => ({
            userId,
            phanQuyenId: p.id,
            loai: map.get(chuanHoaMa(p.code)) as string,
          })),
        });
      }
    });

    const sau = await tinhQuyenUser(userId);

    const them = sau.filter((c) => !truoc.includes(c));
    const bot = truoc.filter((c) => !sau.includes(c));
    const doiVaiTro = (user.vaiTroId ?? null) !== vaiTroId;
    const coThayDoi = doiVaiTro || them.length > 0 || bot.length > 0;

    // Chỉ đăng xuất khi quyền hiệu lực thật sự thay đổi
    if (coThayDoi) {
      await dangXuatUsers(
        [userId],
        'Quyền của bạn vừa được thay đổi, vui lòng đăng nhập lại',
      );

      await this.prisma.history.create({
        data: {
          userEdit: actor.fullName ?? String(actor.userId),
          module: 'PHÂN QUYỀN',
          action: 'CẬP NHẬT',
          recordId: String(userId),
          description: `Phân quyền người dùng ${user.fullName || user.userName}`,
          oldData: { vaiTroId: user.vaiTroId, quyen: truoc },
          newData: { vaiTroId, quyen: sau, them, bot },
        },
      });
    }

    return {
      message: coThayDoi
        ? 'Cập nhật phân quyền thành công, người dùng sẽ phải đăng nhập lại'
        : 'Không có thay đổi nào về quyền',
      dangXuat: coThayDoi,
      them,
      bot,
      date: new Date(),
    };
  }

  // ----- ĐỒNG BỘ QUYỀN CHO 1 BÁO CÁO ----- //
  // Trả về mã quyền của báo cáo; chưa có dòng trong bảng phanQuyen thì tạo,
  // đã có thì cập nhật lại tên cho khớp tiêu đề báo cáo.
  async syncReportPermission(report: {
    id: number;
    title: string;
    permissionCode?: string | null;
  }) {
    const code = report.permissionCode || `REPORT_BI_${report.id}_VIEW`;
    const name = `Xem báo cáo: ${report.title}`;
    // Mỗi báo cáo là 1 dòng (module) riêng trong ma trận vai trò, chỉ có cột "Xem"
    const moduleName = `Báo cáo: ${report.title}`;

    const exist = await this.prisma.phanQuyen.findFirst({ where: { code } });

    if (exist) {
      await this.prisma.phanQuyen.update({
        where: { id: exist.id },
        data: { name, module: moduleName, status: true },
      });
    } else {
      await this.prisma.phanQuyen.create({
        data: {
          code,
          name,
          module: moduleName,
          status: true,
          createDate: new Date(),
        },
      });
    }

    return code;
  }

  // ----- BỔ SUNG QUYỀN CHO BÁO CÁO CŨ (chạy 1 lần) ----- //
  async syncAllReportPermissions(
    reports: { id: number; title: string; permissionCode?: string | null }[],
  ) {
    const codes: string[] = [];
    for (const r of reports) {
      codes.push(await this.syncReportPermission(r));
    }
    return { message: 'Thành công', total: codes.length, codes };
  }

  // ----- TẮT QUYỀN KHI BÁO CÁO BỊ XOÁ (xoá mềm) ----- //
  async disableReportPermission(report: {
    id: number;
    permissionCode?: string | null;
  }) {
    const code = report.permissionCode || `REPORT_BI_${report.id}_VIEW`;
    await this.prisma.phanQuyen.updateMany({
      where: { code },
      data: { status: false },
    });
  }
}
