import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class BophanService {
  prisma = new PrismaClient();

  // ----- LẤY DANH SÁCH KHỐI ----- //
  async getDataKhoi() {
    const content = await this.prisma.khoi.findMany({});
    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- LẤY DANH SÁCH BỘ PHẬN ----- //
  async getDataBp() {
    const list = await this.prisma.boPhan.findMany({
      where: { status: true },
      include: {
        khoiBpUser: {
          select: {
            maKhoi: true,
            khoi: { select: { tenKhoi: true } },
            users: {
              select: {
                userId: true,
                userName: true,
                fullName: true,
                chucVu: true,
              },
            },
          },
        },
      },
      orderBy: { status: 'desc' },
    });

    const content = list.map(({ khoiBpUser, ...bp }) => {
      // 1 bộ phận chỉ thuộc 1 khối, lấy từ dòng nào có maKhoi
      const khoiRow = khoiBpUser.find((row) => row.maKhoi);

      // Gom user (bỏ dòng không có user, bỏ trùng)
      const userMap = new Map<number, any>();
      khoiBpUser.forEach((row) => {
        if (row.users) userMap.set(row.users.userId, row.users);
      });

      return {
        ...bp,
        maKhoi: khoiRow?.maKhoi ?? null,
        tenKhoi: khoiRow?.khoi?.tenKhoi ?? null,
        users: [...userMap.values()],
      };
    });

    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- TẠO BỘ PHẬN ----- //
  async createBp(body: any, currentUser: string) {
    console.log(currentUser);

    const checkBp = await this.prisma.boPhan.findFirst({
      where: { maBp: body.maBp },
    });

    if (checkBp) {
      throw new HttpException(
        { status: HttpStatus.BAD_REQUEST, message: 'Mã bộ phận đã tồn tại' },
        HttpStatus.BAD_REQUEST,
      );
    }

    // Bộ phận bắt buộc thuộc 1 khối
    const maKhoi = String(body.tenKhoi ?? '').trim();

    if (!maKhoi) {
      throw new HttpException(
        { status: HttpStatus.BAD_REQUEST, message: 'Vui lòng chọn khối' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const khoi = await this.prisma.khoi.findUnique({ where: { maKhoi } });

    if (!khoi) {
      throw new HttpException(
        { status: HttpStatus.BAD_REQUEST, message: 'Khối không tồn tại' },
        HttpStatus.BAD_REQUEST,
      );
    }

    // Tạo bộ phận + gán khối + ghi lịch sử trong cùng một transaction
    const data = await this.prisma.$transaction(async (tx) => {
      const bp = await tx.boPhan.create({
        data: {
          maBp: body.maBp,
          name: body.name,
          quanLyBp: Number(body.quanLyBp),
          status: true,
          createDate: new Date(),
        },
      });

      await tx.khoiBpUser.create({
        data: { maKhoi, boPhanId: bp.id },
      });

      await tx.history.create({
        data: {
          userEdit: currentUser,
          module: 'BỘ PHẬN',
          action: 'TẠO',
          recordId: String(bp.id),
          description: `Tạo mã bộ phận ${bp.maBp} - ${bp.name} (khối ${khoi.tenKhoi ?? maKhoi})`,
          newData: {
            maBp: bp.maBp,
            name: bp.name,
            quanLyBp: body.quanLyBp,
            status: bp.status,
            maKhoi,
          },
        },
      });

      return bp;
    });

    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- SỬA THÔNG TIN BỘ PHẬN ----- //
  async editBp(body: any, currentUser: string) {
    const checkBp = await this.prisma.boPhan.findFirst({
      where: {
        id: body.id,
      },
    });

    if (!checkBp) {
      throw new HttpException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: 'Bộ phận này không tồn tại',
        },
        HttpStatus.BAD_REQUEST,
      );
    }
    const maKhoi = String(body.maKhoi ?? '').trim();

    const khoi = await this.prisma.khoi.findUnique({ where: { maKhoi } });

    if (!khoi) {
      throw new HttpException(
        { status: HttpStatus.BAD_REQUEST, message: 'Khối không tồn tại' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const data = await this.prisma.$transaction(async (tx) => {
      const bp = await tx.boPhan.update({
        where: {
          id: body.id,
        },
        data: {
          maBp: body.maBp,
          name: body.name,
          quanLyBp: Number(body.quanLyBp),
          status: body.status,
          modifiedDate: new Date(),
        },
      });

      const updated = await tx.khoiBpUser.updateMany({
        where: { boPhanId: bp.id },
        data: { maKhoi },
      });

      if (updated.count === 0) {
        await tx.khoiBpUser.create({ data: { maKhoi, boPhanId: bp.id } });
      }

      // Khối cũ của bộ phận (lấy trước khi cập nhật)
      const oldKhoiRow = await this.prisma.khoiBpUser.findFirst({
        where: { boPhanId: body.id, maKhoi: { not: null } },
        include: { khoi: true },
      });

      const oldMaKhoi = oldKhoiRow?.maKhoi ?? null;

      const changes: string[] = [];

      if (maKhoi !== oldMaKhoi) {
        changes.push(`Mã khối: "${oldMaKhoi}"→ "${maKhoi}"  `);
      }

      if (checkBp.maBp !== bp.maBp) {
        changes.push(`Mã bộ phận: "${checkBp.maBp}" → "${bp.maBp}" `);
      }

      if (checkBp.name !== bp.name) {
        changes.push(`Tên bộ phận: "${checkBp.name}" → "${bp.name}"`);
      }
      if (checkBp.quanLyBp !== bp.quanLyBp) {
        changes.push(
          `Trường bộ phận: "${checkBp.quanLyBp}" → "${bp.quanLyBp}"`,
        );
      }

      if (checkBp.status !== bp.status) {
        changes.push(`Trạng thái: "${checkBp.status}" → "${bp.status}"`);
      }

      await this.prisma.history.create({
        data: {
          userEdit: currentUser,
          module: 'BỘ PHẬN',
          action: 'CẬP NHẬT',
          recordId: String(bp.id),
          description:
            changes.length > 0
              ? `Cập nhật bộ phận ${bp.name}: ${changes.join(', ')}`
              : `Cập nhật bộ phận ${bp.name}`,
          oldData: {
            maBp: checkBp.maBp,
            name: checkBp.name,
            quanLyBp: checkBp.quanLyBp,
            status: checkBp.status,
          },
          newData: {
            maBp: bp.maBp,
            name: bp.name,
            quanLyBp: bp.quanLyBp,
            status: bp.status,
          },
        },
      });
      return bp;
    });

    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- TẠM NGƯNG THÔNG TIN BỘ PHẬN ----- //
  async delBp(id: number) {
    const checkBp = await this.prisma.boPhan.findFirst({
      where: {
        id: Number(id),
      },
    });

    if (!checkBp) {
      throw new HttpException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: 'Bộ phận này không tồn tại',
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const data = await this.prisma.boPhan.update({
      where: {
        id: Number(id),
      },
      data: {
        status: false,
        modifiedDate: new Date(),
      },
    });
    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- IMPORT ----- //
  async importBp(body: any[]) {
    const chunkSize = 10;

    for (let i = 0; i < body.length; i += chunkSize) {
      const chunk = body.slice(i, i + chunkSize);

      await Promise.all(
        chunk.map(async (item, index) => {
          try {
            const maBp = item['Mã bộ phận']?.toString().trim();

            if (!maBp) {
              console.log(`Dòng ${i + index + 2}: Thiếu mã bộ phận`);
              return;
            }

            const status =
              item['Trạng thái'] === '1' ||
              item['Trạng thái'] === 1 ||
              item['Trạng thái'] === true;

            await this.prisma.boPhan.upsert({
              where: {
                maBp,
              },
              update: {
                name: item['Tên bộ phận'],
                status,
                modifiedDate: new Date(),
              },
              create: {
                maBp,
                name: item['Tên bộ phận'],
                status,
                createDate: new Date(),
              },
            });
          } catch (error: any) {
            console.error(
              `Lỗi mã bộ phận ${item['Mã bộ phận']}`,
              error?.message || error,
            );
          }
        }),
      );

      console.log(
        `Đã xử lý ${Math.min(i + chunkSize, body.length)}/${body.length}`,
      );
    }
    return {
      success: true,
      total: body.length,
      message: 'Import thành công',
    };
  }
}
