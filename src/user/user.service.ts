import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { syncUsersFromLDAP } from 'src/config/ldap.services';

@Injectable()
export class UserService {
  prisma = new PrismaClient();

  // ----- LẤY THÔNG TIN USER ----- //
  async getAllUser() {
    const list = await this.prisma.users.findMany({
      include: {
        vaiTro: true,
        khoiBpUser: {
          where: { boPhanId: { not: null } },
          select: {
            maKhoi: true,
            khoi: { select: { tenKhoi: true } },
            boPhan: { select: { id: true, maBp: true, name: true } },
          },
        },
      },
      orderBy: { status: 'desc' },
    });

    // Bỏ pass và refreshToken để không lộ ra API
    const content = list.map(({ khoiBpUser, pass, refreshToken, ...user }) => {
      // Gom theo khối: mỗi khối có danh sách bộ phận được truy cập
      const khoiMap = new Map<string, any>();

      khoiBpUser.forEach((row) => {
        if (!row.boPhan) return;

        const key = row.maKhoi ?? '';

        if (!khoiMap.has(key)) {
          khoiMap.set(key, {
            maKhoi: row.maKhoi,
            tenKhoi: row.khoi?.tenKhoi ?? null,
            boPhan: [],
          });
        }

        const khoi = khoiMap.get(key);

        // bỏ trùng bộ phận
        if (!khoi.boPhan.some((b: any) => b.id === row.boPhan.id)) {
          khoi.boPhan.push(row.boPhan);
        }
      });

      const khoiBoPhan = [...khoiMap.values()];

      return {
        ...user,
        khoiBoPhan,
      };
    });

    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- TẠO USER ----- //
  async createUser(body: any, currentUser: string) {
    const checkUserName = await this.prisma.users.findFirst({
      where: {
        userName: body.userName,
      },
    });

    if (checkUserName) {
      throw new BadRequestException('Tên đăng nhập đã tồn tại');
    }

    const checkEmail = await this.prisma.users.findFirst({
      where: {
        email: body.email,
      },
    });

    if (checkEmail) {
      throw new BadRequestException('Email đã tồn tại');
    }

    const data = await this.prisma.users.create({
      data: {
        userName: body.userName,
        pass: bcrypt.hashSync(body.pass, 10),
        email: body.email,

        brithday: body.brithday ? new Date(body.brithday) : null,

        phone: body.phone || null,
        fullName: body.fullName,
        createDate: new Date(),
        status: true,
        address: body.address || '',
        authType: 'local',
        chucVu: body.chucVu || '',
        managerId: body.managerId ? Number(body.managerId) : null,

        boPhanId: Number(body.boPhan),

        vaiTroId: Number(body.vaiTro),
      },
    });

    const boPhan = data.boPhanId
      ? await this.prisma.boPhan.findUnique({
          where: {
            id: data.boPhanId,
          },
        })
      : null;

    const vaiTro = data.vaiTroId
      ? await this.prisma.vaiTro.findUnique({
          where: {
            id: data.vaiTroId,
          },
        })
      : null;

    await this.prisma.history.create({
      data: {
        userEdit: currentUser,
        module: 'USER',
        action: 'TẠO',
        recordId: String(data.userId),

        description:
          `Tạo người dùng ${data.userName}, ` +
          `bộ phận ${boPhan?.name ?? ''}, ` +
          `vai trò ${vaiTro?.name ?? ''}`,

        newData: {
          userName: data.userName,
          fullName: data.fullName,
          email: data.email,

          vaiTroId: data.vaiTroId,
          vaiTro: vaiTro?.name,

          boPhanId: data.boPhanId,
          boPhan: boPhan?.name,

          managerId: data.managerId,
        },
      },
    });

    return {
      message: 'Thành công',
      data,
      date: new Date(),
    };
  }

  // ----- EDIT USER ----- //
  // async editUser(body: any, currentUser: string) {
  //   console.log(body);

  //   // =================================================
  //   // Kiểm tra user tồn tại
  //   // =================================================
  //   const checkUser = await this.prisma.users.findUnique({
  //     where: {
  //       userId: Number(body.userId),
  //     },
  //   });

  //   if (!checkUser) {
  //     throw new HttpException(
  //       {
  //         status: HttpStatus.BAD_REQUEST,
  //         message: 'Người dùng không tồn tại',
  //       },
  //       HttpStatus.BAD_REQUEST,
  //     );
  //   }

  //   // =================================================
  //   // Không cho chọn chính mình làm quản lý
  //   // =================================================
  //   if (body.managerId && Number(body.managerId) === Number(body.userId)) {
  //     throw new HttpException(
  //       {
  //         status: HttpStatus.BAD_REQUEST,
  //         message: 'Không thể chọn chính mình làm quản lý',
  //       },
  //       HttpStatus.BAD_REQUEST,
  //     );
  //   }

  //   // =================================================
  //   // Lấy thông tin cũ để ghi history
  //   // =================================================
  //   const oldVaiTro = checkUser.vaiTroId
  //     ? await this.prisma.vaiTro.findUnique({
  //         where: {
  //           id: checkUser.vaiTroId,
  //         },
  //       })
  //     : null;

  //   const oldBoPhan = checkUser.boPhanId
  //     ? await this.prisma.boPhan.findUnique({
  //         where: {
  //           id: checkUser.boPhanId,
  //         },
  //       })
  //     : null;

  //   const oldManager = checkUser.managerId
  //     ? await this.prisma.users.findUnique({
  //         where: {
  //           userId: checkUser.managerId,
  //         },
  //         select: {
  //           userId: true,
  //           fullName: true,
  //         },
  //       })
  //     : null;

  //   // =================================================
  //   // Update user
  //   // =================================================
  //   const data = await this.prisma.users.update({
  //     where: {
  //       userId: Number(body.userId),
  //     },

  //     data: {
  //       fullName: body.fullName,
  //       userName: body.userName,
  //       email: body.email,

  //       brithday: body.brithday ? new Date(body.brithday) : null,

  //       phone: body.phone || null,

  //       address: body.address || '',
  //       chucVu: body.chucVu,
  //       status: Boolean(body.status),

  //       modifiedDate: new Date(),

  //       // FK trực tiếp
  //       vaiTroId: Number(body.vaiTro),
  //     },
  //   });

  //   // =================================================
  //   // Lấy thông tin mới sau update
  //   // =================================================
  //   const newVaiTro = data.vaiTroId
  //     ? await this.prisma.vaiTro.findUnique({
  //         where: {
  //           id: data.vaiTroId,
  //         },
  //       })
  //     : null;

  //   const newBoPhan = data.boPhanId
  //     ? await this.prisma.boPhan.findUnique({
  //         where: {
  //           id: data.boPhanId,
  //         },
  //       })
  //     : null;

  //   const newManager = data.managerId
  //     ? await this.prisma.users.findUnique({
  //         where: {
  //           userId: data.managerId,
  //         },
  //         select: {
  //           userId: true,
  //           fullName: true,
  //         },
  //       })
  //     : null;

  //   // =================================================
  //   // Ghi nhận thay đổi
  //   // =================================================
  //   const changes: string[] = [];

  //   if (checkUser.fullName !== data.fullName) {
  //     changes.push(`Họ tên: "${checkUser.fullName}" → "${data.fullName}"`);
  //   }

  //   if (checkUser.userName !== data.userName) {
  //     changes.push(
  //       `Tên đăng nhập: "${checkUser.userName}" → "${data.userName}"`,
  //     );
  //   }

  //   if (checkUser.email !== data.email) {
  //     changes.push(`Email: "${checkUser.email}" → "${data.email}"`);
  //   }

  //   if (checkUser.phone !== data.phone) {
  //     changes.push(`SĐT: "${checkUser.phone ?? ''}" → "${data.phone ?? ''}"`);
  //   }

  //   if (checkUser.brithday?.getTime() !== data.brithday?.getTime()) {
  //     changes.push(
  //       `Ngày sinh: "${checkUser.brithday ?? ''}" → "${data.brithday ?? ''}"`,
  //     );
  //   }

  //   if (checkUser.address !== data.address) {
  //     changes.push(
  //       `Địa chỉ: "${checkUser.address ?? ''}" → "${data.address ?? ''}"`,
  //     );
  //   }

  //   if (oldVaiTro?.name !== newVaiTro?.name) {
  //     changes.push(
  //       `Vai trò: "${oldVaiTro?.name ?? ''}" → "${newVaiTro?.name ?? ''}"`,
  //     );
  //   }

  //   if (oldBoPhan?.name !== newBoPhan?.name) {
  //     changes.push(
  //       `Bộ phận: "${oldBoPhan?.name ?? ''}" → "${newBoPhan?.name ?? ''}"`,
  //     );
  //   }

  //   if (oldManager?.userId !== newManager?.userId) {
  //     changes.push(
  //       `Quản lý: "${oldManager?.fullName ?? 'Không có'}" → "${newManager?.fullName ?? 'Không có'}"`,
  //     );
  //   }

  //   if (checkUser.status !== data.status) {
  //     changes.push(`Trạng thái: "${checkUser.status}" → "${data.status}"`);
  //   }

  //   // =================================================
  //   // History
  //   // =================================================
  //   await this.prisma.history.create({
  //     data: {
  //       userEdit: currentUser,

  //       module: 'USER',

  //       action: 'CẬP NHẬT',

  //       recordId: String(data.userId),

  //       description:
  //         changes.length > 0
  //           ? `Cập nhật người dùng ${data.userName}: ${changes.join(', ')}`
  //           : `Cập nhật người dùng ${data.userName}`,

  //       oldData: {
  //         userName: checkUser.userName,
  //         fullName: checkUser.fullName,
  //         email: checkUser.email,
  //         phone: checkUser.phone,
  //         brithday: checkUser.brithday,
  //         address: checkUser.address,
  //         status: checkUser.status,
  //         chucVu: checkUser.chucVu,
  //         vaiTroId: checkUser.vaiTroId,
  //         vaiTro: oldVaiTro?.name,

  //         boPhanId: checkUser.boPhanId,
  //         boPhan: oldBoPhan?.name,

  //         managerId: checkUser.managerId,
  //         manager: oldManager?.fullName,
  //       },

  //       newData: {
  //         userName: data.userName,
  //         fullName: data.fullName,
  //         email: data.email,
  //         phone: data.phone,
  //         brithday: data.brithday,
  //         address: data.address,
  //         status: data.status,

  //         vaiTroId: data.vaiTroId,
  //         vaiTro: newVaiTro?.name,

  //         boPhanId: data.boPhanId,
  //         boPhan: newBoPhan?.name,

  //         managerId: data.managerId,
  //         manager: newManager?.fullName,
  //       },
  //     },
  //   });

  //   return {
  //     message: 'Cập nhật thành công',
  //     data: {
  //       ...data,

  //       vaiTro: newVaiTro,
  //       boPhan: newBoPhan,
  //       manager: newManager,
  //     },
  //   };
  // }
  async editUser(body: any, currentUser: string) {
    const userId = Number(body.userId);

    // =================================================
    // Kiểm tra user tồn tại
    // =================================================
    const checkUser = await this.prisma.users.findUnique({
      where: { userId },
    });

    if (!checkUser) {
      throw new HttpException(
        { status: HttpStatus.BAD_REQUEST, message: 'Người dùng không tồn tại' },
        HttpStatus.BAD_REQUEST,
      );
    }

    // =================================================
    // Không cho chọn chính mình làm quản lý
    // =================================================
    if (body.managerId && Number(body.managerId) === userId) {
      throw new HttpException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: 'Không thể chọn chính mình làm quản lý',
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    // =================================================
    // Danh sách bộ phận FE gửi lên: boPhan: ['1', '5'] (hoặc 1 giá trị đơn)
    // undefined = FE không gửi -> giữ nguyên, không đụng đến phân quyền bộ phận
    // =================================================
    const hasBoPhan = body.boPhan !== undefined;

    const rawBoPhan: unknown[] = hasBoPhan
      ? Array.isArray(body.boPhan)
        ? body.boPhan
        : [body.boPhan]
      : [];

    const boPhanIds: number[] = [
      ...new Set<number>(
        rawBoPhan
          .map((item) => Number(item))
          .filter((id) => Number.isInteger(id) && id > 0),
      ),
    ];

    if (hasBoPhan && boPhanIds.length > 0) {
      const count = await this.prisma.boPhan.count({
        where: { id: { in: boPhanIds } },
      });

      if (count !== boPhanIds.length) {
        throw new HttpException(
          { status: HttpStatus.BAD_REQUEST, message: 'Bộ phận không tồn tại' },
          HttpStatus.BAD_REQUEST,
        );
      }
    }
    console.log('boPhanIds:', boPhanIds, 'hasBoPhan:', hasBoPhan);
    // =================================================
    // Thông tin cũ để ghi history
    // =================================================
    const oldVaiTro = checkUser.vaiTroId
      ? await this.prisma.vaiTro.findUnique({
          where: { id: checkUser.vaiTroId },
        })
      : null;

    const oldManager = checkUser.managerId
      ? await this.prisma.users.findUnique({
          where: { userId: checkUser.managerId },
          select: { userId: true, fullName: true },
        })
      : null;

    // Các bộ phận user đang được gán (bảng khoiBpUser)
    const oldRows = await this.prisma.khoiBpUser.findMany({
      where: { userId, boPhanId: { not: null } },
      select: { boPhanId: true, boPhan: { select: { name: true } } },
    });

    const oldBoPhanMap = new Map<number, string>();
    oldRows.forEach((row) => {
      if (row.boPhanId) oldBoPhanMap.set(row.boPhanId, row.boPhan?.name ?? '');
    });

    // =================================================
    // Update user + đồng bộ bộ phận trong 1 transaction
    // =================================================
    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.users.update({
        where: { userId },
        data: {
          fullName: body.fullName,
          userName: body.userName,
          email: body.email,
          brithday: body.brithday ? new Date(body.brithday) : null,
          phone: body.phone || null,
          address: body.address || '',
          chucVu: body.chucVu,
          status: Boolean(body.status),
          modifiedDate: new Date(),

          vaiTroId: Number(body.vaiTro),

          // Quản lý: bản cũ chưa cập nhật trường này nên không đổi được
          managerId: body.managerId ? Number(body.managerId) : null,

          // Bộ phận chính = bộ phận đầu tiên trong danh sách
          // (bỏ dòng này nếu không muốn đụng đến users.boPhanId)
          ...(hasBoPhan ? { boPhanId: boPhanIds[0] ?? null } : {}),
        },
      });

      if (hasBoPhan) {
        // Xoá các bộ phận không còn được chọn
        await tx.khoiBpUser.deleteMany({
          where: {
            userId,
            ...(boPhanIds.length > 0 ? { boPhanId: { notIn: boPhanIds } } : {}),
          },
        });

        // Thêm các bộ phận mới
        const existed = new Set(
          (
            await tx.khoiBpUser.findMany({
              where: { userId },
              select: { boPhanId: true },
            })
          ).map((row) => row.boPhanId),
        );

        const toAdd = boPhanIds.filter((id) => !existed.has(id));

        if (toAdd.length > 0) {
          // Mã khối của từng bộ phận (lấy từ các dòng đã có của bộ phận đó)
          const khoiRows = await tx.khoiBpUser.findMany({
            where: { boPhanId: { in: toAdd }, maKhoi: { not: null } },
            select: { boPhanId: true, maKhoi: true },
            distinct: ['boPhanId'],
          });

          const khoiOf = new Map<number, string | null>();
          khoiRows.forEach((row) =>
            khoiOf.set(row.boPhanId as number, row.maKhoi),
          );

          await tx.khoiBpUser.createMany({
            data: toAdd.map((boPhanId) => ({
              boPhanId,
              userId,
              maKhoi: khoiOf.get(boPhanId) ?? null,
            })),
          });
        }
      }

      return user;
    });

    const data = result;

    // =================================================
    // Thông tin mới sau update
    // =================================================
    const newVaiTro = data.vaiTroId
      ? await this.prisma.vaiTro.findUnique({ where: { id: data.vaiTroId } })
      : null;

    const newManager = data.managerId
      ? await this.prisma.users.findUnique({
          where: { userId: data.managerId },
          select: { userId: true, fullName: true },
        })
      : null;

    const newBoPhanList = await this.prisma.boPhan.findMany({
      where: { id: { in: hasBoPhan ? boPhanIds : [...oldBoPhanMap.keys()] } },
      select: { id: true, maBp: true, name: true },
    });

    // =================================================
    // Ghi nhận thay đổi
    // =================================================
    const changes: string[] = [];

    if (checkUser.fullName !== data.fullName) {
      changes.push(`Họ tên: "${checkUser.fullName}" → "${data.fullName}"`);
    }

    if (checkUser.userName !== data.userName) {
      changes.push(
        `Tên đăng nhập: "${checkUser.userName}" → "${data.userName}"`,
      );
    }

    if (checkUser.email !== data.email) {
      changes.push(`Email: "${checkUser.email}" → "${data.email}"`);
    }

    if (checkUser.phone !== data.phone) {
      changes.push(`SĐT: "${checkUser.phone ?? ''}" → "${data.phone ?? ''}"`);
    }

    if (checkUser.brithday?.getTime() !== data.brithday?.getTime()) {
      changes.push(
        `Ngày sinh: "${checkUser.brithday ?? ''}" → "${data.brithday ?? ''}"`,
      );
    }

    if (checkUser.address !== data.address) {
      changes.push(
        `Địa chỉ: "${checkUser.address ?? ''}" → "${data.address ?? ''}"`,
      );
    }

    if (oldVaiTro?.name !== newVaiTro?.name) {
      changes.push(
        `Vai trò: "${oldVaiTro?.name ?? ''}" → "${newVaiTro?.name ?? ''}"`,
      );
    }

    // So sánh danh sách bộ phận (theo id, không phụ thuộc thứ tự)
    const oldIds = [...oldBoPhanMap.keys()].sort((a, b) => a - b);
    const newIds = newBoPhanList.map((b) => b.id).sort((a, b) => a - b);

    if (hasBoPhan && oldIds.join(',') !== newIds.join(',')) {
      changes.push(
        `Bộ phận: "${[...oldBoPhanMap.values()].join(', ')}" → "${newBoPhanList
          .map((b) => b.name)
          .join(', ')}"`,
      );
    }

    if (oldManager?.userId !== newManager?.userId) {
      changes.push(
        `Quản lý: "${oldManager?.fullName ?? 'Không có'}" → "${newManager?.fullName ?? 'Không có'}"`,
      );
    }

    if (checkUser.status !== data.status) {
      changes.push(`Trạng thái: "${checkUser.status}" → "${data.status}"`);
    }

    // =================================================
    // History
    // =================================================
    await this.prisma.history.create({
      data: {
        userEdit: currentUser,
        module: 'USER',
        action: 'CẬP NHẬT',
        recordId: String(data.userId),
        description:
          changes.length > 0
            ? `Cập nhật người dùng ${data.userName}: ${changes.join(', ')}`
            : `Cập nhật người dùng ${data.userName}`,

        oldData: {
          userName: checkUser.userName,
          fullName: checkUser.fullName,
          email: checkUser.email,
          phone: checkUser.phone,
          brithday: checkUser.brithday,
          address: checkUser.address,
          status: checkUser.status,
          chucVu: checkUser.chucVu,
          vaiTroId: checkUser.vaiTroId,
          vaiTro: oldVaiTro?.name,
          boPhanIds: oldIds,
          boPhan: [...oldBoPhanMap.values()],
          managerId: checkUser.managerId,
          manager: oldManager?.fullName,
        },

        newData: {
          userName: data.userName,
          fullName: data.fullName,
          email: data.email,
          phone: data.phone,
          brithday: data.brithday,
          address: data.address,
          status: data.status,
          chucVu: data.chucVu,
          vaiTroId: data.vaiTroId,
          vaiTro: newVaiTro?.name,
          boPhanIds: newIds,
          boPhan: newBoPhanList.map((b) => b.name),
          managerId: data.managerId,
          manager: newManager?.fullName,
        },
      },
    });

    return {
      message: 'Cập nhật thành công',
      data: {
        ...data,
        vaiTro: newVaiTro,
        boPhan: newBoPhanList,
        manager: newManager,
      },
    };
  }

