import { tinhQuyenUser } from '../config/quyen';
import { layPhamViBoPhan } from '../phanquyen/quyen-bo-phan';
import { PDFDocument } from 'pdf-lib';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  StreamableFile,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { posix } from 'path';
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;
import type { Response as ExpressResponse } from 'express';
// Chỉnh đường dẫn import cho đúng vị trí thư mục sync-nas trong dự án
import { SyncNasService } from '../sync-nas/sync-nas.service';

// Số file tối đa trong một dòng hồ sơ đính kèm
const MAX_FILE_MOT_HO_SO = 20;

@Injectable()
export class SoHoaService {
  prisma = new PrismaClient();

  constructor(private readonly syncNas: SyncNasService) {}

  // Hồ sơ gửi lên phải thuộc loại văn bản này hoặc là hồ sơ dùng chung (FE gửi lên nên không được tin)
  private async kiemTraDinhKemTheoLoai(ids: number[], loaiVbId: number) {
    if (ids.length === 0) return;

    const hopLe = await this.prisma.dmHoSoDinhKem.count({
      where: {
        id: { in: ids },
        status: true,
        OR: [{ dmLoaiVbId: loaiVbId }, { dmLoaiVbId: null }],
      },
    });

    if (hopLe !== ids.length) {
      throw new BadRequestException(
        'Có hồ sơ đính kèm không tồn tại hoặc không thuộc loại văn bản này',
      );
    }
  }

  // =========================
  // Phân quyền dùng chung
  // =========================

  // Người dùng phải thuộc bộ phận (bảng khoiBpUser), giống getAllSoHoa
  private async assertBoPhan(
    userId: number,
    boPhanId?: number | null,
    canViewAll = false,
  ) {
    if (canViewAll) return;
    // Có quyền quản lý tất cả bộ phận thì không cần thuộc bộ phận
    if ((await layPhamViBoPhan(userId)).quanLyTatCa) return;

    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new UnauthorizedException('Không xác định được người dùng');
    }

    const ok = boPhanId
      ? await this.prisma.khoiBpUser.count({
          where: { userId: uid, boPhanId },
        })
      : 0;

