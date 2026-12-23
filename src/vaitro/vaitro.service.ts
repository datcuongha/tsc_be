// import {
//   BadRequestException,
//   HttpException,
//   HttpStatus,
//   Injectable,
//   NotFoundException,
// } from '@nestjs/common';
// import { PrismaClient } from '@prisma/client';

// @Injectable()
// export class VaitroService {
//   prisma = new PrismaClient();

//   // ----- LẤY THÔNG TIN VAI TRÒ ----- //
//   async getAllRole() {
//     const content = await this.prisma.vaiTro.findMany();
//     return { message: 'Thành công', content, date: new Date() };
//   }

//   // ----- TẠO VAI TRÒ ----- //
//   async createRole(body: {
//     name: string;
//     dienGiai?: string;
//     phanQuyen?: string[];
//   }) {
//     const checkRole = await this.prisma.vaiTro.findFirst({
//       where: {
//         name: body.name,
//       },
//     });

//     if (checkRole) {
//       throw new BadRequestException('Vai trò này đã tồn tại');
//     }

//     const permissionCodes = [
//       ...new Set(
//         (body.phanQuyen ?? [])
//           .map((code) => String(code).trim().toUpperCase())
//           .filter(Boolean),
//       ),
//     ];

//     return this.prisma.$transaction(async (tx) => {
//       // Kiểm tra danh sách quyền trước khi tạo vai trò
//       const permissions =
//         permissionCodes.length > 0
//           ? await tx.phanQuyen.findMany({
//               where: {
//                 code: {
//                   in: permissionCodes,
//                 },
//                 status: true,
//               },
//               select: {
//                 id: true,
//                 code: true,
//               },
//             })
//           : [];

//       const foundCodes = new Set(
//         permissions
//           .map((permission) => permission.code?.trim().toUpperCase())
//           .filter(Boolean),
//       );

//       const invalidCodes = permissionCodes.filter(
//         (code) => !foundCodes.has(code),
//       );

//       if (invalidCodes.length > 0) {
//         throw new BadRequestException(
//           `Quyền không tồn tại hoặc đã ngừng sử dụng: ${invalidCodes.join(', ')}`,
//         );
//       }
//       const name = typeof body.name === 'string' ? body.name.trim() : null;
//       // Tạo vai trò
//       const role = await tx.vaiTro.create({
//         data: {
//           name,
//           dienGiai: String(body.dienGiai ?? '').trim(),
//           status: true,
//           createDate: new Date(),
//         },
//       });

//       // Gán quyền cho vai trò vừa tạo
//       if (permissions.length > 0) {
//         await tx.vaiTro_phanQuyen.createMany({
//           data: permissions.map((permission) => ({
//             vaiTroId: role.id,
//             phanQuyenId: permission.id,
//           })),
//           skipDuplicates: true,
//         });
//       }

//       return {
//         message: 'Tạo vai trò và phân quyền thành công',
//         data: {
//           ...role,
//           phanQuyen: permissionCodes,
//         },
//         date: new Date(),
//       };
//     });
//   }

//   // ----- SỬA THÔNG TIN VAI TRÒ ----- //
//   async editRole(body: any) {
//     const vaiTroId = Number(body.id);
//     const name = String(body.name ?? '').trim();

//     if (!vaiTroId) {
//       throw new BadRequestException('Vai trò không hợp lệ');
//     }

//     if (!name) {
//       throw new BadRequestException('Vui lòng nhập tên vai trò');
//     }

//     const rawPermissionCodes: string[] = Array.isArray(body.phanQuyen)
//       ? body.phanQuyen.map((code) => String(code))
//       : [];

//     const permissionCodes: string[] = [
//       ...new Set<string>(
//         rawPermissionCodes
//           .map((code) => code.trim().toUpperCase())
//           .filter((code) => code.length > 0),
//       ),
//     ];

//     return this.prisma.$transaction(async (tx) => {
//       const roleExists = await tx.vaiTro.findUnique({
//         where: {
//           id: vaiTroId,
//         },
//         select: {
//           id: true,
//         },
//       });