  // ----- ĐỔI MẬT KHẨU ----- //
  async changePass(body: any, currentUser: string) {
    const checkUser = await this.prisma.users.findFirst({
      where: { userId: body.userId },
    });

    if (!checkUser) {
      throw new HttpException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: 'User này không tồn tại',
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const passWord = bcrypt.hashSync(body.pass, 10);

    const data = await this.prisma.users.update({
      where: {
        userId: body.userId,
      },
      data: {
        pass: passWord,
        modifiedDate: new Date(),
      },
    });

    await this.prisma.history.create({
      data: {
        userEdit: currentUser,
        module: 'USER',
        action: 'ĐỔI MẬT KHẨU',
        recordId: String(data.userId),
        description: `${currentUser} thay đổi mật khẩu người dùng ${data.userName}`,
        newData: {
          userName: data.userName,
        },
      },
    });

    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- TẠM NGƯNG USER ----- //
  async delUser(id: number, currentUser: string) {
    const checkUser = await this.prisma.users.findFirst({
      where: {
        userId: Number(id),
      },
    });

    if (!checkUser) {
      throw new HttpException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: 'User này không tồn tại',
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const data = await this.prisma.users.update({
      where: {
        userId: Number(id),
      },
      data: {
        status: false,
        modifiedDate: new Date(),
      },
    });

    await this.prisma.history.create({
      data: {
        userEdit: currentUser,
        module: 'USER',
        action: 'CẬP NHẬT',
        recordId: String(data.userId),
        description: `${currentUser} tạm ngưng người dùng ${data.userName}`,
        newData: {
          userName: data.userName,
          status: data.status,
        },
      },
    });

    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- LẤY THÔNG TIN MỘT USER ----- //
  async getUserInfo(id: number) {
    const checkUser = await this.prisma.users.findFirst({
      where: {
        userId: Number(id),
      },
    });

    if (!checkUser) {
      throw new HttpException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: 'User này không tồn tại',
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const content = await this.prisma.users.findFirst({
      where: {
        userId: Number(id),
      },
      include: {
        boPhan: true,
      },
    });

    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- EDIT THÔNG TIN 1 USER ----- //
  async editUserInfo(body: any, currentUser: string) {
    console.log(body);

    const checkUser = await this.prisma.users.findFirst({
      where: {
        userId: body.userId,
      },
    });

    if (!checkUser) {
      throw new HttpException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: 'User này không đúng',
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const data = await this.prisma.users.update({
      where: {
        userId: checkUser.userId,
      },
      data: {
        userId: checkUser.userId,
        fullName: body.fullName,
        email: body.email,
        phone: body.phone,
        brithday: body.brithday ? new Date(body.brithday).toISOString() : null,
        address: body.address || null,
      },
    });

    const changes: string[] = [];

    if (checkUser.fullName !== data.fullName) {
      changes.push(`Họ tên: "${checkUser.fullName}" → "${data.fullName}"`);
    }

    if (checkUser.email !== data.email) {
      changes.push(`Email: "${checkUser.email}" → "${data.email}"`);
    }

    if (checkUser.phone !== data.phone) {
      changes.push(`SĐT: "${checkUser.phone ?? ''}" → "${data.phone ?? ''}"`);
    }

    if (checkUser.brithday !== data.brithday) {
      changes.push(
        `Ngày sinh: "${checkUser.brithday ?? ''}" → "${data.brithday ?? ''}"`,
      );
    }
    if (checkUser.address !== data.address) {
      changes.push(
        `Địa chỉ: "${checkUser.address ?? ''}" → "${data.address ?? ''}"`,
      );
    }

    await this.prisma.history.create({
      data: {
        userEdit: currentUser,
        module: 'USER',
        action: 'USER CẬP NHẬT',
        recordId: String(data.userId),
        description:
          changes.length > 0
            ? `Cập nhật người dùng ${data.userName}: ${changes.join(', ')}`
            : `Cập nhật người dùng ${data.userName}`,

        oldData: {
          userName: checkUser.userName,
          fullName: checkUser.fullName,
          email: checkUser.email,
          phone: checkUser.phone,
          brithday: checkUser.brithday,
          address: checkUser.address,
        },

        newData: {
          userName: data.userName,
          fullName: data.fullName,
          email: data.email,
          phone: data.phone,
          brithday: data.brithday,
          address: data.address,
        },
      },
    });
    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- LẤY USER DOMAIN ----- //
  async syncUserDomain() {
    try {
      const ldapUsers = await syncUsersFromLDAP();
      let synced = 0;

      for (const u of ldapUsers) {
        const username = u.sAMAccountName || u.samaccountname;

        if (!username) {
          console.log('❌ skip:', u);
          continue;
        }

        // console.log('👉 SYNC:', username);

        await this.prisma.users.upsert({
          where: {
            userName: username,
          },
          update: {},
          create: {
            userName: username,
            fullName: u.cn || '',
            email: u.mail || '',
            authType: 'domain',
            vaiTroId: 4,
          },
        });

        synced++;
      }

      return {
        message: 'Sync thành công',
        ldapTotal: ldapUsers.length,
        syncedTotal: synced,
      };
    } catch (error) {
      console.log(error);
      throw new Error('Lỗi sync LDAP');
    }
  }
}
