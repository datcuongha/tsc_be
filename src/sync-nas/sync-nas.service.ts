// import {
//   ForbiddenException,
//   Injectable,
//   InternalServerErrorException,
//   Logger,
//   OnModuleDestroy,
// } from '@nestjs/common';
// import { PrismaClient } from '@prisma/client';

// type QuyenRow = { tenDangNhap: string; loai: 'RW' | 'RO' | 'DENY' };
// type NguCanh = {
//   idTheoDuongDan: Map<string, number>;
//   quyenTheoId: Map<number, string>;
//   duongDanCoQuyen: string[];
// };

// @Injectable()
// export class SyncNasService implements OnModuleDestroy {
//   private readonly logger = new Logger(SyncNasService.name);

//   private sid: string | null = null;

//   // Tự tạo PrismaClient (giống cách file sync-kiot đang dùng)
//   private readonly prisma = new PrismaClient();

//   async onModuleDestroy() {
//     await this.prisma.$disconnect();
//   }

//   // ===================================================================
//   // Phần gọi NAS Synology (đăng nhập bằng device token, tự đăng nhập lại)
//   // Cần trong .env: NAS_URL, NAS_USER, NAS_PASS, NAS_DEVICE_ID
//   // ===================================================================

//   private requireEnv(name: string): string {
//     const value = process.env[name];
//     if (!value) {
//       throw new InternalServerErrorException(`Thiếu biến môi trường ${name}`);
//     }
//     return value;
//   }

//   /**
//    * Lấy NAS_URL đã chuẩn hoá: bỏ khoảng trắng/dấu nháy/dấu "/" cuối,
//    * và sửa nhầm giao thức theo cổng (5001 = https, 5000 = http).
//    */
//   private nasBaseUrl(): string {
//     let raw = this.requireEnv('NAS_URL').trim().replace(/^['"]|['"]$/g, '');
//     raw = raw.replace(/\/+$/, '');

//     let u: URL;
//     try {
//       u = new URL(raw);
//     } catch {
//       throw new InternalServerErrorException(
//         `NAS_URL không hợp lệ: "${raw}" (ví dụ đúng: https://10.1.48.20:5001)`,
//       );
//     }

//     if (u.port === '5001' && u.protocol === 'http:') {
//       this.logger.warn(`NAS_URL dùng http với cổng 5001, tự đổi sang https`);
//       u.protocol = 'https:';
//     } else if (u.port === '5000' && u.protocol === 'https:') {
//       this.logger.warn(`NAS_URL dùng https với cổng 5000, tự đổi sang http`);
//       u.protocol = 'http:';
//     }

//     return u.origin;
//   }

//   /** Gọi fetch tới NAS và ghi rõ nguyên nhân khi không kết nối được */
//   private async nasFetch(url: URL): Promise<any> {
//     try {
//       const res = await fetch(url);
//       const text = await res.text();

//       try {
//         return JSON.parse(text);
//       } catch {
//         // NAS (hoặc thiết bị trung gian) trả về không phải JSON, thường là trang HTML
//         const snippet = text.replace(/\s+/g, ' ').slice(0, 300);
//         this.logger.error(
//           `NAS trả về không phải JSON: HTTP ${res.status} ${url.origin}${url.pathname} | ${snippet}`,
//         );
//         throw new InternalServerErrorException(
//           `NAS trả về không phải JSON (HTTP ${res.status}) tại ${url.origin}: ${snippet.slice(0, 120)}`,
//         );
//       }
//     } catch (err: any) {
//       if (err instanceof InternalServerErrorException) throw err;
//       const cause = err?.cause;
//       const detail = [cause?.code, cause?.message].filter(Boolean).join(' - ');
//       this.logger.error(
//         `Không kết nối được NAS (${url.origin}): ${detail || err?.message}`,
//       );
//       throw new InternalServerErrorException(
//         `Không kết nối được NAS: ${detail || err?.message}`,
//       );
//     }
//   }

//   private async nasLogin(): Promise<string> {
//     const url = new URL(`${this.nasBaseUrl()}/webapi/entry.cgi`);
//     url.search = new URLSearchParams({
//       api: 'SYNO.API.Auth',
//       version: '6',
//       method: 'login',
//       account: this.requireEnv('NAS_USER'),
//       passwd: this.requireEnv('NAS_PASS'),
//       session: 'Core', // dùng được cho SYNO.Core.*; nếu lỗi thử 'DSM'
//       format: 'sid',
//       device_id: this.requireEnv('NAS_DEVICE_ID'),
//     }).toString();

//     const json: any = await this.nasFetch(url);

//     if (!json.success) {
//       // Chỉ ghi mã lỗi, không ghi mật khẩu hay did
//       this.logger.error(`Đăng nhập NAS lỗi, mã ${json.error?.code}`);
//       throw new InternalServerErrorException(
//         `Đăng nhập NAS thất bại (mã ${json.error?.code})`,
//       );
//     }

//     this.sid = json.data.sid as string;
//     return this.sid;
//   }

//   /** Gọi API NAS; nếu sid hết hạn (105/106/119) thì đăng nhập lại 1 lần */
//   private async nasCall(
//     params: Record<string, string>,
//     retry = true,
//   ): Promise<any> {
//     const sid = this.sid ?? (await this.nasLogin());

//     const url = new URL(`${this.nasBaseUrl()}/webapi/entry.cgi`);
//     url.search = new URLSearchParams({ ...params, _sid: sid }).toString();

//     const json: any = await this.nasFetch(url);

//     if (!json.success) {
//       const code = json.error?.code;

//       if (retry && [105, 106, 119].includes(code)) {
//         this.sid = null;
//         return this.nasCall(params, false);
//       }

//       throw new InternalServerErrorException(
//         `NAS lỗi ${code} khi gọi ${params.api}.${params.method}`,
//       );
//     }

//     return json.data;
//   }

//   // ===================================================================
//   // Đồng bộ quyền: duyệt cây từ NAS_ROOT xuống NAS_DEPTH cấp
//   // Cần thêm trong .env:
//   //   NAS_ROOT=/BenThanhTSC/27_SERVICES   (tên share + đường dẫn, đúng chữ hoa/thường)
//   //   NAS_DEPTH=2                          (1 = chỉ bộ phận; 2 = bộ phận + thư mục con của nó)
//   // ===================================================================