//       if (!roleExists) {
//         throw new NotFoundException('Vai trò không tồn tại');
//       }

//       // Kiểm tra các quyền gửi lên
//       const permissions =
//         permissionCodes.length > 0
//           ? await tx.phanQuyen.findMany({
//               where: {
//                 code: {
//                   in: permissionCodes,
//                 },
//                 status: true,
//               },
//               select: {
//                 id: true,
//                 code: true,
//               },
//             })
//           : [];

//       const foundCodes = new Set<string>(
//         permissions.map((permission) =>
//           String(permission.code ?? '')
//             .trim()
//             .toUpperCase(),
//         ),
//       );

//       const invalidCodes = permissionCodes.filter(
//         (code) => !foundCodes.has(code),
//       );

//       if (invalidCodes.length > 0) {
//         throw new BadRequestException(
//           `Quyền không tồn tại hoặc đã ngừng sử dụng: ${invalidCodes.join(', ')}`,
//         );
//       }

//       // Cập nhật thông tin vai trò
//       const role = await tx.vaiTro.update({
//         where: {
//           id: vaiTroId,
//         },
//         data: {
//           name,
//           dienGiai:
//             typeof body.dienGiai === 'string'
//               ? body.dienGiai.trim()
//               : undefined,
//           modifiedDate: new Date(),
//           ...(typeof body.status === 'boolean' ? { status: body.status } : {}),
//         },
//       });

//       // Xóa toàn bộ phân quyền cũ
//       await tx.vaiTro_phanQuyen.deleteMany({
//         where: {
//           vaiTroId,
//         },
//       });

//       // Gán lại những quyền đang được chọn
//       if (permissions.length > 0) {
//         await tx.vaiTro_phanQuyen.createMany({
//           data: permissions.map((permission) => ({
//             vaiTroId,
//             phanQuyenId: permission.id,
//           })),
//           skipDuplicates: true,
//         });
//       }

//       return {
//         message: 'Cập nhật vai trò và phân quyền thành công',
//         data: {
//           ...role,
//           phanQuyen: permissionCodes,
//         },
//         date: new Date(),
//       };
//     });
//   }

//   // ----- GÁN DANH SÁCH QUYỀN CHO VAI TRÒ----- //
//   async vaiTroPhanQuyen(body: { vaiTroId: number; phanQuyen: string[] }) {
//     const vaiTroId = body.vaiTroId;
//     console.log(vaiTroId);

//     if (!vaiTroId) {
//       throw new BadRequestException('Vai trò không hợp lệ');
//     }

//     const role = await this.prisma.vaiTro.findUnique({
//       where: {
//         id: vaiTroId,
//       },
//     });

//     if (!role) {
//       throw new NotFoundException('Vai trò không tồn tại');
//     }

//     // Chuẩn hóa và loại bỏ code trùng
//     const permissionCodes = [
//       ...new Set(
//         (body.phanQuyen ?? [])
//           .map((code) => String(code).trim().toUpperCase())
//           .filter(Boolean),
//       ),
//     ];

//     const permissions =
//       permissionCodes.length > 0
//         ? await this.prisma.phanQuyen.findMany({
//             where: {
//               code: {
//                 in: permissionCodes,
//               },
//               status: true,
//             },
//             select: {
//               id: true,
//               code: true,
//             },
//           })
//         : [];

//     // Kiểm tra các code không tồn tại
//     const foundCodes = new Set(
//       permissions.map((permission) => permission.code).filter(Boolean),
//     );

//     const invalidCodes = permissionCodes.filter(
//       (code) => !foundCodes.has(code),
//     );

//     if (invalidCodes.length > 0) {
//       throw new BadRequestException(
//         `Quyền không tồn tại hoặc đã ngừng sử dụng: ${invalidCodes.join(', ')}`,
//       );
//     }

//     const data = permissions.map((permission) => ({
//       vaiTroId,
//       phanQuyenId: permission.id,
//     }));