    if (!ok) throw new ForbiddenException('Bạn không có quyền với bộ phận này');
  }

  // Lấy thông tin người dùng từ DB (không tin dữ liệu FE gửi)
  private async layNguoiDung(userId: number) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new UnauthorizedException('Không xác định được người dùng');
    }

    // Tên model Prisma của bảng user là `users` hoặc `user` tuỳ schema của bạn
    const model = (this.prisma as any).users ?? (this.prisma as any).user;
    const u = await model.findUnique({
      where: { userId: uid },
      select: { userName: true, fullName: true, authType: true },
    });
    if (!u) throw new UnauthorizedException('Không tìm thấy người dùng');

    return {
      userName: String(u.userName ?? '').trim(),
      fullName: String(u.fullName ?? '').trim(),
      authType: String(u.authType ?? '').toLowerCase(),
    };
  }

  // Quyền thư mục lấy từ NAS theo tên domain (cuong.ha...), nên chỉ tài khoản domain mới dùng được.
  // Tài khoản local (vd admin) trùng tên với tài khoản NAS nhưng không phải cùng một người => từ chối.
  private async layNguoiDungNas(userId: number) {
    const u = await this.layNguoiDung(userId);
    if (u.authType !== 'domain' || !u.userName) {
      throw new ForbiddenException(
        'Chỉ tài khoản domain mới dùng được thư mục trên NAS',
      );
    }
    return u;
  }

  // Thấy được thư mục theo quyền NAS của người dùng (RW hoặc RO). Dùng cho tạo thư mục và upload:
  // thao tác ghi lên NAS do tài khoản admin dịch vụ (NAS_USER) thực hiện, nên người dùng chỉ cần
  // THẤY thư mục đó, không cần quyền ghi của riêng họ.
  private async kiemTraThayThuMuc(userName: string, path: string) {
    const r = await this.syncNas.quyenDuongDan(userName, path);
    if (!r.quyen) {
      throw new ForbiddenException('Bạn không có quyền với thư mục này');
    }
  }

  // NAS_ROOT (vd /BenThanhTSC/27_SERVICES): thư mục gốc chứa các thư mục bộ phận trên NAS
  private nasRoot() {
    const raw = (process.env.NAS_ROOT ?? '').trim().replace(/\\/g, '/');
    if (!raw) {
      throw new InternalServerErrorException('Thiếu biến môi trường NAS_ROOT');
    }
    return '/' + raw.replace(/^\/+|\/+$/g, '');
  }

  // =========================
  // Mã bảo mật của file (tuỳ chọn): chỉ lưu bản băm (scrypt + salt), không lưu mã gốc
  // =========================
  private chuanHoaMa(ma?: string | null): string | null {
    const v = String(ma ?? '').trim();
    if (!v) return null; // không đặt mã
    if (v.length < 4 || v.length > 32) {
      throw new BadRequestException('Mã bảo mật phải từ 4 đến 32 ký tự');
    }
    return v;
  }

  private async bamMa(ma: string): Promise<string> {
    const salt = randomBytes(16);
    const hash = await scrypt(ma, salt, 32);
    return `${salt.toString('hex')}:${hash.toString('hex')}`;
  }

  private async dungMa(ma: string, daLuu: string): Promise<boolean> {
    const [saltHex, hashHex] = String(daLuu).split(':');
    if (!saltHex || !hashHex) return false;
    const expected = Buffer.from(hashHex, 'hex');
    const got = await scrypt(ma, Buffer.from(saltHex, 'hex'), expected.length);
    return got.length === expected.length && timingSafeEqual(got, expected);
  }

  // Chống dò mã: sai 5 lần thì khoá 15 phút (theo người dùng + file)
  private readonly maSai = new Map<string, { lan: number; khoaDen: number }>();

  private async kiemTraMaBaoMat(
    userId: number,
    target: string,
    id: number,
    daLuu: string,
    ma?: string,
  ) {
    const key = `${userId}:${target}:${id}`;
    const now = Date.now();
    const st = this.maSai.get(key);

    if (st?.khoaDen && st.khoaDen > now) {
      throw new HttpException(
        'Nhập sai mã quá nhiều lần, vui lòng thử lại sau 15 phút',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const maNhap = String(ma ?? '').trim();
    if (!maNhap) {
      throw new ForbiddenException({
        statusCode: 403,
        message: 'File có mã bảo mật, vui lòng nhập mã',
        code: 'FILE_CO_MA_BAO_MAT', // FE dựa vào code này để hiện ô nhập mã
      });
    }

    if (!(await this.dungMa(maNhap, daLuu))) {
      const cur = st && !st.khoaDen ? st : { lan: 0, khoaDen: 0 };
      cur.lan += 1;
      if (cur.lan >= 5) {
        cur.lan = 0;
        cur.khoaDen = now + 15 * 60 * 1000;
      }
      this.maSai.set(key, cur);
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Mã bảo mật không đúng',
        code: 'MA_BAO_MAT_SAI',
      });
    }

    this.maSai.delete(key);
  }

  // ----- LẤY DANH SÁCH SÔ HOÁ ----- //
  async getAllSoHoa(
    userId: number,
    canViewAll = false,
    page = 1,
    limit = 100,
    search = '',
    filter?: {
      boPhan?: number[];
      loaiVb?: number[];
      file?: string; // 'Đã có file' | 'Chưa có file'
      fromDate?: string;
      toDate?: string;
      month?: string;
      year?: string;
    },
  ) {
    const safePage = Math.max(Number(page) || 1, 1);
    const safeLimit = Math.max(Number(limit) || 100, 1);
    const skip = (safePage - 1) * safeLimit;

    const searchValue = String(search ?? '').trim();

    // =========================
    // Phân quyền dữ liệu theo bộ phận
    // =========================
    let allowedBpIds: number[] | null = null; // null = được xem tất cả

    // Có quyền xem / quản lý tất cả bộ phận thì không giới hạn theo khoiBpUser
    const phamVi = await layPhamViBoPhan(userId);
    if (!canViewAll && !phamVi.xemTatCa) {
      const uid = Number(userId);
      if (!Number.isInteger(uid) || uid <= 0) {
        throw new UnauthorizedException('Không xác định được người dùng');
      }

      const grants = await this.prisma.khoiBpUser.findMany({
        where: { userId: uid },
        select: { boPhanId: true },
      });

      allowedBpIds = [
        ...new Set<number>(
          grants
            .map((g) => Number(g.boPhanId))
            .filter((id) => Number.isInteger(id) && id > 0),
        ),
      ];

      // Cộng thêm phạm vi chỉ xem (gán theo khối / bộ phận, hoặc theo sếp nếu là thư ký)
      allowedBpIds = [
        ...new Set<number>([...allowedBpIds, ...phamVi.boPhanXem]),
      ];

      // Chưa được gán bộ phận nào thì không thấy gì
      if (allowedBpIds.length === 0) {
        return {
          message: 'Thành công',
          content: [],
          total: 0,
          thongKe: { tong: 0, daUp: 0, chuaUp: 0 },
          page: safePage,
          limit: safeLimit,
          date: new Date(),
        };
      }
    }

    // boPhan là quan hệ nên lọc theo id (số)
    const requestedBp = Array.isArray(filter?.boPhan)
      ? filter.boPhan
          .map((item) => Number(item))
          .filter((id) => Number.isInteger(id) && id > 0)
      : [];

    // Bộ phận cuối cùng dùng để lọc
    let bpList: number[] = requestedBp;

    if (allowedBpIds) {
      bpList =
        requestedBp.length > 0
          ? requestedBp.filter((id) => allowedBpIds!.includes(id))
          : allowedBpIds;

      // FE chọn bộ phận ngoài phạm vi được phép -> không có dữ liệu
      if (bpList.length === 0) {
        return {
          message: 'Thành công',
          content: [],
          total: 0,
          thongKe: { tong: 0, daUp: 0, chuaUp: 0 },
          page: safePage,
          limit: safeLimit,
          date: new Date(),
        };
      }
    }

    const selectedYear = Number(filter?.year);
    const selectedMonth = Number(filter?.month);

    if (
      filter?.month &&
      (!selectedMonth || selectedMonth < 1 || selectedMonth > 12)
    ) {
      throw new BadRequestException('Tháng không hợp lệ');
    }

    if (filter?.month && !selectedYear) {
      throw new BadRequestException('Vui lòng chọn năm khi lọc theo tháng');
    }

    // =========================
    // Bộ lọc ngày (theo ngày văn bản - ngayVb)
    // =========================
    let dateFilter: { gte?: Date; lte?: Date; lt?: Date } | undefined;

    if (filter?.fromDate || filter?.toDate) {
      const fromDate = filter.fromDate
        ? new Date(`${filter.fromDate}T00:00:00.000+07:00`)
        : undefined;

      const toDate = filter.toDate
        ? new Date(`${filter.toDate}T23:59:59.999+07:00`)
        : undefined;

      if (fromDate && Number.isNaN(fromDate.getTime())) {
        throw new BadRequestException('Từ ngày không hợp lệ');
      }

      if (toDate && Number.isNaN(toDate.getTime())) {
        throw new BadRequestException('Đến ngày không hợp lệ');
      }

      if (fromDate && toDate && fromDate > toDate) {
        throw new BadRequestException('Từ ngày không được lớn hơn đến ngày');
      }

      dateFilter = {
        ...(fromDate ? { gte: fromDate } : {}),
        ...(toDate ? { lte: toDate } : {}),
      };
    } else if (selectedYear > 0 && selectedMonth >= 1 && selectedMonth <= 12) {
      const nextMonth = selectedMonth === 12 ? 1 : selectedMonth + 1;
      const nextYear = selectedMonth === 12 ? selectedYear + 1 : selectedYear;

      const monthText = String(selectedMonth).padStart(2, '0');
      const nextMonthText = String(nextMonth).padStart(2, '0');

      dateFilter = {
        gte: new Date(`${selectedYear}-${monthText}-01T00:00:00.000+07:00`),
        lt: new Date(`${nextYear}-${nextMonthText}-01T00:00:00.000+07:00`),
      };
    } else if (selectedYear > 0) {
      dateFilter = {
        gte: new Date(`${selectedYear}-01-01T00:00:00.000+07:00`),
        lt: new Date(`${selectedYear + 1}-01-01T00:00:00.000+07:00`),
      };
    }

    // =========================
    // Điều kiện where
    // =========================
    const andConditions: any[] = [];

    if (searchValue) {
      const textMatch = [
        { soVb: { contains: searchValue } },
        { noiDung: { contains: searchValue } },
      ];

      // Tìm ra văn bản nào thì lấy luôn các văn bản con của nó
      // (con có thể không có số VB hoặc nội dung khác nên không tự khớp)
      const matched = await this.prisma.dataSoHoa.findMany({
        where: { OR: textMatch },
        select: { id: true },
      });
      const matchedIds = matched.map((item) => item.id);

      andConditions.push({
        OR: [
          ...textMatch,
          ...(matchedIds.length > 0 ? [{ parentId: { in: matchedIds } }] : []),
        ],
      });
    }

    // Có bộ phận giới hạn (do phân quyền hoặc do FE chọn)
    if (bpList.length > 0) {
      andConditions.push({ boPhan: { id: { in: bpList } } });
    }

    // Lọc theo loại văn bản
    if (filter?.loaiVb?.length) {
      andConditions.push({ dmLoaiVbId: { in: filter.loaiVb } });
    }

    if (dateFilter) {
      andConditions.push({ ngayVb: dateFilter });
    }

    // Thống kê đã / chưa up file: theo mọi bộ lọc, trừ chính bộ lọc File
    // "Chưa có file" = thiếu file chính HOẶC còn hồ sơ đính kèm chưa có file.
    // "Đã có file" = có file chính và mọi hồ sơ đính kèm đều đã có file.
    const thieuFile = [{ file: null }, { file: '' }];
    const daCoFile = [
      { file: { not: null } },
      { file: { not: '' } },
      {
        soHoaDinhKem_soHoaDinhKem_dataSoHoaIdTodataSoHoa: {
          none: { OR: thieuFile },
        },
      },
    ];
    const whereTong: any = { AND: [...andConditions] };
    const whereDaUp: any = { AND: [...andConditions, ...daCoFile] };

    if (filter?.file === 'Đã có file') {
      andConditions.push(...daCoFile);
    }

    if (filter?.file === 'Chưa có file') {
      andConditions.push({
        OR: [
          ...thieuFile,
          {
            soHoaDinhKem_soHoaDinhKem_dataSoHoaIdTodataSoHoa: {
              some: { OR: thieuFile },
            },
          },
        ],
      });
    }

    const where: any = andConditions.length > 0 ? { AND: andConditions } : {};

    // Hồ sơ đính kèm lấy riêng theo dataSoHoaId (bên dưới), không phụ thuộc quan hệ trong schema
    const include = {
      boPhan: true,
      dmLoaiVb: true,
      dmMaPhi: true,
      // Người tạo (in phiếu đề xuất); chỉ lấy tên, không lấy cả bản ghi user
      users: {
        select: { userId: true, userName: true, fullName: true, chucVu: true },
      },
    };

    // Danh sách PHẲNG: mỗi văn bản (gốc hoặc con) là một dòng riêng,
    // sắp theo ngày tạo mới trước, phân trang và lọc ngay trong DB.
    const [total, rows, tong, daUp] = await this.prisma.$transaction([
      this.prisma.dataSoHoa.count({ where }),
      this.prisma.dataSoHoa.findMany({
        where,
        include,
        // Mới tạo nằm trên; cùng thời điểm thì id lớn hơn nằm trên
        orderBy: [{ createDate: 'desc' }, { id: 'desc' }],
        skip,
        take: safeLimit,
      }),
      this.prisma.dataSoHoa.count({ where: whereTong }),
      this.prisma.dataSoHoa.count({ where: whereDaUp }),
    ]);

    // Lấy thông tin văn bản cha để FE hiện số VB cha ở dòng con
    const parentIds = [
      ...new Set(
        rows
          .map((item) => item.parentId)
          .filter((id): id is number => id != null),
      ),
    ];

    const parents = parentIds.length
      ? await this.prisma.dataSoHoa.findMany({
          where: { id: { in: parentIds } },
          select: {
            id: true,
            soVb: true,
            ngayVb: true,
            dmLoaiVb: { select: { id: true, name: true } },
          },
        })
      : [];

    const parentMap = new Map(parents.map((p) => [p.id, p]));

    // Không trả mã bảo mật (dù đã băm) cho FE, chỉ cho biết có đặt mã hay không
    const an = (r: any) => {
      const { maBaoMat, ...rest } = r;
      return { ...rest, coMaBaoMat: !!maBaoMat };
    };

    // ----- Hồ sơ đính kèm của các văn bản trong trang này -----
    const rowIds = rows.map((r) => r.id);

    const dinhKemRows = rowIds.length
      ? await this.prisma.soHoaDinhKem.findMany({
          where: { dataSoHoaId: { in: rowIds } },
          orderBy: { id: 'asc' },
        })
      : [];

    const dmIds = [
      ...new Set(
        dinhKemRows
          .map((d) => Number(d.dinhKemId))
          .filter((id) => Number.isInteger(id) && id > 0),
      ),
    ];
    const dmList = dmIds.length
      ? await this.prisma.dmHoSoDinhKem.findMany({
          where: { id: { in: dmIds } },
        })
      : [];
    const dmMap = new Map(dmList.map((d) => [d.id, d]));

    // Số file thêm vào mỗi dòng hồ sơ đính kèm (ngoài file đầu tiên)
    const dkIds = dinhKemRows.map((d) => d.id);
    const extraCount = dkIds.length
      ? await this.prisma.soHoaDinhKemFile.groupBy({
          by: ['dinhKemId'],
          where: { dinhKemId: { in: dkIds } },
          _count: { _all: true },
        })
      : [];
    const extraMap = new Map<number, number>(
      extraCount.map(
        (r: any) =>
          [Number(r.dinhKemId), Number(r._count._all)] as [number, number],
      ),
    );

    const dinhKemByDoc = new Map<number, any[]>();
    for (const d of dinhKemRows) {
      const key = Number(d.dataSoHoaId);
      const list = dinhKemByDoc.get(key) ?? [];
      list.push({
        ...d,
        soLuongFile: (d.file ? 1 : 0) + (extraMap.get(d.id) ?? 0),
        dmHoSoDinhKem: dmMap.get(Number(d.dinhKemId)) ?? null,
      });
      dinhKemByDoc.set(key, list);
    }

    // Số file thêm vào file chính của từng văn bản
    const extraDoc = rowIds.length
      ? await this.prisma.soHoaFile.groupBy({
          by: ['dataSoHoaId'],
          where: { dataSoHoaId: { in: rowIds } },
          _count: { _all: true },
        })
      : [];
    const extraDocMap = new Map<number, number>(
      extraDoc.map(
        (r: any) =>
          [Number(r.dataSoHoaId), Number(r._count._all)] as [number, number],
      ),
    );

    const content = rows.map((item) => ({
      ...an(item),
      soLuongFile: (item.file ? 1 : 0) + (extraDocMap.get(item.id) ?? 0),
      soHoaDinhKem: (dinhKemByDoc.get(item.id) ?? []).map(an),
      parent: item.parentId ? parentMap.get(item.parentId) ?? null : null,
    }));

    return {
      message: 'Thành công',
      content,
      total,
      thongKe: { tong, daUp, chuaUp: tong - daUp },
      page: safePage,
      limit: safeLimit,
      date: new Date(),
    };
  }

  // ----- TẠO TÀI LIỆU SỐ HOÁ ----- //
  async createSoHoa(body: any, currentUser: string) {
    const loaiVbId = Number(body.loaiVb);
    let boPhanId = Number(body.boPhan);
    const parentId = Number(body.parentId) || null;

    // Để trống thì lưu NULL, không lưu chuỗi rỗng
    const soVb: string | null = String(body.soVb ?? '').trim() || null;

    // =================================================
    // Hồ sơ đính kèm: FE gửi hoSoDinhKem: ['11', '9'] (id trong bảng dmHoSoDinhKem)
    // =================================================
    const attachIds: number[] = [
      ...new Set<number>(
        (Array.isArray(body.hoSoDinhKem) ? body.hoSoDinhKem : [])
          .map((item: any) => Number(item))
          .filter((id: number) => Number.isInteger(id) && id > 0),
      ),
    ];

    // =================================================
    // Có văn bản cha: bộ phận lấy từ cha
    // =================================================
    if (parentId) {
      const checkParent = await this.prisma.dataSoHoa.findUnique({
        where: { id: parentId },
        select: {
          dmLoaiVbId: true,
          boPhan: { select: { id: true } },
        },
      });

      if (!checkParent) {
        throw new BadRequestException('Văn bản cha không tồn tại');
      }

      if (Number(checkParent.dmLoaiVbId) === 3) {
        throw new BadRequestException('Đề xuất đã được tạo');
      }

      if (!checkParent.boPhan) {
        throw new BadRequestException('Văn bản cha chưa có bộ phận');
      }

      boPhanId = checkParent.boPhan.id;
    }

    if (!Number.isInteger(boPhanId) || boPhanId <= 0) {
      throw new BadRequestException('Vui lòng chọn bộ phận');
    }

    // Người tạo phải thuộc bộ phận này (FE gửi lên nên không được tin)
    await this.assertBoPhan(Number(currentUser), boPhanId);

    // =================================================
    // Loại 3: không kiểm tra số văn bản
    // Loại khác: số văn bản bắt buộc và không được trùng
    // =================================================
    if (loaiVbId !== 3) {
      if (!soVb) {
        throw new BadRequestException('Vui lòng nhập số văn bản');
      }

      const check = await this.prisma.dataSoHoa.findFirst({
        where: { soVb },
      });

      if (check) {
        throw new BadRequestException('Số văn bản này đã tồn tại');
      }
    }

    // =================================================
    // Loại 3: bắt buộc có mã phí, kiểm tra tồn tại trước khi tạo
    // =================================================
    let maPhi: number | null = null;

    if (loaiVbId === 3) {
      const maPhiInput = Number(body.maPhi);

      if (!Number.isInteger(maPhiInput) || maPhiInput <= 0) {
        throw new BadRequestException('Vui lòng chọn mã phí');
      }

      // FE gửi id của dòng dmMaPhi -> tra theo id, rồi lấy maPhi thật để connect.
      // Nếu FE gửi giá trị cột maPhi thì đổi thành: where: { maPhi: maPhiInput }
      // Tìm theo cột maPhi trước, không thấy thì tìm theo id
      const dm = await this.prisma.dmMaPhi.findFirst({
        where: { OR: [{ maPhi: maPhiInput }, { id: maPhiInput }] },
        select: { id: true, maPhi: true },
        orderBy: { id: 'asc' },
      });

      if (!dm) {
        // Log để biết backend đang đọc dữ liệu gì (kiểm tra đúng DB chưa)
        const all = await this.prisma.dmMaPhi.findMany({
          select: { id: true, maPhi: true },
          take: 50,
        });
        console.log(
          '[createSoHoa] body.maPhi =',
          body.maPhi,
          '| dmMaPhi =',
          all,
        );
        throw new BadRequestException(`Mã phí ${maPhiInput} không tồn tại`);
      }

      if (dm.maPhi === null) {
        throw new BadRequestException(
          `Mã phí ${maPhiInput} chưa có giá trị maPhi trong danh mục`,
        );
      }

      maPhi = dm.maPhi;
    }

    // =================================================
    // Kiểm tra hồ sơ đính kèm
    // =================================================
    if (attachIds.length > 0) {
      const dmCount = await this.prisma.dmHoSoDinhKem.count({
        where: { id: { in: attachIds } },
      });

      if (dmCount !== attachIds.length) {
        throw new BadRequestException('Có loại hồ sơ đính kèm không tồn tại');
      }
    }

    // =================================================
    // Tạo + đính kèm + lịch sử trong 1 transaction
    // =================================================
    const data = await this.prisma.$transaction(async (tx) => {
      const created = await tx.dataSoHoa.create({
        data: {
          soVb,
          noiDung: body.noiDung,
          ngayVb: body.ngayVb ? new Date(body.ngayVb) : null,
          ngayKy: body.ngayKy ? new Date(body.ngayKy) : null,
          status: true,
          createDate: new Date(),

          dataSoHoa: parentId ? { connect: { id: parentId } } : undefined,

          users: { connect: { userId: Number(currentUser) } },

          boPhan: { connect: { id: boPhanId } },

          dmLoaiVb: { connect: { id: loaiVbId } },

          // Loại 3 mới có mã phí; connect theo maPhi (trường unique của dmMaPhi)
          ...(maPhi !== null ? { dmMaPhi: { connect: { maPhi } } } : {}),
        },
        include: {
          users: true,
          boPhan: true,
          dmLoaiVb: true,
          dmMaPhi: true,
          dataSoHoa: true,
        },
      });

      // Mỗi loại hồ sơ đính kèm được chọn là một dòng soHoaDinhKem
      // (file để trống, sẽ cập nhật khi người dùng tải file lên)
      // Nối theo dataSoHoaId (id văn bản) nên loại 3 không có soVb vẫn đính kèm được
      if (attachIds.length > 0) {
        await tx.soHoaDinhKem.createMany({
          data: attachIds.map((dinhKemId) => ({
            dataSoHoaId: created.id,
            dinhKemId,
          })),
        });
      }

      await tx.history.create({
        data: {
          userEdit: created.users?.fullName ?? String(currentUser),
          module: 'SỐ HOÁ',
          action: 'TẠO',
          recordId: String(created.id),
          description: `Tạo tài liệu số hoá ${created.soVb}, nội dung ${created.noiDung}`,
          newData: {
            userName: created.users?.fullName,
            soVb: created.soVb,
            ngayKy: created.ngayKy,
            noiDung: created.noiDung,
            ngayVb: created.ngayVb,
            boPhanId: created.boPhanId,
            boPhan: created.boPhan?.name,
            parentId: created.parentId,
            hoSoDinhKem: attachIds,
          },
        },
      });

      return created;
    });

    // Không trả cả bản ghi user (có mật khẩu băm và refreshToken) về FE
    const { users, ...rest } = data;
    return {
      message: 'Thành công',
      data: {
        ...rest,
        users: users
          ? { userId: users.userId, fullName: users.fullName }
          : null,
      },
      date: new Date(),
    };
  }

  // ----- CẬP NHẬT SỐ HOÁ ----- //
  // Sửa như form tạo: số văn bản, ngày, nội dung, hồ sơ đính kèm, mã phí (loại 3), bộ phận (văn bản gốc).
  // Không cho đổi loại văn bản và văn bản cha (ảnh hưởng quy tắc và quyền xem).
  async editSoHoa(body: any, currentUser: string | number) {
    const id = Number(body?.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new BadRequestException('Văn bản không hợp lệ');
    }

    const cu = await this.prisma.dataSoHoa.findUnique({
      where: { id },
      select: {
        soVb: true,
        noiDung: true,
        ngayVb: true,
        ngayKy: true,
        dmLoaiVbId: true,
        boPhanId: true,
        parentId: true,
      },
    });
    if (!cu) throw new NotFoundException('Không tìm thấy văn bản');

    // Phải thuộc bộ phận của văn bản (không tin id do FE gửi)
    await this.assertBoPhan(Number(currentUser), cu.boPhanId);

    const laLoai3 = Number(cu.dmLoaiVbId) === 3;

    // ---- Nội dung, ngày ----
    const noiDung = String(body.noiDung ?? '').trim();
    if (!noiDung) throw new BadRequestException('Vui lòng nhập nội dung');

    const ngay = (v: any, ten: string) => {
      if (!v) return null;
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) {
        throw new BadRequestException(`${ten} không hợp lệ`);
      }
      return d;
    };
    const ngayVb = ngay(body.ngayVb, 'Ngày văn bản');
    const ngayKy = ngay(body.ngayKy, 'Ngày ký');

    // ---- Số văn bản: loại 3 không bắt buộc; loại khác bắt buộc và không trùng văn bản khác ----
    const soVb: string | null = String(body.soVb ?? '').trim() || null;
    if (!laLoai3) {
      if (!soVb) throw new BadRequestException('Vui lòng nhập số văn bản');

      const trung = await this.prisma.dataSoHoa.findFirst({
        where: { soVb, NOT: { id } },
        select: { id: true },
      });
      if (trung) throw new BadRequestException('Số văn bản này đã tồn tại');
    }

    // ---- Mã phí (chỉ loại 3, gửi lên mới đổi; cách tra giống lúc tạo) ----
    let maPhiMoi: number | null = null;
    if (laLoai3 && body.maPhi !== undefined && body.maPhi !== '') {
      const maPhiInput = Number(body.maPhi);
      if (!Number.isInteger(maPhiInput) || maPhiInput <= 0) {
        throw new BadRequestException('Vui lòng chọn mã phí');
      }
      const dm = await this.prisma.dmMaPhi.findFirst({
        where: { OR: [{ maPhi: maPhiInput }, { id: maPhiInput }] },
        select: { id: true, maPhi: true },
        orderBy: { id: 'asc' },
      });
      if (!dm)
        throw new BadRequestException(`Mã phí ${maPhiInput} không tồn tại`);
      if (dm.maPhi === null) {
        throw new BadRequestException(
          `Mã phí ${maPhiInput} chưa có giá trị maPhi trong danh mục`,
        );
      }
      maPhiMoi = dm.maPhi;
    }

    // ---- Bộ phận: chỉ đổi ở văn bản gốc; văn bản con luôn theo cha ----
    let boPhanMoi = cu.boPhanId;
    const boPhanGui = Number(body.boPhan);
    if (
      !cu.parentId &&
      Number.isInteger(boPhanGui) &&
      boPhanGui > 0 &&
      boPhanGui !== cu.boPhanId
    ) {
      const bp = await this.prisma.boPhan.findUnique({
        where: { id: boPhanGui },
        select: { id: true },
      });
      if (!bp) throw new BadRequestException('Bộ phận không tồn tại');

      // Người sửa cũng phải thuộc bộ phận mới
      await this.assertBoPhan(Number(currentUser), boPhanGui);
      boPhanMoi = boPhanGui;
    }
    const doiBoPhan = boPhanMoi !== cu.boPhanId;

    // ---- Hồ sơ đính kèm: chỉ xử lý khi FE gửi mảng hoSoDinhKem ----
    const coGuiDinhKem = Array.isArray(body.hoSoDinhKem);
    const dinhKemMoi: number[] = coGuiDinhKem
      ? [
          ...new Set<number>(
            body.hoSoDinhKem
              .map((x: any) => Number(x))
              .filter((n: number) => Number.isInteger(n) && n > 0),
          ),
        ]
      : [];

    let themDinhKem: number[] = [];
    let boDinhKemIds: number[] = []; // id dòng soHoaDinhKem sẽ xoá

    if (coGuiDinhKem) {
      const hienCo = await this.prisma.soHoaDinhKem.findMany({
        where: { dataSoHoaId: id },
        select: { id: true, dinhKemId: true, file: true },
      });
      const hienCoLoai = new Set(hienCo.map((r) => Number(r.dinhKemId)));

      themDinhKem = dinhKemMoi.filter((x) => !hienCoLoai.has(x));
      const dongBo = hienCo.filter(
        (r) => !dinhKemMoi.includes(Number(r.dinhKemId)),
      );

      // Hồ sơ đã có file thì không được bỏ (tránh mất liên kết tới file trên NAS)
      const coFile = dongBo.filter((r) => !!r.file);
      if (coFile.length > 0) {
        const dm = await this.prisma.dmHoSoDinhKem.findMany({
          where: { id: { in: coFile.map((r) => Number(r.dinhKemId)) } },
          select: { name: true },
        });
        throw new BadRequestException(
          `Hồ sơ đính kèm đã có file, không thể bỏ: ${dm.map((d) => d.name).join(', ')}`,
        );
      }
      boDinhKemIds = dongBo.map((r) => r.id);

      // Hồ sơ mới thêm phải thuộc loại văn bản này hoặc là hồ sơ dùng chung
      // (hồ sơ đã gắn từ trước thì giữ nguyên, không kiểm tra lại)
      await this.kiemTraDinhKemTheoLoai(themDinhKem, Number(cu.dmLoaiVbId));
    }

    const nguoi = await this.layNguoiDung(Number(currentUser));

    await this.prisma.$transaction(async (tx) => {
      await tx.dataSoHoa.update({
        where: { id },
        data: {
          soVb,
          noiDung,
          ngayVb,
          ngayKy,
          modifiedDate: new Date(),
          ...(doiBoPhan ? { boPhan: { connect: { id: boPhanMoi } } } : {}),
          ...(maPhiMoi !== null
            ? { dmMaPhi: { connect: { maPhi: maPhiMoi } } }
            : {}),
        },
      });

      // Phiếu đề xuất: hình thức thanh toán lưu ở các hoá đơn XML của phiếu
      if (laLoai3 && ['tm', 'ck'].includes(String(body.hinhThucThanhToan))) {
        await tx.soHoaHoaDon.updateMany({
          where: { dataSoHoaId: id },
          data: { ptThanhToan: String(body.hinhThucThanhToan) },
        });
      }

      // Đổi bộ phận của văn bản gốc thì mọi văn bản con, cháu đi theo
      if (doiBoPhan) {
        let tang = [id];
        while (tang.length > 0) {
          const con = await tx.dataSoHoa.findMany({
            where: { parentId: { in: tang } },
            select: { id: true },
          });
          tang = con.map((c) => c.id);
          if (tang.length > 0) {
            await tx.dataSoHoa.updateMany({
              where: { id: { in: tang } },
              data: { boPhanId: boPhanMoi },
            });
          }
        }
      }

      if (boDinhKemIds.length > 0) {
        await tx.soHoaDinhKem.deleteMany({
          where: { id: { in: boDinhKemIds } },
        });
      }
      if (themDinhKem.length > 0) {
        await tx.soHoaDinhKem.createMany({
          data: themDinhKem.map((dinhKemId) => ({
            dataSoHoaId: id,
            dinhKemId,
          })),
        });
      }

      await tx.history.create({
        data: {
          userEdit: nguoi.fullName || nguoi.userName,
          module: 'SỐ HOÁ',
          action: 'SỬA',
          recordId: String(id),
          description: `Sửa tài liệu số hoá ${soVb ?? ''}`.trim(),
          newData: {
            truoc: {
              soVb: cu.soVb,
              noiDung: cu.noiDung,
              ngayVb: cu.ngayVb,
              ngayKy: cu.ngayKy,
              boPhanId: cu.boPhanId,
            },
            sau: {
              soVb,
              noiDung,
              ngayVb,
              ngayKy,
              boPhanId: boPhanMoi,
              maPhi: maPhiMoi,
              themHoSoDinhKem: themDinhKem,
              boHoSoDinhKem: boDinhKemIds,
            },
          },
        },
      });
    });

    return { message: 'Cập nhật thành công', content: { id } };
  }

  // ----- XOÁ SỐ HOÁ ----- //
  async deleteSoHoa(ids: number[], currentUser: number) {
    const rootIds = [
      ...new Set(
        (ids ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
      ),
    ];
    if (!rootIds.length) {
      throw new BadRequestException('Chưa chọn văn bản nào');
    }

    // Phải thuộc bộ phận của từng văn bản được chọn (giống lúc sửa)
    const vanBan = await this.prisma.dataSoHoa.findMany({
      where: { id: { in: rootIds } },
      select: { boPhanId: true },
    });
    for (const boPhanId of new Set(vanBan.map((v) => v.boPhanId))) {
      await this.assertBoPhan(currentUser, boPhanId);
    }

    // 1. Gom cả văn bản con (nhiều cấp)
    const seen = new Set<number>(rootIds);
    let frontier: number[] = rootIds;
    while (frontier.length) {
      const kids = await this.prisma.dataSoHoa.findMany({
        where: { parentId: { in: frontier } },
        select: { id: true },
      });
      frontier = kids.map((k) => k.id).filter((id) => !seen.has(id));
      frontier.forEach((id) => seen.add(id));
    }
    const allIds = [...seen];

    // 2. Xoá theo thứ tự: con trước, cha sau
    const rows = await this.prisma.dataSoHoa.findMany({
      where: { id: { in: allIds } },
      select: { id: true, parentId: true },
    });
    const remaining = new Map<number, any>();
    rows.forEach((r) => remaining.set(r.id, r.parentId));

    try {
      await this.prisma.$transaction(async (tx) => {
        // Các bảng phụ trỏ tới văn bản qua dataSoHoaId
        await tx.soHoaFile.deleteMany({
          where: { dataSoHoaId: { in: allIds } },
        });
        await tx.soHoaDinhKem.deleteMany({
          where: { dataSoHoaId: { in: allIds } },
        });

        // Xoá văn bản: lá (không còn con) trước, lặp lại cho tới hết
        while (remaining.size) {
          const parentsLeft = new Set(remaining.values());
          const leaves = [...remaining.keys()].filter(
            (id) => !parentsLeft.has(id),
          );
          if (!leaves.length) break;
          await tx.dataSoHoa.deleteMany({ where: { id: { in: leaves } } });
          leaves.forEach((id) => remaining.delete(id));
        }
      });
    } catch (e: any) {
      if (e?.code === 'P2003') {
        console.log('P2003 META =', e.meta);
        const detail = e.meta?.field_name ?? e.meta?.constraint ?? '';
        throw new BadRequestException(
          `Không xoá được vì còn dữ liệu liên quan${detail ? `: ${detail}` : ''}`,
        );
      }
      throw e;
    }

    return { message: 'Thành công', deleted: rows.length, date: new Date() };
  }

  // ----- FILE TRÊN NAS (gọi Synology API, không cần mount ổ đĩa) ----- //

  // Ghép base + sub (đều là đường dẫn trên NAS), chắc chắn kết quả vẫn nằm trong base (chặn ../)
  private nasJoinInside(base: string, sub = '') {
    const text = String(sub ?? '').replace(/\\/g, '/');
    if (text.includes('\0')) {
      throw new BadRequestException('Đường dẫn không hợp lệ');
    }
    const b = posix.normalize(base).replace(/\/+$/, '') || '/';
    const joined = posix.normalize(posix.join(b, text)).replace(/\/+$/, '');
    if (joined !== b && !joined.startsWith(b + '/')) {
      throw new BadRequestException('Đường dẫn nằm ngoài thư mục cho phép');
    }
    return joined;
  }

  // Liệt kê trên NAS; thư mục không tồn tại (mã 408) thì đổi thành lỗi dễ hiểu
  private async lietKe(
    path: string,
    filetype: 'dir' | 'file' | 'all',
    loiKhongCo: string,
    kieu: 'notfound' | 'badrequest' = 'notfound',
  ) {
    try {
      return await this.syncNas.nasListEntries(path, filetype);
    } catch (e: any) {
      if (e?.nasCode === 408) {
        throw kieu === 'notfound'
          ? new NotFoundException(loiKhongCo)
          : new BadRequestException(loiKhongCo);
      }
      throw e;
    }
  }

  // Bảng chứa các file thêm vào (ngoài file đầu tiên): văn bản chính hoặc hồ sơ đính kèm
  private bangFileThem(target: 'soHoa' | 'dinhKem') {
    const p: any = this.prisma;
    return target === 'soHoa'
      ? { model: p.soHoaFile, khoa: 'dataSoHoaId' }
      : { model: p.soHoaDinhKemFile, khoa: 'dinhKemId' };
  }

  // Lấy bản ghi file + thư mục bộ phận của văn bản (hoặc của văn bản chứa hồ sơ đính kèm)
  private async findFileRecord(target: 'soHoa' | 'dinhKem', id: number) {
    let file: string | null = null;
    let maBaoMat: string | null = null;
    let soHoaId = id;

    if (target === 'soHoa') {
      const r = await this.prisma.dataSoHoa.findUnique({
        where: { id },
        select: { file: true, maBaoMat: true },
      });
      if (!r) throw new NotFoundException('Không tìm thấy dữ liệu');
      file = r.file;
      maBaoMat = r.maBaoMat;
    } else {
      const r = await this.prisma.soHoaDinhKem.findUnique({
        where: { id },
        select: { file: true, maBaoMat: true, dataSoHoaId: true },
      });
      if (!r) throw new NotFoundException('Không tìm thấy dữ liệu');
      file = r.file;
      maBaoMat = r.maBaoMat;
      soHoaId = r.dataSoHoaId;
    }

    const doc = await this.prisma.dataSoHoa.findUnique({
      where: { id: soHoaId },
      select: { boPhan: { select: { id: true, name: true } } },
    });

    return { file, maBaoMat, boPhan: doc?.boPhan ?? null };
  }

  // Duyệt thư mục từ NAS_ROOT (27_SERVICES) xuống. Chỉ hiện những thư mục NAS cho người dùng thấy.
  // path tính từ NAS_ROOT, ví dụ 'CNTT/2026'. Để trống = thư mục gốc.
  async listFolders(userId: number, subPath = '') {
    // Xem thư mục: theo quyền NAS của chính người dùng (tài khoản domain)
    const nguoiDung = await this.layNguoiDungNas(userId);
    const root = this.nasRoot();
    const dirPath = this.nasJoinInside(root, subPath);

    const { quyen, duongDi } = await this.syncNas.quyenDuongDan(
      nguoiDung.userName,
      dirPath,
    );
    if (!quyen && !duongDi) {
      throw new ForbiddenException('Bạn không có quyền với thư mục này');
    }

    const entries = await this.lietKe(dirPath, 'dir', 'Thư mục không tồn tại');

    const names = entries
      .filter((e) => e.isdir && !e.name.startsWith('.'))
      .map((e) => e.name);

    // Chỉ hiện thư mục con mà NAS cho người này thấy
    const hien = await this.syncNas.locThuMucCon(
      nguoiDung.userName,
      dirPath,
      names,
    );

    const folders = hien
      .map((x) => x.ten)
      .sort((a, b) => a.localeCompare(b, 'vi'));

    return {
      root: posix.basename(root), // tên thư mục gốc, để FE hiện đầu breadcrumb
      path: posix.relative(root, dirPath),
      folders,
      // Up file / tạo thư mục do tài khoản admin làm, nên chỉ cần thấy thư mục (RW hoặc RO).
      // Không cho ngay tại thư mục gốc, phải chọn một thư mục bên trong
      canWrite: !!quyen && dirPath !== root,
    };
  }

  // Tạo thư mục con mới. Người dùng phải có quyền GHI (RW) ở thư mục cha trên NAS.
  async createFolder(userId: number, subPath = '', name = '') {
    const nguoiDung = await this.layNguoiDungNas(userId);

    // Chuẩn hoá và kiểm tra tên thư mục
    const ten = String(name ?? '')
      .normalize('NFC')
      .trim()
      .replace(/\s+/g, ' ');

    if (!ten || ten.length > 100) {
      throw new BadRequestException('Tên thư mục không hợp lệ (1 - 100 ký tự)');
    }
    if (
      /[\\/:*?"<>|\0]/.test(ten) ||
      ten.startsWith('.') ||
      ten.endsWith('.')
    ) {
      throw new BadRequestException(
        'Tên thư mục không được chứa \\ / : * ? " < > | và không bắt đầu hoặc kết thúc bằng dấu chấm',
      );
    }

    const root = this.nasRoot();
    const parentPath = this.nasJoinInside(root, subPath);

    if (parentPath === root) {
      throw new BadRequestException(
        'Không tạo thư mục ngay tại thư mục gốc, vui lòng chọn một thư mục bên trong',
      );
    }

    // Phải thấy được thư mục cha; việc tạo do tài khoản admin dịch vụ thực hiện
    await this.kiemTraThayThuMuc(nguoiDung.userName, parentPath);

    const hienCo = await this.lietKe(
      parentPath,
      'dir',
      'Thư mục cha không tồn tại',
      'badrequest',
    );
    if (hienCo.some((e) => e.name.toLowerCase() === ten.toLowerCase())) {
      throw new BadRequestException('Thư mục này đã tồn tại');
    }

    await this.syncNas.nasCreateFolder(parentPath, ten);

    const duongDan = posix.relative(root, posix.join(parentPath, ten));

    // NAS chỉ ghi tài khoản dịch vụ, nên lưu người tạo thật vào lịch sử
    try {
      await this.prisma.history.create({
        data: {
          userEdit: nguoiDung.fullName || nguoiDung.userName,
          module: 'SỐ HOÁ',
          action: 'TẠO THƯ MỤC',
          recordId: duongDan,
          description: `Tạo thư mục ${duongDan}`,
          newData: { folder: duongDan, nguoiTao: nguoiDung.userName },
        },
      });
    } catch {
      // Lỗi ghi lịch sử không làm hỏng việc tạo thư mục đã xong
    }

    return { message: 'Thành công', name: ten, path: duongDan };
  }

  // folder = thư mục người dùng chọn, tính từ NAS_ROOT (vd 'CNTT/2026'), không được để trống
  async saveFile(
    userId: number,
    target: 'soHoa' | 'dinhKem',
    id: number,
    file?: Express.Multer.File,
    folder = '',
    maBaoMat?: string,
    maCu?: string, // mã hiện tại của file, bắt buộc khi thay file đang có mã
    them = false, // true: thêm vào bộ file của văn bản / hồ sơ đính kèm (không thay file cũ)
  ) {
    if (!file) throw new BadRequestException('Chưa chọn file');

    // Mã bảo mật là tuỳ chọn; để trống = file không đặt mã
    const ma = this.chuanHoaMa(maBaoMat);

    // Kiểm tra nội dung thật sự là PDF (không tin mimetype do client gửi)
    if (file.buffer.subarray(0, 5).toString() !== '%PDF-') {
      throw new BadRequestException('File không phải PDF hợp lệ');
    }

    // Người dùng phải thuộc bộ phận của văn bản này (nếu không, có thể gắn file vào văn bản của người khác)
    const record = await this.findFileRecord(target, id);
    await this.assertBoPhan(userId, record.boPhan?.id);

    // File đang khoá thì phải biết mã cũ mới được thay hoặc thêm file (tránh lách mã)
    if (record.maBaoMat) {
      await this.kiemTraMaBaoMat(userId, target, id, record.maBaoMat, maCu);
    }

    // Chỉ hồ sơ đính kèm đã có file đầu tiên mới thêm được; chưa có thì file này là file đầu tiên
    const themVaoBo = Boolean(them) && !!record.file;
    const bang = this.bangFileThem(target);

    if (themVaoBo) {
      const daCoThem = await bang.model.count({
        where: { [bang.khoa]: id },
      });
      if (daCoThem + 1 >= MAX_FILE_MOT_HO_SO) {
        throw new BadRequestException(
          `Mỗi hồ sơ tối đa ${MAX_FILE_MOT_HO_SO} file`,
        );
      }
    }

    const nguoiDung = await this.layNguoiDungNas(userId);
    const root = this.nasRoot();
    const destPath = this.nasJoinInside(root, folder);

    if (destPath === root) {
      throw new BadRequestException('Vui lòng chọn thư mục để lưu file');
    }

    // Phải thấy được thư mục đích; việc ghi file do tài khoản admin dịch vụ thực hiện
    await this.kiemTraThayThuMuc(nguoiDung.userName, destPath);

    // Chỉ cho lưu vào thư mục ĐÃ CÓ; đồng thời lấy tên đang có để tránh trùng
    const hienCo = await this.lietKe(
      destPath,
      'all',
      'Thư mục đã chọn không tồn tại',
      'badrequest',
    );
    const daCo = new Set(hienCo.map((e) => e.name.toLowerCase()));

    // Tên file: giữ tên gốc đã làm sạch; trùng tên thì thêm timestamp, không ghi đè file của người khác
    const originalName = Buffer.from(file.originalname, 'latin1')
      .toString('utf8')
      .normalize('NFC')
      .replace(/\s+/g, '_')
      .replace(/[^\p{L}\p{N}_.-]/gu, '');
    const baseName = originalName.toLowerCase().endsWith('.pdf')
      ? originalName.slice(0, -4)
      : originalName;

    let fileName = `${baseName || 'file'}.pdf`;
    if (daCo.has(fileName.toLowerCase())) {
      fileName = `${baseName || 'file'}-${Date.now()}.pdf`;
    }

    await this.syncNas.nasUpload(destPath, fileName, file.buffer);

    // Lần upload này quyết định mã bảo mật mới của file (không có mã = bỏ bảo mật cũ)
    const maDaBam = ma ? await this.bamMa(ma) : null;

    // Đường dẫn lưu DB tính từ NAS_ROOT, dùng dấu / cho mọi hệ điều hành
    const relativePath = posix.relative(root, posix.join(destPath, fileName));

    if (themVaoBo) {
      // Thêm file vào bộ: giữ nguyên file cũ và mã bảo mật của cả bộ
      const daCoThem = await bang.model.count({
        where: { [bang.khoa]: id },
      });
      await bang.model.create({
        data: {
          [bang.khoa]: id,
          file: relativePath,
          tenFile: originalName || fileName,
          thuTu: daCoThem + 1,
        },
      });
    } else if (target === 'soHoa') {
      // Up lại cả bộ: bỏ các file đã thêm trước đó khỏi văn bản (file vẫn nằm trên NAS)
      await this.prisma.soHoaFile.deleteMany({ where: { dataSoHoaId: id } });
      await this.prisma.dataSoHoa.update({
        where: { id },
        data: {
          file: relativePath,
          modifiedDate: new Date(),
          maBaoMat: maDaBam,
        },
      });
    } else {
      // Up file mới (không phải thêm): làm lại cả bộ, bỏ các file đã thêm trước đó khỏi hồ sơ
      // (file vẫn nằm trên NAS, không xoá)
      await this.prisma.soHoaDinhKemFile.deleteMany({
        where: { dinhKemId: id },
      });
      await this.prisma.soHoaDinhKem.update({
        where: { id },
        data: { file: relativePath, maBaoMat: maDaBam },
      });
    }

    // NAS chỉ thấy tài khoản dịch vụ (admin), nên lưu người upload thật vào lịch sử
    try {
      await this.prisma.history.create({
        data: {
          userEdit: nguoiDung.fullName || nguoiDung.userName,
          module: 'SỐ HOÁ',
          action: 'UPLOAD FILE',
          recordId: String(id),
          description: `Upload file ${relativePath} (${target})`,
          newData: {
            target,
            file: relativePath,
            nguoiUpload: nguoiDung.userName,
            coMaBaoMat: !!ma, // chỉ ghi có hay không, không ghi mã
          },
        },
      });
    } catch {
      // Lỗi ghi lịch sử không làm hỏng việc upload đã xong
    }

    // Không xoá file cũ khi ghi đè: thư mục là ổ chung của công ty, tránh xoá nhầm

    return {
      message: 'Thành công',
      file: relativePath,
      // Thêm vào bộ thì mã của cả bộ không đổi
      coMaBaoMat: themVaoBo ? !!record.maBaoMat : !!ma,
      daThem: themVaoBo,
    };
  }

  // Đặt / đổi / bỏ mã bảo mật cho file ĐÃ upload.
  // maMoi để trống = bỏ bảo mật. Nếu file đang có mã thì phải nhập đúng mã hiện tại (maCu).
  async datMaBaoMat(
    userId: number,
    target: 'soHoa' | 'dinhKem',
    id: number,
    maMoi?: string,
    maCu?: string,
  ) {
    const record = await this.findFileRecord(target, id);
    await this.assertBoPhan(userId, record.boPhan?.id);

    if (!record.file) throw new BadRequestException('Chưa có file để bảo mật');

    // Đang có mã thì phải chứng minh biết mã cũ mới được đổi hoặc bỏ
    if (record.maBaoMat) {
      await this.kiemTraMaBaoMat(userId, target, id, record.maBaoMat, maCu);
    }

    const ma = this.chuanHoaMa(maMoi);
    const maDaBam = ma ? await this.bamMa(ma) : null;

    if (target === 'soHoa') {
      await this.prisma.dataSoHoa.update({
        where: { id },
        data: { maBaoMat: maDaBam, modifiedDate: new Date() },
      });
    } else {
      await this.prisma.soHoaDinhKem.update({
        where: { id },
        data: { maBaoMat: maDaBam },
      });
    }

    try {
      const u = await this.layNguoiDung(userId);
      await this.prisma.history.create({
        data: {
          userEdit: u.fullName || u.userName,
          module: 'SỐ HOÁ',
          action: ma ? 'ĐẶT MÃ BẢO MẬT' : 'BỎ MÃ BẢO MẬT',
          recordId: String(id),
          description: `${ma ? 'Đặt' : 'Bỏ'} mã bảo mật file (${target})`,
          newData: { target, coMaBaoMat: !!ma }, // không ghi mã
        },
      });
    } catch {
      // Lỗi ghi lịch sử không làm hỏng thao tác đã xong
    }

    return {
      message: ma ? 'Đã đặt mã bảo mật' : 'Đã bỏ mã bảo mật',
      coMaBaoMat: !!ma,
    };
  }

  // Đọc 1 file PDF trên NAS vào bộ nhớ
  private async docFileNas(duongDanTuGoc: string): Promise<Buffer> {
    const nasPath = this.nasJoinInside(this.nasRoot(), duongDanTuGoc);

    let stream: any;
    try {
      stream = await this.syncNas.nasDownload(nasPath);
    } catch (e: any) {
      if (e?.nasCode === 408) {
        throw new NotFoundException(
          `File không còn tồn tại trên NAS: ${posix.basename(duongDanTuGoc)}`,
        );
      }
      throw e;
    }

    if (Buffer.isBuffer(stream)) return stream;

    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  // Nối nhiều PDF theo thứ tự thành 1 PDF
  private async ghepPdf(duongDan: string[]): Promise<Buffer> {
    const ketQua = await PDFDocument.create();

    for (const p of duongDan) {
      const buf = await this.docFileNas(p);

      let nguon: PDFDocument;
      try {
        nguon = await PDFDocument.load(buf, { ignoreEncryption: true });
      } catch {
        throw new BadRequestException(
          `Không đọc được file PDF: ${posix.basename(p)}`,
        );
      }

      const trang = await ketQua.copyPages(nguon, nguon.getPageIndices());
      trang.forEach((t) => ketQua.addPage(t));
    }

    return Buffer.from(await ketQua.save());
  }

  // Xem file: thuộc bộ phận được gán, nằm trong phạm vi xem, hoặc có quyền xem / quản lý tất cả
  private async assertXemBoPhan(userId: number, boPhanId?: number | null) {
    const pv = await layPhamViBoPhan(userId);
    if (pv.xemTatCa || (boPhanId && pv.boPhanThay.includes(Number(boPhanId))))
      return;
    await this.assertBoPhan(userId, boPhanId);
  }

  // ----- GIÁM ĐỐC KHỐI CỦA VĂN BẢN (in phiếu đề xuất) ----- //
  // Khối lấy theo bộ phận của văn bản; giám đốc là khoi.quanLyKhoi (userId)
  async getGiamDocKhoi(userId: number, id: number) {
    const vb = await this.prisma.dataSoHoa.findUnique({
      where: { id },
      select: { boPhanId: true, userId: true },
    });
    if (!vb) throw new NotFoundException('Không tìm thấy văn bản');
    await this.assertXemBoPhan(userId, vb.boPhanId);

    const dong = vb.boPhanId
      ? await this.prisma.khoiBpUser.findMany({
          where: { boPhanId: vb.boPhanId, maKhoi: { not: null } },
          select: { maKhoi: true, userId: true },
        })
      : [];
    // Bộ phận nằm ở nhiều khối thì theo khối của người tạo; vẫn không rõ thì để trống
    const cuaNguoiTao = dong.filter((d) => d.userId === vb.userId);
    const maKhoi = [
      ...new Set((cuaNguoiTao.length ? cuaNguoiTao : dong).map((d) => d.maKhoi)),
    ];
    if (maKhoi.length !== 1) {
      return { message: 'Thành công', content: { tenKhoi: null, giamDoc: null } };
    }

    const khoi = await this.prisma.khoi.findUnique({
      where: { maKhoi: maKhoi[0]! },
      select: { tenKhoi: true, quanLyKhoi: true },
    });
    const giamDoc = khoi?.quanLyKhoi
      ? await this.prisma.users.findUnique({
          where: { userId: khoi.quanLyKhoi },
          select: { fullName: true, chucVu: true },
        })
      : null;

    return {
      message: 'Thành công',
      content: { tenKhoi: khoi?.tenKhoi ?? null, giamDoc },
    };
  }

  async streamFile(
    userId: number,
    target: 'soHoa' | 'dinhKem',
    id: number,
    res: ExpressResponse,
    maBaoMat?: string,
  ) {
    const record = await this.findFileRecord(target, id);

    // Xem file theo bộ phận của văn bản, giống getAllSoHoa
    await this.assertXemBoPhan(userId, record.boPhan?.id);

    if (!record.file) throw new NotFoundException('Chưa có file');

    // File có mã bảo mật thì phải nhập đúng mã
    if (record.maBaoMat) {
      await this.kiemTraMaBaoMat(userId, target, id, record.maBaoMat, maBaoMat);
    }

    // Có nhiều file: nối thành 1 PDF liền mạch (file gốc không đổi)
    const bang = this.bangFileThem(target);
    const them: { file: string | null }[] = await bang.model.findMany({
      where: { [bang.khoa]: id },
      orderBy: [{ thuTu: 'asc' }, { id: 'asc' }],
      select: { file: true },
    });

    if (them.length > 0) {
      const duongDan = [
        record.file,
        ...them.map((f) => f.file).filter((f): f is string => !!f),
      ];
      const ghep = await this.ghepPdf(duongDan);

      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline',
      });
      return new StreamableFile(ghep);
    }

    const nasPath = this.nasJoinInside(this.nasRoot(), record.file);

    let stream;
    try {
      stream = await this.syncNas.nasDownload(nasPath);
    } catch (e: any) {
      if (e?.nasCode === 408) {
        throw new NotFoundException('File không còn tồn tại trên NAS');
      }
      throw e;
    }

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline',
    });
    return new StreamableFile(stream);
  }

  // ----- CHI PHÍ KHÔNG CÓ HOÁ ĐƠN XML: nhập tay vào phiếu đề xuất ----- //
  // Lưu chung bảng soHoaHoaDon để báo cáo chi phí và định mức tự cộng vào.
  // Khoản nhập tay: tenFile = null, nội dung chi nằm ở soHoaHoaDonHang.ten
  // body: { dataSoHoaId, ptThanhToan, ds: [{ ngay, noiDung, tongTien, tienThue, tenNcc, soHd }] }
  async themChiPhiTay(userId: number, body: any) {
    const quyen = await tinhQuyenUser(userId);
    if (!quyen.includes('SO_HOA_CREATE') && !quyen.includes('SO_HOA_EDIT')) {
      throw new ForbiddenException('Bạn không có quyền thêm chi phí');
    }

    const dataSoHoaId = Number(body?.dataSoHoaId);
    if (!Number.isInteger(dataSoHoaId) || dataSoHoaId <= 0) {
      throw new BadRequestException('Thiếu phiếu đề xuất');
    }
    const ds: any[] = Array.isArray(body?.ds) ? body.ds : [];
    if (!ds.length || ds.length > 50) {
      throw new BadRequestException('Mỗi lần thêm từ 1 tới 50 khoản chi');
    }
    const ptThanhToan = String(body?.ptThanhToan ?? '');
    if (!['tm', 'ck'].includes(ptThanhToan)) {
      throw new BadRequestException('Vui lòng chọn hình thức thanh toán');
    }

    const phieu = await this.prisma.dataSoHoa.findUnique({
      where: { id: dataSoHoaId },
      select: { dmLoaiVbId: true, boPhanId: true },
    });
    if (!phieu) throw new BadRequestException('Phiếu đề xuất không tồn tại');
    if (Number(phieu.dmLoaiVbId) !== 3) {
      throw new BadRequestException('Chỉ phiếu đề xuất mới nhập được chi phí');
    }
    await this.assertBoPhan(userId, phieu.boPhanId);

    const chu = (v: any, max: number) =>
      String(v ?? '')
        .trim()
        .slice(0, max);

    const khoan = ds.map((x, i) => {
      const loi = (m: string) =>
        new BadRequestException(`Khoản chi thứ ${i + 1}: ${m}`);

      const ngay = String(x?.ngay ?? '');
      // Cột chỉ có ngày (@db.Date) lưu theo UTC, giống lúc đọc XML
      const ngayHd = new Date(`${ngay}T00:00:00.000Z`);
      if (
        !/^20\d{2}-\d{2}-\d{2}$/.test(ngay) ||
        Number.isNaN(ngayHd.getTime()) ||
        ngayHd.toISOString().slice(0, 10) !== ngay // vd 2026-02-31
      ) {
        throw loi('ngày chi không hợp lệ');
      }

      const noiDung = chu(x?.noiDung, 500);
      if (!noiDung) throw loi('chưa nhập nội dung');

      const tongTien = Number(x?.tongTien);
      if (!Number.isInteger(tongTien) || tongTien <= 0 || tongTien >= 1e15) {
        throw loi('tổng tiền không hợp lệ');
      }
      const tienThue = Number(x?.tienThue ?? 0);
      if (!Number.isInteger(tienThue) || tienThue < 0 || tienThue >= tongTien) {
        throw loi('tiền thuế phải nhỏ hơn tổng tiền');
      }

      return {
        ngayHd,
        noiDung,
        tongTien,
        tienThue,
        tenNcc: chu(x?.tenNcc, 500) || null,
        soHd: chu(x?.soHd, 50),
      };
    });

    const nguoi = await this.layNguoiDung(userId);

    // Lưu hết hoặc không lưu khoản nào
    await this.prisma.$transaction(async (tx) => {
      for (const { noiDung, ...k } of khoan) {
        const chuaThue = k.tongTien - k.tienThue;
        await tx.soHoaHoaDon.create({
          data: {
            ...k,
            dataSoHoaId,
            ptThanhToan,
            tongTienChuaThue: chuaThue,
            soHoaHoaDonHang: {
              create: { stt: 1, ten: noiDung, thanhTien: chuaThue },
            },
          },
        });
        await tx.history.create({
          data: {
            userEdit: nguoi.fullName || nguoi.userName,
            module: 'SỐ HOÁ',
            action: 'THÊM CHI PHÍ NHẬP TAY',
            recordId: String(dataSoHoaId),
            description: `Thêm khoản chi không có hoá đơn XML vào phiếu đề xuất: ${noiDung}`,
            newData: {
              ngay: k.ngayHd.toISOString().slice(0, 10),
              noiDung,
              soHd: k.soHd,
              tenNcc: k.tenNcc,
              tongTien: k.tongTien,
              tienThue: k.tienThue,
            },
          },
        });
      }
    });

    return { message: 'Thành công', content: { daThem: khoan.length } };
  }
}