//   private nasRoot(): string {
//     const raw = (process.env.NAS_ROOT ?? '').trim().replace(/\\/g, '/');
//     if (!raw) throw new InternalServerErrorException('Thiếu biến môi trường NAS_ROOT');
//     return '/' + raw.replace(/^\/+|\/+$/g, '');
//   }

//   private nasDepth(): number {
//     const n = Number(process.env.NAS_DEPTH ?? 2);
//     return Number.isFinite(n) && n >= 0 ? Math.min(n, 5) : 2;
//   }

//   /** "DOMAIN\\Ten.User" hoặc "Ten.User@domain" -> "ten.user" */
//   private chuanHoaTen(name: unknown): string {
//     let s = String(name ?? '').trim().toLowerCase();
//     if (s.includes('\\')) s = s.split('\\').pop() as string;
//     if (s.includes('@')) s = s.split('@')[0];
//     return s;
//   }

//   /** Liệt kê thư mục con (chỉ thư mục) của một đường dẫn */
//   private async nasListDirs(folderPath: string): Promise<{ name: string; path: string }[]> {
//     const data = await this.nasCall({
//       api: 'SYNO.FileStation.List',
//       version: '2',
//       method: 'list',
//       folder_path: folderPath,
//       filetype: 'dir',
//       sort_by: 'name',
//       offset: '0',
//       limit: '1000',
//     });
//     return (data?.files ?? [])
//       .filter((f: any) => f.isdir)
//       .map((f: any) => ({ name: String(f.name), path: String(f.path) }));
//   }

//   private logCount = 0;

//   /**
//    * Đọc ACL một thư mục.
//    * [CẦN KIỂM CHỨNG] SYNO.Core.ACL chưa có tài liệu chính thức: tên method/tham số/trường
//    * có thể khác. Hai thư mục đầu tiên sẽ được ghi log "Dữ liệu thô ACL" để đối chiếu.
//    */
//   private async nasDocAcl(folderPath: string): Promise<any[]> {
//     const data = await this.nasCall({
//       api: 'SYNO.Core.ACL',
//       version: '1',
//       method: 'get',
//       type: 'all',
//       // SYNO.Core.* thường dùng đường dẫn thật trên ổ đĩa (vd /volume1/BenThanhTSC/...)
//       // Đặt NAS_VOLUME=/volume1 trong .env; để trống = dùng đường dẫn tính từ share
//       file_path: `${(process.env.NAS_VOLUME ?? '').trim().replace(/\/+$/, '')}${folderPath}`,
//     });

//     if (this.logCount < 2) {
//       this.logCount++;
//       this.logger.log(`Dữ liệu thô ACL [${folderPath}]: ${JSON.stringify(data).slice(0, 2000)}`);
//     }

//     const list = data?.items ?? data?.acl ?? data?.rules ?? data?.entries ?? data?.acl_list;
//     return Array.isArray(list) ? list : [];
//   }

//   private readonly nhomCache = new Map<string, string[]>();

//   /** Thành viên của một nhóm NAS/domain [CẦN KIỂM CHỨNG tham số]; lỗi thì trả rỗng */
//   private async nasThanhVienNhom(nhom: string): Promise<string[]> {
//     const key = nhom.toLowerCase();
//     const cu = this.nhomCache.get(key);
//     if (cu) return cu;

//     let ds: string[] = [];
//     try {
//       const data = await this.nasCall({
//         api: 'SYNO.Core.Group.Member',
//         version: '1',
//         method: 'list',
//         group: nhom,
//         ingroup: 'true',
//       });
//       ds = (data?.users ?? data?.items ?? [])
//         .map((u: any) => this.chuanHoaTen(u?.name ?? u))
//         .filter(Boolean);
//       if (this.nhomCache.size < 2) {
//         this.logger.log(`Dữ liệu thô nhóm [${nhom}]: ${JSON.stringify(data).slice(0, 800)}`);
//       }
//     } catch (e: any) {
//       this.logger.warn(`Không đọc được thành viên nhóm "${nhom}": ${e?.message ?? e}`);
//     }
//     this.nhomCache.set(key, ds);
//     return ds;
//   }

//   /**
//    * Đổi các dòng ACL thành danh sách {user, loai}; nhóm được bung thành từng user.
//    * Cấu trúc thật của NAS: { owner_name, owner_type: 'user'|'group'|..., permission: { read_data, write_data, ... }, ... }
//    * [CẦN KIỂM CHỨNG] cách NAS đánh dấu quyền "Deny" (đang đoán: is_deny / is_allow=false / type='deny')
//    */
//   private async acl2Quyen(items: any[]): Promise<QuyenRow[]> {
//     const rows = new Map<string, QuyenRow>();
//     const diem = { DENY: 3, RW: 2, RO: 1 } as const;

//     const them = (ten: string, loai: QuyenRow['loai']) => {
//       if (!ten) return;
//       const cu = rows.get(ten);
//       if (!cu || diem[loai] > diem[cu.loai]) rows.set(ten, { tenDangNhap: ten, loai });
//     };

//     for (const it of items) {
//       const p = it?.permission ?? {};

//       const isDeny =
//         it?.is_deny === true ||
//         it?.is_allow === false ||
//         String(it?.type ?? it?.rule_type ?? it?.allow_deny ?? '').toLowerCase() === 'deny';

//       const ghi = !!(p.write_data || p.is_writable);
//       const doc = !!(p.read_data || p.is_readonly);

//       const loai: QuyenRow['loai'] | null = isDeny ? 'DENY' : ghi ? 'RW' : doc ? 'RO' : null;
//       if (!loai) continue;

//       const ten = String(it?.owner_name ?? it?.name ?? '').trim();
//       if (!ten) continue;

//       const kieu = String(it?.owner_type ?? it?.type ?? '').toLowerCase();

//       if (kieu === 'group') {
//         // Bung nhóm thành từng user (tên nhóm bỏ phần DOMAIN\)
//         for (const u of await this.nasThanhVienNhom(ten.split('\\').pop() as string)) {
//           them(u, loai);
//         }
//       } else if (kieu === 'user' || kieu === '') {
//         them(this.chuanHoaTen(ten), loai);
//       } else {
//         // everyone, authenticated user... không gán cho từng user
//         this.logger.warn(`Bỏ qua mục ACL loại "${kieu}": ${ten}`);
//       }
//     }
//     return [...rows.values()];
//   }