//     // Xóa cũ và thêm mới trong cùng transaction
//     await this.prisma.$transaction(async (tx) => {
//       await tx.vaiTro_phanQuyen.deleteMany({
//         where: {
//           vaiTroId,
//         },
//       });

//       if (data.length > 0) {
//         await tx.vaiTro_phanQuyen.createMany({
//           data,
//           skipDuplicates: true,
//         });
//       }
//     });

//     return {
//       message: 'Cập nhật phân quyền thành công',
//       data: {
//         vaiTroId,
//         phanQuyen: permissionCodes,
//       },
//       date: new Date(),
//     };
//   }

//   // ----- LẤY QUYỀN CỦA MỘT VAI TRÒ ----- //
//   async getVaiTroPhanQuyen(vaiTroId: number) {
//     const role = await this.prisma.vaiTro.findUnique({
//       where: {
//         id: Number(vaiTroId),
//       },
//       select: {
//         id: true,
//         name: true,
//       },
//     });

//     if (!role) {
//       throw new NotFoundException('Vai trò không tồn tại');
//     }

//     const rolePermissions = await this.prisma.vaiTro_phanQuyen.findMany({
//       where: {
//         vaiTroId: Number(vaiTroId),
//         phanQuyen: {
//           status: true,
//         },
//       },
//       select: {
//         phanQuyen: {
//           select: {
//             id: true,
//             code: true,
//             name: true,
//             module: true,
//           },
//         },
//       },
//       orderBy: {
//         phanQuyen: {
//           module: 'asc',
//         },
//       },
//     });

//     return {
//       message: 'Thành công',
//       content: {
//         vaiTro: role,
//         phanQuyen: rolePermissions.map((item) => item.phanQuyen),
//       },
//       date: new Date(),
//     };
//   }
// }
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

import { dangXuatUsers, layMaQuyenVaiTro } from '../config/quyen';

@Injectable()
export class VaitroService {
  prisma = new PrismaClient();

  // Nếu quyền của vai trò khác so với trước khi sửa thì đăng xuất mọi người thuộc vai trò đó
  private async dangXuatNeuDoiQuyen(vaiTroId: number, truoc: string[]) {
    const sau = await layMaQuyenVaiTro(vaiTroId);

    const giong =
      truoc.length === sau.length && truoc.every((c) => sau.includes(c));
    if (giong) return 0;

    const users = await this.prisma.users.findMany({
      where: { vaiTroId },
      select: { userId: true },
    });

    return dangXuatUsers(
      users.map((u) => u.userId),
      'Quyền của vai trò đã thay đổi, vui lòng đăng nhập lại',
    );
  }