//   /** Lưu một thư mục và quyền của nó */
//   private async luuThuMuc(duongDan: string, ten: string, quyen: QuyenRow[]) {
//     const thuMuc = await this.prisma.thuMucNas.upsert({
//       where: { duongDan },
//       update: { syncAt: new Date(), tenThuMuc: ten },
//       create: { duongDan, tenThuMuc: ten },
//     });

//     await this.prisma.$transaction([
//       this.prisma.thuMucNasUser.deleteMany({ where: { thuMucId: thuMuc.id } }),
//       this.prisma.thuMucNasUser.createMany({
//         data: quyen.map((q) => ({ thuMucId: thuMuc.id, tenDangNhap: q.tenDangNhap, loai: q.loai })),
//         skipDuplicates: true,
//       }),
//     ]);
//     return quyen.length;
//   }

//   /** Đồng bộ: gốc (NAS_ROOT) + các thư mục con tới NAS_DEPTH cấp */
//   async sync() {
//     const batDau = new Date();
//     const root = this.nasRoot();
//     const maxDepth = this.nasDepth();
//     this.logCount = 0;
//     this.nhomCache.clear();

//     // Xác nhận backend đang đọc đúng cấu hình (không in mật khẩu)
//     this.logger.log(
//       `Đồng bộ NAS: url=${this.nasBaseUrl()} | user=${process.env.NAS_USER} | root=${root} | depth=${maxDepth}`,
//     );

//     let soThuMuc = 0;
//     let soQuyen = 0;
//     const loi: string[] = [];

//     const xuLy = async (duongDan: string, ten: string, depth: number) => {
//       try {
//         const acl = await this.nasDocAcl(duongDan);
//         soQuyen += await this.luuThuMuc(duongDan, ten, await this.acl2Quyen(acl));
//         soThuMuc++;
//       } catch (e: any) {
//         // Không lưu được quyền => thư mục này mặc định KHÔNG ai thấy (an toàn)
//         loi.push(`${duongDan}: ${e?.message ?? e}`);
//         this.logger.warn(`Bỏ qua ${duongDan}: ${e?.message ?? e}`);
//         return;
//       }

//       if (depth >= maxDepth) return;
//       for (const c of await this.nasListDirs(duongDan)) {
//         await xuLy(c.path, c.name, depth + 1);
//       }
//     };

//     await xuLy(root, root.split('/').pop() as string, 0);

//     // Xoá các thư mục không còn trên NAS (dưới NAS_ROOT mà không được cập nhật lần này)
//     const cu = await this.prisma.thuMucNas.findMany({
//       where: {
//         syncAt: { lt: batDau },
//         OR: [{ duongDan: root }, { duongDan: { startsWith: `${root}/` } }],
//       },
//       select: { id: true },
//     });
//     if (cu.length) {
//       const ids = cu.map((x) => x.id);
//       await this.prisma.thuMucNasUser.deleteMany({ where: { thuMucId: { in: ids } } });
//       await this.prisma.thuMucNas.deleteMany({ where: { id: { in: ids } } });
//     }

//     return { message: 'Đồng bộ xong', soThuMuc, soQuyen, soLoi: loi.length, loi: loi.slice(0, 20) };
//   }

//   // ===================================================================
//   // Kiểm tra quyền và duyệt thư mục theo user
//   // ===================================================================

//   private chuanHoaDuongDan(p: string): string {
//     const full = ('/' + String(p ?? '').replace(/\\/g, '/').replace(/\/+/g, '/')).replace(/\/{2,}/g, '/');
//     const bo = full.length > 1 ? full.replace(/\/$/, '') : full;
//     if (bo.split('/').includes('..')) throw new ForbiddenException('Đường dẫn không hợp lệ');
//     return bo;
//   }

//   /** Nạp 1 lần: mọi thư mục đã đồng bộ + quyền của user này */
//   private async taiNguCanh(tenDangNhap: string): Promise<NguCanh> {
//     const [folders, grants] = await Promise.all([
//       this.prisma.thuMucNas.findMany({ select: { id: true, duongDan: true } }),
//       this.prisma.thuMucNasUser.findMany({
//         where: { tenDangNhap: this.chuanHoaTen(tenDangNhap) },
//       }),
//     ]);
//     const idTheoDuongDan = new Map<string, number>(
//       folders.map((f): [string, number] => [f.duongDan as string, f.id]),
//     );
//     const quyenTheoId = new Map<number, string>(
//       grants.map((g): [number, string] => [g.thuMucId, g.loai as string]),
//     );
//     const duongDanCoQuyen = folders
//       .filter((f) => {
//         const l = quyenTheoId.get(f.id);
//         return l === 'RW' || l === 'RO';
//       })
//       .map((f) => f.duongDan as string);
//     return { idTheoDuongDan, quyenTheoId, duongDanCoQuyen };
//   }

//   /**
//    * Quyền của user với một đường dẫn: lấy thư mục đã đồng bộ SÂU NHẤT chứa nó
//    * (thư mục sâu hơn đè thư mục cha), rồi xem user có dòng quyền ở đó không.
//    * Không có dòng => không có quyền.
//    */
//   private quyenTaiDuongDan(p: string, nc: NguCanh): 'RW' | 'RO' | null {
//     const parts = p.split('/').filter(Boolean);
//     for (let i = parts.length; i >= 1; i--) {
//       const prefix = '/' + parts.slice(0, i).join('/');
//       const id = nc.idTheoDuongDan.get(prefix);
//       if (id === undefined) continue;
//       const l = nc.quyenTheoId.get(id);
//       return l === 'RW' || l === 'RO' ? l : null;
//     }
//     return null;
//   }

//   /** Thư mục này là "đường đi" tới thư mục con mà user có quyền (để mở từ cha xuống) */
//   private laDuongDiToiQuyen(p: string, nc: NguCanh): boolean {
//     return nc.duongDanCoQuyen.some((x) => x.startsWith(`${p}/`));
//   }

//   /** Các thư mục user có quyền trực tiếp (bỏ DENY) */
//   async layThuMuc(tenDangNhap: string) {
//     const nc = await this.taiNguCanh(tenDangNhap);
//     return nc.duongDanCoQuyen
//       .map((duongDan) => ({
//         duongDan,
//         tenThuMuc: duongDan.split('/').pop(),
//         quyen: this.quyenTaiDuongDan(duongDan, nc),
//       }))
//       .sort((a, b) => a.duongDan.localeCompare(b.duongDan));
//   }

//   /** Dùng cho mọi API mở/tạo/upload/tải: ném lỗi nếu không có quyền, trả về đường dẫn chuẩn */
//   async kiemTraQuyen(tenDangNhap: string, duongDanYeuCau: string, canGhi = false): Promise<string> {
//     const full = this.chuanHoaDuongDan(duongDanYeuCau);
//     const nc = await this.taiNguCanh(tenDangNhap);
//     const q = this.quyenTaiDuongDan(full, nc);

//     if (!q) throw new ForbiddenException('Không có quyền truy cập thư mục này');
//     if (canGhi && q !== 'RW') throw new ForbiddenException('Không có quyền ghi vào thư mục này');
//     return full;
//   }

//   /**
//    * Liệt kê nội dung một thư mục cho user.
//    * - Có quyền: thấy file + thư mục con (ẩn thư mục con mà user không có quyền).
//    * - Chỉ là đường đi tới thư mục có quyền: chỉ thấy các thư mục con dẫn tới đó.
//    * Không truyền duongDan thì dùng NAS_ROOT.
//    */
//   async danhSach(tenDangNhap: string, duongDan?: string) {
//     const path = this.chuanHoaDuongDan(duongDan || this.nasRoot());
//     const nc = await this.taiNguCanh(tenDangNhap);

//     const quyen = this.quyenTaiDuongDan(path, nc);
//     const duongDi = !quyen && this.laDuongDiToiQuyen(path, nc);
//     if (!quyen && !duongDi) {
//       throw new ForbiddenException('Không có quyền truy cập thư mục này');
//     }

//     const data = await this.nasCall({
//       api: 'SYNO.FileStation.List',
//       version: '2',
//       method: 'list',
//       folder_path: path,
//       additional: 'size,time',
//       sort_by: 'name',
//       offset: '0',
//       limit: '1000',
//     });

//     const ketQua: any[] = [];
//     for (const f of data?.files ?? []) {
//       const laThuMuc = !!f.isdir;
//       const p = String(f.path);

//       if (duongDi) {
//         // Chỉ hiện thư mục dẫn tới nơi có quyền
//         if (!laThuMuc) continue;
//         if (!this.quyenTaiDuongDan(p, nc) && !this.laDuongDiToiQuyen(p, nc)) continue;
//       } else if (laThuMuc) {
//         // Có quyền ở cha nhưng thư mục con có ACL riêng loại user ra thì ẩn
//         if (!this.quyenTaiDuongDan(p, nc) && !this.laDuongDiToiQuyen(p, nc)) continue;
//       }

//       ketQua.push({
//         ten: f.name,
//         duongDan: p,
//         laThuMuc,
//         quyen: this.quyenTaiDuongDan(p, nc),
//         dungLuong: f.additional?.size ?? null,
//         ngaySua: f.additional?.time?.mtime ?? null,
//       });
//     }