  // ----- LẤY THÔNG TIN VAI TRÒ ----- //
  async getAllRole() {
    const content = await this.prisma.vaiTro.findMany();
    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- TẠO VAI TRÒ ----- //
  async createRole(body: {
    name: string;
    dienGiai?: string;
    phanQuyen?: string[];
  }) {
    const checkRole = await this.prisma.vaiTro.findFirst({
      where: {
        name: body.name,
      },
    });

    if (checkRole) {
      throw new BadRequestException('Vai trò này đã tồn tại');
    }

    const permissionCodes = [
      ...new Set(
        (body.phanQuyen ?? [])
          .map((code) => String(code).trim().toUpperCase())
          .filter(Boolean),
      ),
    ];

    return this.prisma.$transaction(async (tx) => {
      // Kiểm tra danh sách quyền trước khi tạo vai trò
      const permissions =
        permissionCodes.length > 0
          ? await tx.phanQuyen.findMany({
              where: {
                code: {
                  in: permissionCodes,
                },
                status: true,
              },
              select: {
                id: true,
                code: true,
              },
            })
          : [];

      const foundCodes = new Set(
        permissions
          .map((permission) => permission.code?.trim().toUpperCase())
          .filter(Boolean),
      );

      const invalidCodes = permissionCodes.filter(
        (code) => !foundCodes.has(code),
      );

      if (invalidCodes.length > 0) {
        throw new BadRequestException(
          `Quyền không tồn tại hoặc đã ngừng sử dụng: ${invalidCodes.join(', ')}`,
        );
      }
      const name = typeof body.name === 'string' ? body.name.trim() : null;
      // Tạo vai trò
      const role = await tx.vaiTro.create({
        data: {
          name,
          dienGiai: String(body.dienGiai ?? '').trim(),
          status: true,
          createDate: new Date(),
        },
      });

      // Gán quyền cho vai trò vừa tạo
      if (permissions.length > 0) {
        await tx.vaiTro_phanQuyen.createMany({
          data: permissions.map((permission) => ({
            vaiTroId: role.id,
            phanQuyenId: permission.id,
          })),
          skipDuplicates: true,
        });
      }

      return {
        message: 'Tạo vai trò và phân quyền thành công',
        data: {
          ...role,
          phanQuyen: permissionCodes,
        },
        date: new Date(),
      };
    });
  }

  // ----- SỬA THÔNG TIN VAI TRÒ ----- //
  async editRole(body: any) {
    const vaiTroId = Number(body.id);
    const name = String(body.name ?? '').trim();

    if (!vaiTroId) {
      throw new BadRequestException('Vai trò không hợp lệ');
    }

    if (!name) {
      throw new BadRequestException('Vui lòng nhập tên vai trò');
    }

    // Chỉ đụng tới quyền khi client gửi kèm danh sách phanQuyen;
    // sửa tên/mô tả thôi thì giữ nguyên quyền cũ (trước đây bị xoá sạch rồi gán lại)
    const coDoiQuyen = Array.isArray(body.phanQuyen);
    const quyenTruoc = coDoiQuyen ? await layMaQuyenVaiTro(vaiTroId) : [];

    const rawPermissionCodes: string[] = Array.isArray(body.phanQuyen)
      ? body.phanQuyen.map((code) => String(code))
      : [];

    const permissionCodes: string[] = [
      ...new Set<string>(
        rawPermissionCodes
          .map((code) => code.trim().toUpperCase())
          .filter((code) => code.length > 0),
      ),
    ];

    const ketQua = await this.prisma.$transaction(async (tx) => {
      const roleExists = await tx.vaiTro.findUnique({
        where: {
          id: vaiTroId,
        },
        select: {
          id: true,
        },
      });

      if (!roleExists) {
        throw new NotFoundException('Vai trò không tồn tại');
      }

      // Kiểm tra các quyền gửi lên
      const permissions =
        permissionCodes.length > 0
          ? await tx.phanQuyen.findMany({
              where: {
                code: {
                  in: permissionCodes,
                },
                status: true,
              },
              select: {
                id: true,
                code: true,
              },
            })
          : [];

      const foundCodes = new Set<string>(
        permissions.map((permission) =>
          String(permission.code ?? '')
            .trim()
            .toUpperCase(),
        ),
      );

      const invalidCodes = permissionCodes.filter(
        (code) => !foundCodes.has(code),
      );

      if (invalidCodes.length > 0) {
        throw new BadRequestException(
          `Quyền không tồn tại hoặc đã ngừng sử dụng: ${invalidCodes.join(', ')}`,
        );
      }

      // Cập nhật thông tin vai trò
      const role = await tx.vaiTro.update({
        where: {
          id: vaiTroId,
        },
        data: {
          name,
          dienGiai:
            typeof body.dienGiai === 'string'
              ? body.dienGiai.trim()
              : undefined,
          modifiedDate: new Date(),
          ...(typeof body.status === 'boolean' ? { status: body.status } : {}),
        },
      });

      if (coDoiQuyen) {
        // Xóa toàn bộ phân quyền cũ
        await tx.vaiTro_phanQuyen.deleteMany({
          where: {
            vaiTroId,
          },
        });

        // Gán lại những quyền đang được chọn
        if (permissions.length > 0) {
          await tx.vaiTro_phanQuyen.createMany({
            data: permissions.map((permission) => ({
              vaiTroId,
              phanQuyenId: permission.id,
            })),
            skipDuplicates: true,
          });
        }
      }

      return {
        message: 'Cập nhật vai trò và phân quyền thành công',
        data: {
          ...role,
          phanQuyen: permissionCodes,
        },
        date: new Date(),
      };
    });

    if (coDoiQuyen) {
      await this.dangXuatNeuDoiQuyen(vaiTroId, quyenTruoc);
    }

    return ketQua;
  }

  // ----- GÁN DANH SÁCH QUYỀN CHO VAI TRÒ----- //
  async vaiTroPhanQuyen(body: { vaiTroId: number; phanQuyen: string[] }) {
    const vaiTroId = body.vaiTroId;

    if (!vaiTroId) {
      throw new BadRequestException('Vai trò không hợp lệ');
    }

    const role = await this.prisma.vaiTro.findUnique({
      where: {
        id: vaiTroId,
      },
    });

    if (!role) {
      throw new NotFoundException('Vai trò không tồn tại');
    }

    // Chuẩn hóa và loại bỏ code trùng
    const permissionCodes = [
      ...new Set(
        (body.phanQuyen ?? [])
          .map((code) => String(code).trim().toUpperCase())
          .filter(Boolean),
      ),
    ];

    const permissions =
      permissionCodes.length > 0
        ? await this.prisma.phanQuyen.findMany({
            where: {
              code: {
                in: permissionCodes,
              },
              status: true,
            },
            select: {
              id: true,
              code: true,
            },
          })
        : [];

    // Kiểm tra các code không tồn tại
    const foundCodes = new Set(
      permissions.map((permission) => permission.code).filter(Boolean),
    );

    const invalidCodes = permissionCodes.filter(
      (code) => !foundCodes.has(code),
    );

    if (invalidCodes.length > 0) {
      throw new BadRequestException(
        `Quyền không tồn tại hoặc đã ngừng sử dụng: ${invalidCodes.join(', ')}`,
      );
    }

    const data = permissions.map((permission) => ({
      vaiTroId,
      phanQuyenId: permission.id,
    }));

    const quyenTruoc = await layMaQuyenVaiTro(vaiTroId);

    // Xóa cũ và thêm mới trong cùng transaction
    await this.prisma.$transaction(async (tx) => {
      await tx.vaiTro_phanQuyen.deleteMany({
        where: {
          vaiTroId,
        },
      });

      if (data.length > 0) {
        await tx.vaiTro_phanQuyen.createMany({
          data,
          skipDuplicates: true,
        });
      }
    });

    // Quyền đổi thật thì đăng xuất những người thuộc vai trò này
    const dangXuat = await this.dangXuatNeuDoiQuyen(vaiTroId, quyenTruoc);

    return {
      message: 'Cập nhật phân quyền thành công',
      dangXuat,
      data: {
        vaiTroId,
        phanQuyen: permissionCodes,
      },
      date: new Date(),
    };
  }

  // ----- LẤY QUYỀN CỦA MỘT VAI TRÒ ----- //
  async getVaiTroPhanQuyen(vaiTroId: number) {
    const role = await this.prisma.vaiTro.findUnique({
      where: {
        id: Number(vaiTroId),
      },
      select: {
        id: true,
        name: true,
      },
    });

    if (!role) {
      throw new NotFoundException('Vai trò không tồn tại');
    }

    const rolePermissions = await this.prisma.vaiTro_phanQuyen.findMany({
      where: {
        vaiTroId: Number(vaiTroId),
        phanQuyen: {
          status: true,
        },
      },
      select: {
        phanQuyen: {
          select: {
            id: true,
            code: true,
            name: true,
            module: true,
          },
        },
      },
      orderBy: {
        phanQuyen: {
          module: 'asc',
        },
      },
    });

    return {
      message: 'Thành công',
      content: {
        vaiTro: role,
        phanQuyen: rolePermissions.map((item) => item.phanQuyen),
      },
      date: new Date(),
    };
  }
}