//     return { duongDan: path, quyen, items: ketQua };
//   }
// }
import {
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'crypto';
import { Readable } from 'stream';

type QuyenRow = { tenDangNhap: string; loai: 'RW' | 'RO' | 'DENY' };
type NguCanh = {
  idTheoDuongDan: Map<string, number>;
  quyenTheoId: Map<number, string>;
  duongDanCoQuyen: string[];
};

@Injectable()
export class SyncNasService implements OnModuleDestroy {
  private readonly logger = new Logger(SyncNasService.name);

  private sid: string | null = null;

  // Tự tạo PrismaClient (giống cách file sync-kiot đang dùng)
  private readonly prisma = new PrismaClient();

  async onModuleDestroy() {
    await this.prisma.$disconnect();
  }

  // ===================================================================
  // Phần gọi NAS Synology (đăng nhập bằng device token, tự đăng nhập lại)
  // Cần trong .env: NAS_URL, NAS_USER, NAS_PASS, NAS_DEVICE_ID
  // ===================================================================

  private requireEnv(name: string): string {
    const value = process.env[name];
    if (!value) {
      throw new InternalServerErrorException(`Thiếu biến môi trường ${name}`);
    }
    return value;
  }

  /**
   * Lấy NAS_URL đã chuẩn hoá: bỏ khoảng trắng/dấu nháy/dấu "/" cuối,
   * và sửa nhầm giao thức theo cổng (5001 = https, 5000 = http).
   */
  private nasBaseUrl(): string {
    let raw = this.requireEnv('NAS_URL')
      .trim()
      .replace(/^['"]|['"]$/g, '');
    raw = raw.replace(/\/+$/, '');

    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      throw new InternalServerErrorException(
        `NAS_URL không hợp lệ: "${raw}" (ví dụ đúng: https://10.1.48.20:5001)`,
      );
    }

    if (u.port === '5001' && u.protocol === 'http:') {
      this.logger.warn(`NAS_URL dùng http với cổng 5001, tự đổi sang https`);
      u.protocol = 'https:';
    } else if (u.port === '5000' && u.protocol === 'https:') {
      this.logger.warn(`NAS_URL dùng https với cổng 5000, tự đổi sang http`);
      u.protocol = 'http:';
    }

    return u.origin;
  }

  /** Gọi fetch tới NAS và ghi rõ nguyên nhân khi không kết nối được */
  private async nasFetch(url: URL): Promise<any> {
    try {
      const res = await fetch(url);
      const text = await res.text();

      try {
        return JSON.parse(text);
      } catch {
        // NAS (hoặc thiết bị trung gian) trả về không phải JSON, thường là trang HTML
        const snippet = text.replace(/\s+/g, ' ').slice(0, 300);
        this.logger.error(
          `NAS trả về không phải JSON: HTTP ${res.status} ${url.origin}${url.pathname} | ${snippet}`,
        );
        throw new InternalServerErrorException(
          `NAS trả về không phải JSON (HTTP ${res.status}) tại ${url.origin}: ${snippet.slice(0, 120)}`,
        );
      }
    } catch (err: any) {
      if (err instanceof InternalServerErrorException) throw err;
      const cause = err?.cause;
      const detail = [cause?.code, cause?.message].filter(Boolean).join(' - ');
      this.logger.error(
        `Không kết nối được NAS (${url.origin}): ${detail || err?.message}`,
      );
      throw new InternalServerErrorException(
        `Không kết nối được NAS: ${detail || err?.message}`,
      );
    }
  }

  private async nasLogin(): Promise<string> {
    const url = new URL(`${this.nasBaseUrl()}/webapi/entry.cgi`);
    const params: Record<string, string> = {
      api: 'SYNO.API.Auth',
      version: '6',
      method: 'login',
      account: this.requireEnv('NAS_USER'),
      passwd: this.requireEnv('NAS_PASS'),
      session: 'Core', // dùng được cho SYNO.Core.*; nếu lỗi thử 'DSM'
      format: 'sid',
    };

    // Tài khoản bật OTP thì cần device_id (did); không bật OTP thì để trống NAS_DEVICE_ID
    const did = (process.env.NAS_DEVICE_ID ?? '').trim().replace(/^"|"$/g, '');
    if (did) params.device_id = did;

    url.search = new URLSearchParams(params).toString();

    const json: any = await this.nasFetch(url);

    if (!json.success) {
      // Chỉ ghi mã lỗi, không ghi mật khẩu hay did
      this.logger.error(`Đăng nhập NAS lỗi, mã ${json.error?.code}`);
      throw new InternalServerErrorException(
        `Đăng nhập NAS thất bại (mã ${json.error?.code})`,
      );
    }

    this.sid = json.data.sid as string;
    return this.sid;
  }

  /** Gọi API NAS; nếu sid hết hạn (105/106/119) thì đăng nhập lại 1 lần */
  private async nasCall(
    params: Record<string, string>,
    retry = true,
  ): Promise<any> {
    const sid = this.sid ?? (await this.nasLogin());

    const url = new URL(`${this.nasBaseUrl()}/webapi/entry.cgi`);
    url.search = new URLSearchParams({ ...params, _sid: sid }).toString();

    const json: any = await this.nasFetch(url);

    if (!json.success) {
      const code = json.error?.code;

      if (retry && [105, 106, 119].includes(code)) {
        this.sid = null;
        return this.nasCall(params, false);
      }

      const ex = new InternalServerErrorException(
        `NAS lỗi ${code} khi gọi ${params.api}.${params.method}`,
      );
      (ex as any).nasCode = code; // để nơi gọi phân biệt 408 (không có), 414 (đã tồn tại)...
      throw ex;
    }

    return json.data;
  }

  // ===================================================================
  // Thao tác file qua SYNO.FileStation (không cần mount ổ đĩa)
  // [CẦN KIỂM CHỨNG] tham số upload/download/create chưa thử trên NAS thật;
  // lỗi sẽ ghi log mã lỗi NAS để chỉnh.
  // ===================================================================

  /** Liệt kê thư mục/file trong một thư mục. Thư mục không tồn tại: ném lỗi có nasCode = 408 */
  async nasListEntries(
    folderPath: string,
    filetype: 'dir' | 'file' | 'all' = 'all',
  ): Promise<{ name: string; path: string; isdir: boolean }[]> {
    const params: Record<string, string> = {
      api: 'SYNO.FileStation.List',
      version: '2',
      method: 'list',
      folder_path: folderPath,
      sort_by: 'name',
      offset: '0',
      limit: '5000',
    };
    if (filetype !== 'all') params.filetype = filetype;

    const data = await this.nasCall(params);
    return (data?.files ?? []).map((f: any) => ({
      name: String(f.name),
      path: String(f.path),
      isdir: !!f.isdir,
    }));
  }

  /** Tạo đúng một thư mục con (không tạo thư mục cha) */
  async nasCreateFolder(parentPath: string, name: string): Promise<void> {
    await this.nasCall({
      api: 'SYNO.FileStation.CreateFolder',
      version: '2',
      method: 'create',
      folder_path: parentPath,
      name,
      force_parent: 'false',
    });
  }

  /** Upload một file vào thư mục đích (không ghi đè; nơi gọi phải tự chọn tên chưa tồn tại) */
  async nasUpload(
    destFolder: string,
    fileName: string,
    content: Buffer,
  ): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const sid = this.sid ?? (await this.nasLogin());

      // Tự dựng multipart/form-data (phần file phải nằm cuối)
      const boundary = `----nas${randomBytes(12).toString('hex')}`;
      const parts: Buffer[] = [];
      const field = (n: string, v: string) =>
        parts.push(
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="${n}"\r\n\r\n${v}\r\n`,
            'utf8',
          ),
        );
      field('api', 'SYNO.FileStation.Upload');
      field('version', '2');
      field('method', 'upload');
      field('path', destFolder);
      field('create_parents', 'false');
      field('overwrite', 'false');
      parts.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/pdf\r\n\r\n`,
          'utf8',
        ),
        content,
        Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
      );
      const body = Buffer.concat(parts);

      const url = new URL(`${this.nasBaseUrl()}/webapi/entry.cgi`);
      url.searchParams.set('_sid', sid);

      let json: any;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': String(body.length),
          },
          body,
        });
        json = JSON.parse(await res.text());
      } catch (err: any) {
        this.logger.error(
          `Upload NAS lỗi: ${err?.cause?.code ?? ''} ${err?.message}`,
        );
        throw new InternalServerErrorException(
          'Không upload được file lên NAS',
        );
      }

      if (json?.success && !json?.data?.blSkip) return;

      const code = json?.error?.code;
      if (attempt === 0 && [105, 106, 119].includes(code)) {
        this.sid = null;
        continue;
      }

      this.logger.error(
        `Upload NAS thất bại: ${JSON.stringify(json).slice(0, 500)}`,
      );
      const ex = new InternalServerErrorException(
        json?.data?.blSkip
          ? 'File đã tồn tại trên NAS'
          : `Upload NAS lỗi ${code ?? ''}`,
      );
      (ex as any).nasCode = code;
      throw ex;
    }
  }

  /** Tải file từ NAS dưới dạng luồng (stream), không đọc cả file vào bộ nhớ */
  async nasDownload(filePath: string): Promise<Readable> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const sid = this.sid ?? (await this.nasLogin());

      const url = new URL(`${this.nasBaseUrl()}/webapi/entry.cgi`);
      url.search = new URLSearchParams({
        api: 'SYNO.FileStation.Download',
        version: '2',
        method: 'download',
        path: filePath,
        mode: 'open',
        _sid: sid,
      }).toString();

      let res: any;
      try {
        res = await fetch(url);
      } catch (err: any) {
        this.logger.error(
          `Tải file NAS lỗi: ${err?.cause?.code ?? ''} ${err?.message}`,
        );
        throw new InternalServerErrorException('Không tải được file từ NAS');
      }

      const type = String(res.headers.get('content-type') ?? '');
      if (
        res.ok &&
        res.body &&
        !type.includes('json') &&
        !type.includes('text/')
      ) {
        return (Readable as any).fromWeb(res.body) as Readable;
      }

      // NAS báo lỗi thường trả JSON
      let code: number | undefined;
      try {
        code = JSON.parse(await res.text())?.error?.code;
      } catch {
        // không phải JSON
      }

      if (attempt === 0 && [105, 106, 119].includes(code as number)) {
        this.sid = null;
        continue;
      }

      this.logger.error(
        `Tải file NAS thất bại: HTTP ${res.status}, mã ${code ?? '?'}`,
      );
      const ex = new InternalServerErrorException(
        `Tải file NAS lỗi ${code ?? res.status}`,
      );
      (ex as any).nasCode = code;
      throw ex;
    }
    throw new InternalServerErrorException('Không tải được file từ NAS');
  }

  // ===================================================================
  // Đồng bộ quyền: duyệt cây từ NAS_ROOT xuống NAS_DEPTH cấp
  // Cần thêm trong .env:
  //   NAS_ROOT=/BenThanhTSC/27_SERVICES   (tên share + đường dẫn, đúng chữ hoa/thường)
  //   NAS_DEPTH=2                          (1 = chỉ bộ phận; 2 = bộ phận + thư mục con của nó)
  // ===================================================================

  private nasRoot(): string {
    const raw = (process.env.NAS_ROOT ?? '').trim().replace(/\\/g, '/');
    if (!raw)
      throw new InternalServerErrorException('Thiếu biến môi trường NAS_ROOT');
    return '/' + raw.replace(/^\/+|\/+$/g, '');
  }

  private nasDepth(): number {
    const n = Number(process.env.NAS_DEPTH ?? 2);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 5) : 2;
  }

  /** "DOMAIN\\Ten.User" hoặc "Ten.User@domain" -> "ten.user" */
  private chuanHoaTen(name: unknown): string {
    let s = String(name ?? '')
      .trim()
      .toLowerCase();
    if (s.includes('\\')) s = s.split('\\').pop() as string;
    if (s.includes('@')) s = s.split('@')[0];
    return s;
  }

  /** Liệt kê thư mục con (chỉ thư mục) của một đường dẫn */
  private async nasListDirs(
    folderPath: string,
  ): Promise<{ name: string; path: string }[]> {
    const data = await this.nasCall({
      api: 'SYNO.FileStation.List',
      version: '2',
      method: 'list',
      folder_path: folderPath,
      filetype: 'dir',
      sort_by: 'name',
      offset: '0',
      limit: '1000',
    });
    return (data?.files ?? [])
      .filter((f: any) => f.isdir)
      .map((f: any) => ({ name: String(f.name), path: String(f.path) }));
  }

  private logCount = 0;

  /**
   * Đọc ACL một thư mục.
   * [CẦN KIỂM CHỨNG] SYNO.Core.ACL chưa có tài liệu chính thức: tên method/tham số/trường
   * có thể khác. Hai thư mục đầu tiên sẽ được ghi log "Dữ liệu thô ACL" để đối chiếu.
   */
  private async nasDocAcl(folderPath: string): Promise<any[]> {
    const data = await this.nasCall({
      api: 'SYNO.Core.ACL',
      version: '1',
      method: 'get',
      type: 'all',
      // SYNO.Core.* thường dùng đường dẫn thật trên ổ đĩa (vd /volume1/BenThanhTSC/...)
      // Đặt NAS_VOLUME=/volume1 trong .env; để trống = dùng đường dẫn tính từ share
      file_path: `${(process.env.NAS_VOLUME ?? '').trim().replace(/\/+$/, '')}${folderPath}`,
    });

    if (this.logCount < 2) {
      this.logCount++;
      this.logger.log(
        `Dữ liệu thô ACL [${folderPath}]: ${JSON.stringify(data).slice(0, 2000)}`,
      );
    }

    const list =
      data?.items ??
      data?.acl ??
      data?.rules ??
      data?.entries ??
      data?.acl_list;
    return Array.isArray(list) ? list : [];
  }

  private readonly nhomCache = new Map<string, string[]>();

  /** Thành viên của một nhóm NAS/domain [CẦN KIỂM CHỨNG tham số]; lỗi thì trả rỗng */
  private async nasThanhVienNhom(nhom: string): Promise<string[]> {
    const key = nhom.toLowerCase();
    const cu = this.nhomCache.get(key);
    if (cu) return cu;

    let ds: string[] = [];
    try {
      const data = await this.nasCall({
        api: 'SYNO.Core.Group.Member',
        version: '1',
        method: 'list',
        group: nhom,
        ingroup: 'true',
      });
      ds = (data?.users ?? data?.items ?? [])
        .map((u: any) => this.chuanHoaTen(u?.name ?? u))
        .filter(Boolean);
      if (this.nhomCache.size < 2) {
        this.logger.log(
          `Dữ liệu thô nhóm [${nhom}]: ${JSON.stringify(data).slice(0, 800)}`,
        );
      }
    } catch (e: any) {
      this.logger.warn(
        `Không đọc được thành viên nhóm "${nhom}": ${e?.message ?? e}`,
      );
    }
    this.nhomCache.set(key, ds);
    return ds;
  }

  /**
   * Đổi các dòng ACL thành danh sách {user, loai}; nhóm được bung thành từng user.
   * Cấu trúc thật của NAS: { owner_name, owner_type: 'user'|'group'|..., permission: { read_data, write_data, ... }, ... }
   * [CẦN KIỂM CHỨNG] cách NAS đánh dấu quyền "Deny" (đang đoán: is_deny / is_allow=false / type='deny')
   */
  private async acl2Quyen(items: any[]): Promise<QuyenRow[]> {
    const rows = new Map<string, QuyenRow>();
    const diem = { DENY: 3, RW: 2, RO: 1 } as const;

    const them = (ten: string, loai: QuyenRow['loai']) => {
      if (!ten) return;
      const cu = rows.get(ten);
      if (!cu || diem[loai] > diem[cu.loai])
        rows.set(ten, { tenDangNhap: ten, loai });
    };

    for (const it of items) {
      const p = it?.permission ?? {};

      const isDeny =
        it?.is_deny === true ||
        it?.is_allow === false ||
        String(
          it?.type ?? it?.rule_type ?? it?.allow_deny ?? '',
        ).toLowerCase() === 'deny';

      const ghi = !!(p.write_data || p.is_writable);
      const doc = !!(p.read_data || p.is_readonly);

      const loai: QuyenRow['loai'] | null = isDeny
        ? 'DENY'
        : ghi
          ? 'RW'
          : doc
            ? 'RO'
            : null;
      if (!loai) continue;

      const ten = String(it?.owner_name ?? it?.name ?? '').trim();
      if (!ten) continue;

      const kieu = String(it?.owner_type ?? it?.type ?? '').toLowerCase();

      if (kieu === 'group') {
        // Bung nhóm thành từng user (tên nhóm bỏ phần DOMAIN\)
        for (const u of await this.nasThanhVienNhom(
          ten.split('\\').pop() as string,
        )) {
          them(u, loai);
        }
      } else if (kieu === 'user' || kieu === '') {
        them(this.chuanHoaTen(ten), loai);
      } else {
        // everyone, authenticated user... không gán cho từng user
        this.logger.warn(`Bỏ qua mục ACL loại "${kieu}": ${ten}`);
      }
    }
    return [...rows.values()];
  }

  /** Lưu một thư mục và quyền của nó */
  private async luuThuMuc(duongDan: string, ten: string, quyen: QuyenRow[]) {
    const thuMuc = await this.prisma.thuMucNas.upsert({
      where: { duongDan },
      update: { syncAt: new Date(), tenThuMuc: ten },
      create: { duongDan, tenThuMuc: ten },
    });

    await this.prisma.$transaction([
      this.prisma.thuMucNasUser.deleteMany({ where: { thuMucId: thuMuc.id } }),
      this.prisma.thuMucNasUser.createMany({
        data: quyen.map((q) => ({
          thuMucId: thuMuc.id,
          tenDangNhap: q.tenDangNhap,
          loai: q.loai,
        })),
        skipDuplicates: true,
      }),
    ]);
    return quyen.length;
  }

  /** Đồng bộ: gốc (NAS_ROOT) + các thư mục con tới NAS_DEPTH cấp */
  async sync() {
    const batDau = new Date();
    const root = this.nasRoot();
    const maxDepth = this.nasDepth();
    this.logCount = 0;
    this.nhomCache.clear();

    // Xác nhận backend đang đọc đúng cấu hình (không in mật khẩu)
    this.logger.log(
      `Đồng bộ NAS: url=${this.nasBaseUrl()} | user=${process.env.NAS_USER} | root=${root} | depth=${maxDepth}`,
    );

    let soThuMuc = 0;
    let soQuyen = 0;
    const loi: string[] = [];

    const xuLy = async (duongDan: string, ten: string, depth: number) => {
      try {
        const acl = await this.nasDocAcl(duongDan);
        soQuyen += await this.luuThuMuc(
          duongDan,
          ten,
          await this.acl2Quyen(acl),
        );
        soThuMuc++;
      } catch (e: any) {
        // Không lưu được quyền => thư mục này mặc định KHÔNG ai thấy (an toàn)
        loi.push(`${duongDan}: ${e?.message ?? e}`);
        this.logger.warn(`Bỏ qua ${duongDan}: ${e?.message ?? e}`);
        return;
      }

      if (depth >= maxDepth) return;
      for (const c of await this.nasListDirs(duongDan)) {
        await xuLy(c.path, c.name, depth + 1);
      }
    };

    await xuLy(root, root.split('/').pop() as string, 0);

    // Xoá các thư mục không còn trên NAS (dưới NAS_ROOT mà không được cập nhật lần này)
    const cu = await this.prisma.thuMucNas.findMany({
      where: {
        syncAt: { lt: batDau },
        OR: [{ duongDan: root }, { duongDan: { startsWith: `${root}/` } }],
      },
      select: { id: true },
    });
    if (cu.length) {
      const ids = cu.map((x) => x.id);
      await this.prisma.thuMucNasUser.deleteMany({
        where: { thuMucId: { in: ids } },
      });
      await this.prisma.thuMucNas.deleteMany({ where: { id: { in: ids } } });
    }

    return {
      message: 'Đồng bộ xong',
      soThuMuc,
      soQuyen,
      soLoi: loi.length,
      loi: loi.slice(0, 20),
    };
  }

  // ===================================================================
  // Kiểm tra quyền và duyệt thư mục theo user
  // ===================================================================

  private chuanHoaDuongDan(p: string): string {
    const full = (
      '/' +
      String(p ?? '')
        .replace(/\\/g, '/')
        .replace(/\/+/g, '/')
    ).replace(/\/{2,}/g, '/');
    const bo = full.length > 1 ? full.replace(/\/$/, '') : full;
    if (bo.split('/').includes('..'))
      throw new ForbiddenException('Đường dẫn không hợp lệ');
    return bo;
  }

  /** Nạp 1 lần: mọi thư mục đã đồng bộ + quyền của user này */
  private async taiNguCanh(tenDangNhap: string): Promise<NguCanh> {
    const [folders, grants] = await Promise.all([
      this.prisma.thuMucNas.findMany({ select: { id: true, duongDan: true } }),
      this.prisma.thuMucNasUser.findMany({
        where: { tenDangNhap: this.chuanHoaTen(tenDangNhap) },
      }),
    ]);
    const idTheoDuongDan = new Map<string, number>(
      folders.map((f): [string, number] => [f.duongDan as string, f.id]),
    );
    const quyenTheoId = new Map<number, string>(
      grants.map((g): [number, string] => [g.thuMucId, g.loai as string]),
    );
    const duongDanCoQuyen = folders
      .filter((f) => {
        const l = quyenTheoId.get(f.id);
        return l === 'RW' || l === 'RO';
      })
      .map((f) => f.duongDan as string);
    return { idTheoDuongDan, quyenTheoId, duongDanCoQuyen };
  }

  /**
   * Quyền của user với một đường dẫn: lấy thư mục đã đồng bộ SÂU NHẤT chứa nó
   * (thư mục sâu hơn đè thư mục cha), rồi xem user có dòng quyền ở đó không.
   * Không có dòng => không có quyền.
   */
  private quyenTaiDuongDan(p: string, nc: NguCanh): 'RW' | 'RO' | null {
    const parts = p.split('/').filter(Boolean);
    for (let i = parts.length; i >= 1; i--) {
      const prefix = '/' + parts.slice(0, i).join('/');
      const id = nc.idTheoDuongDan.get(prefix);
      if (id === undefined) continue;
      const l = nc.quyenTheoId.get(id);
      return l === 'RW' || l === 'RO' ? l : null;
    }
    return null;
  }

  /** Thư mục này là "đường đi" tới thư mục con mà user có quyền (để mở từ cha xuống) */
  private laDuongDiToiQuyen(p: string, nc: NguCanh): boolean {
    return nc.duongDanCoQuyen.some((x) => x.startsWith(`${p}/`));
  }

  /** Các thư mục user có quyền trực tiếp (bỏ DENY) */
  async layThuMuc(tenDangNhap: string) {
    const nc = await this.taiNguCanh(tenDangNhap);
    return nc.duongDanCoQuyen
      .map((duongDan) => ({
        duongDan,
        tenThuMuc: duongDan.split('/').pop(),
        quyen: this.quyenTaiDuongDan(duongDan, nc),
      }))
      .sort((a, b) => a.duongDan.localeCompare(b.duongDan));
  }

  /** Quyền của user với một đường dẫn (không ném lỗi): quyen = RW/RO/null, duongDi = chỉ là đường đi tới thư mục con có quyền */
  async quyenDuongDan(
    tenDangNhap: string,
    duongDan: string,
  ): Promise<{ quyen: 'RW' | 'RO' | null; duongDi: boolean }> {
    const path = this.chuanHoaDuongDan(duongDan);
    const nc = await this.taiNguCanh(tenDangNhap);
    const quyen = this.quyenTaiDuongDan(path, nc);
    return { quyen, duongDi: !quyen && this.laDuongDiToiQuyen(path, nc) };
  }

  /** Trong danh sách tên thư mục con của `cha`, chỉ giữ những thư mục user thấy được */
  async locThuMucCon(
    tenDangNhap: string,
    cha: string,
    tenCon: string[],
  ): Promise<{ ten: string; quyen: 'RW' | 'RO' | null }[]> {
    const base = this.chuanHoaDuongDan(cha);
    const nc = await this.taiNguCanh(tenDangNhap);

    return tenCon.flatMap((ten) => {
      const p = `${base === '/' ? '' : base}/${ten}`;
      const quyen = this.quyenTaiDuongDan(p, nc);
      if (!quyen && !this.laDuongDiToiQuyen(p, nc)) return [];
      return [{ ten, quyen }];
    });
  }

  /** Dùng cho mọi API mở/tạo/upload/tải: ném lỗi nếu không có quyền, trả về đường dẫn chuẩn */
  async kiemTraQuyen(
    tenDangNhap: string,
    duongDanYeuCau: string,
    canGhi = false,
  ): Promise<string> {
    const full = this.chuanHoaDuongDan(duongDanYeuCau);
    const nc = await this.taiNguCanh(tenDangNhap);
    const q = this.quyenTaiDuongDan(full, nc);

    if (!q) throw new ForbiddenException('Không có quyền truy cập thư mục này');
    if (canGhi && q !== 'RW')
      throw new ForbiddenException('Không có quyền ghi vào thư mục này');
    return full;
  }

  /**
   * Liệt kê nội dung một thư mục cho user.
   * - Có quyền: thấy file + thư mục con (ẩn thư mục con mà user không có quyền).
   * - Chỉ là đường đi tới thư mục có quyền: chỉ thấy các thư mục con dẫn tới đó.
   * Không truyền duongDan thì dùng NAS_ROOT.
   */
  async danhSach(tenDangNhap: string, duongDan?: string) {
    const path = this.chuanHoaDuongDan(duongDan || this.nasRoot());
    const nc = await this.taiNguCanh(tenDangNhap);

    const quyen = this.quyenTaiDuongDan(path, nc);
    const duongDi = !quyen && this.laDuongDiToiQuyen(path, nc);
    if (!quyen && !duongDi) {
      throw new ForbiddenException('Không có quyền truy cập thư mục này');
    }

    const data = await this.nasCall({
      api: 'SYNO.FileStation.List',
      version: '2',
      method: 'list',
      folder_path: path,
      additional: 'size,time',
      sort_by: 'name',
      offset: '0',
      limit: '1000',
    });

    const ketQua: any[] = [];
    for (const f of data?.files ?? []) {
      const laThuMuc = !!f.isdir;
      const p = String(f.path);

      if (duongDi) {
        // Chỉ hiện thư mục dẫn tới nơi có quyền
        if (!laThuMuc) continue;
        if (!this.quyenTaiDuongDan(p, nc) && !this.laDuongDiToiQuyen(p, nc))
          continue;
      } else if (laThuMuc) {
        // Có quyền ở cha nhưng thư mục con có ACL riêng loại user ra thì ẩn
        if (!this.quyenTaiDuongDan(p, nc) && !this.laDuongDiToiQuyen(p, nc))
          continue;
      }

      ketQua.push({
        ten: f.name,
        duongDan: p,
        laThuMuc,
        quyen: this.quyenTaiDuongDan(p, nc),
        dungLuong: f.additional?.size ?? null,
        ngaySua: f.additional?.time?.mtime ?? null,
      });
    }

    return { duongDan: path, quyen, items: ketQua };
  }
}
