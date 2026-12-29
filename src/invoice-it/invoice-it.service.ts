import { tinhQuyenUser } from '../config/quyen';
import { layPhamViBoPhan } from '../phanquyen/quyen-bo-phan';

import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { XMLParser } from 'fast-xml-parser';

@Injectable()
export class InvoiceItService {
  prisma = new PrismaClient();

  // Người dùng phải thuộc bộ phận (bảng khoiBpUser), giống module số hoá
  private async assertBoPhan(userId: number, boPhanId?: number | null) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new UnauthorizedException('Không xác định được người dùng');
    }
    if ((await layPhamViBoPhan(uid)).quanLyTatCa) return;
    const ok = boPhanId
      ? await this.prisma.khoiBpUser.count({ where: { userId: uid, boPhanId } })
      : 0;
    if (!ok) throw new ForbiddenException('Bạn không có quyền với bộ phận này');
  }

  // Lấy thông tin người dùng từ DB (không tin dữ liệu FE gửi)
  private async layNguoiDung(userId: number) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new UnauthorizedException('Không xác định được người dùng');
    }
    const u = await this.prisma.users.findUnique({
      where: { userId: uid },
      select: { userName: true, fullName: true },
    });
    if (!u) throw new UnauthorizedException('Không tìm thấy người dùng');
    return {
      userName: String(u.userName ?? '').trim(),
      fullName: String(u.fullName ?? '').trim(),
    };
  }

  private docXmlHoaDon(buffer: Buffer) {
    const parser = new XMLParser({
      ignoreAttributes: true,
      parseTagValue: false, // giữ mọi giá trị là chuỗi (số hoá đơn "0000123" không mất số 0)
      trimValues: true,
      processEntities: false,
    });

    let r: any;
    try {
      r = parser.parse(buffer.toString('utf8'));
    } catch {
      throw new BadRequestException('File không phải XML hợp lệ');
    }

    // Có hoá đơn nằm trong lớp bọc TDiep/DLieu
    const hd = r?.HDon ?? r?.TDiep?.DLieu?.HDon;
    const dl = hd?.DLHDon;
    if (!dl)
      throw new BadRequestException(
        'Không phải XML hoá đơn (thiếu HDon/DLHDon)',
      );

    const tt = dl.TTChung ?? {};
    const nb = dl.NDHDon?.NBan ?? {};
    const tToan = dl.NDHDon?.TToan ?? {};
    const hhRaw = dl.NDHDon?.DSHHDVu?.HHDVu;
    const hhList: any[] = hhRaw ? (Array.isArray(hhRaw) ? hhRaw : [hhRaw]) : [];

    const s = (v: any, max = 255) => {
      const t = v == null || typeof v === 'object' ? '' : String(v).trim();
      return t ? t.slice(0, max) : null;
    };
    const n = (v: any): string | null => {
      const t = s(v);
      if (!t) return null;
      const x = Number(t.replace(/,/g, ''));
      return Number.isFinite(x) ? String(x) : null;
    };

    const soHd = s(tt.SHDon, 50);
    if (!soHd) throw new BadRequestException('Thiếu số hoá đơn (SHDon)');

    let ngayHd: Date | null = null;
    const nl = s(tt.NLap, 10);
    if (nl) {
      // Cột chỉ có ngày (@db.Date) lưu theo UTC: dùng +07:00 sẽ bị lùi 1 ngày
      const d = new Date(`${nl}T00:00:00.000Z`);
      if (Number.isNaN(d.getTime()))
        throw new BadRequestException(`Ngày lập không hợp lệ: ${nl}`);
      ngayHd = d;
    }

    return {
      soHd,
      kyHieu: s(tt.KHHDon, 50),
      ngayHd,
      tenNcc: s(nb.Ten, 500),
      mst: s(nb.MST, 30),
      diaChi: s(nb.DChi, 500),
      sdt: s(nb.SDThoai, 50),
      email: s(nb.DCTDTu, 200),
      stk: s(nb.STKNHang, 50),
      nganHang: s(nb.TNHang, 200),
      tongTienChuaThue: n(tToan.TgTCThue),
      tienThue: n(tToan.TgTThue),
      tongTien: n(tToan.TgTTTBSo),
      tienBangChu: s(tToan.TgTTTBChu, 500),
      hang: hhList.map((h, i) => ({
        stt: Number.isInteger(Number(h.STT)) ? Number(h.STT) : i + 1,
        ten: s(h.THHDVu, 500),
        donVi: s(h.DVTinh, 50),
        soLuong: n(h.SLuong),
        donGia: n(h.DGia),
        thanhTien: n(h.ThTien),
        thueSuat: s(h.TSuat, 20),
      })),
    };
  }

  // Cùng NCC + ký hiệu + số hoá đơn đã nhập (ở bất kỳ phiếu nào)
  private timHoaDonTrung(hd: {
    soHd: string;
    kyHieu: string | null;
    mst: string | null;
  }) {
    return this.prisma.soHoaHoaDon.findFirst({
      where: { soHd: hd.soHd, kyHieu: hd.kyHieu, mst: hd.mst },
      select: { id: true, dataSoHoaId: true },
    });
  }

  // ----- CÁC HOÁ ĐƠN XML CỦA MỘT PHIẾU ĐỀ XUẤT ----- //
  async getXmlSoHoa(dataSoHoaId: number, userId: number) {
    const phieu = await this.prisma.dataSoHoa.findUnique({
      where: { id: dataSoHoaId },
      select: { boPhanId: true },
    });
    if (!phieu) throw new BadRequestException('Phiếu đề xuất không tồn tại');

    // Ai xem được phiếu thì xem được hoá đơn (giống getAllSoHoa)
    const pv = await layPhamViBoPhan(userId);
    if (
      !pv.xemTatCa &&
      !(phieu.boPhanId && pv.boPhanThay.includes(Number(phieu.boPhanId)))
    ) {
      throw new ForbiddenException('Bạn không có quyền với bộ phận này');
    }

    const content = await this.prisma.soHoaHoaDon.findMany({
      where: { dataSoHoaId },
      select: {
        id: true,
        soHd: true,
        kyHieu: true,
        tenNcc: true,
        mst: true,
        tongTien: true,
        ptThanhToan: true,
        stk: true,
        nganHang: true,
        tenFile: true, // null là khoản nhập tay
        ngayHd: true,
        soHoaHoaDonHang: {
          select: { ten: true },
          orderBy: { id: 'asc' },
          take: 1,
        },
      },
      orderBy: { id: 'asc' },
    });
    return { message: 'Thành công', content };
  }

  // ----- BÁO CÁO CHI PHÍ: hoá đơn XML của các phiếu đề xuất ----- //
  async getBaoCaoChiPhi(userId: number) {
    // Chỉ các bộ phận người dùng được xem (giống getAllSoHoa)
    const pv = await layPhamViBoPhan(userId);
    const trongPhamVi = pv.xemTatCa
      ? {}
      : { dataSoHoa: { boPhanId: { in: pv.boPhanThay } } };
    // Khoản nhập tay (tenFile = null) có nội dung chi riêng
    const noiDungTay = await this.prisma.soHoaHoaDonHang.findMany({
      where: { soHoaHoaDon: { ...trongPhamVi, tenFile: null } },
      select: { hoaDonId: true, ten: true },
    });
    const noiDungChi = new Map(noiDungTay.map((x) => [x.hoaDonId, x.ten]));

    const rows = await this.prisma.soHoaHoaDon.findMany({
      where: trongPhamVi,
      select: {
        id: true,
        soHd: true,
        kyHieu: true,
        ngayHd: true,
        tenNcc: true,
        mst: true,
        tongTienChuaThue: true,
        tienThue: true,
        tongTien: true,
        ptThanhToan: true,
        tenFile: true,
        dataSoHoaId: true,
        dataSoHoa: {
          select: {
            noiDung: true,
            boPhan: { select: { id: true, name: true } },
            dmMaPhi: { select: { maPhi: true, name: true } },
          },
        },
      },
      orderBy: [{ ngayHd: 'desc' }, { id: 'desc' }],
    });

    const content = rows.map(({ dataSoHoa: p, tenFile, ...r }) => ({
      ...r,
      nguon: tenFile ? 'XML' : 'Nhập tay',
      ngayHd: r.ngayHd ? r.ngayHd.toISOString().slice(0, 10) : '',
      tongTienChuaThue:
        r.tongTienChuaThue == null ? null : Number(r.tongTienChuaThue),
      tienThue: Number(r.tienThue ?? 0),
      tongTien: Number(r.tongTien ?? 0),
      noiDung: noiDungChi.get(r.id) || p.noiDung || '',
      boPhanId: p.boPhan?.id ?? null,
      boPhan: p.boPhan?.name ?? '',
      maPhiSo: p.dmMaPhi?.maPhi ?? null,
      maPhi: [p.dmMaPhi?.maPhi, p.dmMaPhi?.name].filter(Boolean).join(' - '),
    }));
    return { message: 'Thành công', content };
  }

  // ----- ĐỊNH MỨC CHI PHÍ THEO NĂM, TỪNG BỘ PHẬN + MÃ PHÍ ----- //
  // Quyền riêng để nhập định mức; người quản lý mọi bộ phận cũng sửa được
  private async duocSuaDinhMuc(userId: number, quanLyTatCa: boolean) {
    if (quanLyTatCa) return true;
    const quyen = await tinhQuyenUser(userId);
    return quyen.some(
      (c) => c.trim().toUpperCase() === 'DINH_MUC_CHI_PHI_EDIT',
    );
  }

  private kiemTraNam(v: any): number {
    const nam = Number(v);
    if (!Number.isInteger(nam) || nam < 2000 || nam > 2100) {
      throw new BadRequestException('Năm không hợp lệ');
    }
    return nam;
  }

  // Trả định mức của từng bộ phận người dùng được xem; FE cộng lại theo mã phí
  async getDinhMucChiPhi(namGui: any, userId: number) {
    const nam = this.kiemTraNam(namGui);
    const pv = await layPhamViBoPhan(userId);
    // boPhanId = 0 là định mức cũ chưa gắn bộ phận, không tính
    const trongPhamVi = {
      boPhanId: pv.xemTatCa ? { gt: 0 } : { in: pv.boPhanThay },
    };
    const [duocSua, dsMaPhi, dinhMuc, namDaNhap] = await Promise.all([
      this.duocSuaDinhMuc(userId, pv.quanLyTatCa),
      this.prisma.dmMaPhi.findMany({
        where: { maPhi: { not: null } },
        select: { maPhi: true, name: true, status: true },
        orderBy: { maPhi: 'asc' },
      }),
      this.prisma.dinhMucChiPhi.findMany({ where: { nam, ...trongPhamVi } }),
      this.prisma.dinhMucChiPhi.findMany({
        where: trongPhamVi,
        distinct: ['nam'],
        select: { nam: true },
      }),
    ]);
    // Bộ phận đang dùng, hoặc đã ngưng nhưng năm này có định mức
    const boPhan = await this.prisma.boPhan.findMany({
      where: {
        ...(pv.xemTatCa ? {} : { id: { in: pv.boPhanThay } }),
        OR: [
          { status: true },
          { id: { in: [...new Set(dinhMuc.map((d) => d.boPhanId))] } },
        ],
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    return {
      message: 'Thành công',
      content: {
        duocSua,
        cacNam: namDaNhap.map((x) => x.nam), // các năm đã có định mức
        boPhan: boPhan.map((b) => ({ id: b.id, name: b.name ?? '' })),
        ds: dsMaPhi.map((m) => ({
          maPhi: m.maPhi!,
          name: m.name ?? '',
          status: !!m.status,
        })),
        dinhMuc: dinhMuc.map((d) => ({
          boPhanId: d.boPhanId,
          maPhi: d.maPhi,
          soTien: Number(d.soTien),
        })),
      },
    };
  }

  // body: { nam, boPhanId, ds: [{ maPhi, soTien }] }; soTien = 0 là bỏ định mức
  async luuDinhMucChiPhi(body: any, userId: number) {
    const nam = this.kiemTraNam(body?.nam);
    const pv = await layPhamViBoPhan(userId);
    if (!(await this.duocSuaDinhMuc(userId, pv.quanLyTatCa))) {
      throw new ForbiddenException('Bạn không có quyền sửa định mức');
    }
    const boPhanId = Number(body?.boPhanId);
    if (!Number.isInteger(boPhanId) || boPhanId <= 0) {
      throw new BadRequestException('Chưa chọn bộ phận');
    }
    // Chỉ nhập được cho bộ phận mình được xem
    if (!pv.xemTatCa && !pv.boPhanThay.includes(boPhanId)) {
      throw new ForbiddenException('Bạn không có quyền với bộ phận này');
    }
    const boPhan = await this.prisma.boPhan.findUnique({
      where: { id: boPhanId },
      select: { name: true },
    });
    if (!boPhan) throw new BadRequestException('Bộ phận không tồn tại');

    const ds: { maPhi: number; soTien: number }[] = (
      Array.isArray(body?.ds) ? body.ds : []
    ).map((x: any) => ({ maPhi: Number(x?.maPhi), soTien: Number(x?.soTien) }));
    if (
      !ds.length ||
      ds.some(
        (x) =>
          !Number.isInteger(x.maPhi) ||
          !Number.isFinite(x.soTien) ||
          x.soTien < 0 ||
          x.soTien > 1e15,
      )
    ) {
      throw new BadRequestException('Định mức không hợp lệ');
    }
    const maPhis = [...new Set(ds.map((x) => x.maPhi))];
    const co = await this.prisma.dmMaPhi.count({
      where: { maPhi: { in: maPhis } },
    });
    if (co !== maPhis.length) {
      throw new BadRequestException('Có mã phí không tồn tại');
    }
    const nguoi = await this.layNguoiDung(userId);

    await this.prisma.$transaction(async (tx) => {
      const cu = await tx.dinhMucChiPhi.findMany({
        where: { boPhanId, nam, maPhi: { in: maPhis } },
        select: { maPhi: true, soTien: true },
      });
      for (const { maPhi, soTien } of ds) {
        if (soTien === 0) {
          await tx.dinhMucChiPhi.deleteMany({
            where: { boPhanId, maPhi, nam },
          });
        } else {
          await tx.dinhMucChiPhi.upsert({
            where: { boPhanId_maPhi_nam: { boPhanId, maPhi, nam } },
            create: { boPhanId, maPhi, nam, soTien },
            update: { soTien, modifiedDate: new Date() },
          });
        }
      }
      await tx.history.create({
        data: {
          userEdit: nguoi.fullName || nguoi.userName,
          module: 'BÁO CÁO CHI PHÍ',
          action: 'SỬA ĐỊNH MỨC',
          recordId: String(nam),
          description: `Sửa định mức chi phí năm ${nam} của bộ phận ${boPhan.name ?? boPhanId}: ${maPhis.length} mã phí`,
          oldData: cu.map((x) => ({
            maPhi: x.maPhi,
            soTien: Number(x.soTien),
          })),
          newData: ds,
        },
      });
    });
    return { message: 'Đã lưu định mức' };
  }

  // ----- XOÁ HOÁ ĐƠN XML KHỎI PHIẾU ĐỀ XUẤT ----- //
  async xoaXmlSoHoa(body: any, userId: number) {
    const dataSoHoaId = Number(body?.dataSoHoaId);
    const ids: number[] = Array.isArray(body?.ids) ? body.ids.map(Number) : [];
    if (!Number.isInteger(dataSoHoaId) || dataSoHoaId <= 0) {
      throw new BadRequestException('Thiếu phiếu đề xuất');
    }
    if (!ids.length || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
      throw new BadRequestException('Hoá đơn cần xoá không hợp lệ');
    }

    const phieu = await this.prisma.dataSoHoa.findUnique({
      where: { id: dataSoHoaId },
      select: { boPhanId: true },
    });
    if (!phieu) throw new BadRequestException('Phiếu đề xuất không tồn tại');
    await this.assertBoPhan(userId, phieu.boPhanId);
    const nguoi = await this.layNguoiDung(userId);

    const content = await this.prisma.$transaction(async (tx) => {
      // Chỉ xoá hoá đơn thuộc đúng phiếu này
      const where = { id: { in: ids }, dataSoHoaId };
      const cu = await tx.soHoaHoaDon.findMany({ where });
      if (!cu.length) return { daXoa: 0 };

      // Dòng hàng của hoá đơn tự xoá theo (onDelete: Cascade)
      await tx.soHoaHoaDon.deleteMany({ where });
      for (const hd of cu) {
        await tx.history.create({
          data: {
            userEdit: nguoi.fullName || nguoi.userName,
            module: 'SỐ HOÁ',
            action: hd.tenFile ? 'XOÁ HOÁ ĐƠN XML' : 'XOÁ CHI PHÍ NHẬP TAY',
            recordId: String(dataSoHoaId),
            description: hd.tenFile
              ? `Xoá hoá đơn ${hd.kyHieu ?? ''} ${hd.soHd} (${hd.tenFile}) khỏi phiếu đề xuất`
              : `Xoá khoản chi nhập tay ${hd.soHd} khỏi phiếu đề xuất`,
            oldData: {
              soHd: hd.soHd,
              kyHieu: hd.kyHieu,
              mst: hd.mst,
              tongTien: hd.tongTien?.toString() ?? null,
            },
          },
        });
      }
      return { daXoa: cu.length };
    });
    return { message: 'Thành công', content };
  }

  // ----- KIỂM TRA TRƯỚC CÁC FILE XML (chỉ đọc, không lưu gì) ----- //
  // Kết quả trả về theo đúng thứ tự file gửi lên
  async kiemTraXmlSoHoa(files: Express.Multer.File[]) {
    if (!files?.length) throw new BadRequestException('Chưa chọn file XML');

    const content: {
      status: 'moi' | 'daNhap' | 'loi';
      phieuId?: number;
      hoaDonId?: number;
      message?: string;
    }[] = [];

    for (const f of files) {
      let hd: ReturnType<InvoiceItService['docXmlHoaDon']>;
      try {
        hd = this.docXmlHoaDon(f.buffer);
      } catch (e: any) {
        content.push({
          status: 'loi',
          message: String(e?.message ?? 'Không đọc được XML'),
        });
        continue;
      }
      const trung = await this.timHoaDonTrung(hd);
      content.push(
        trung
          ? {
              status: 'daNhap',
              phieuId: trung.dataSoHoaId,
              hoaDonId: trung.id,
            }
          : { status: 'moi' },
      );
    }

    return { message: 'Thành công', content };
  }

  // ----- THÊM NHIỀU HOÁ ĐƠN XML VÀO MỘT PHIẾU ĐỀ XUẤT CÓ SẴN ----- //
  // Một phiếu đề xuất có nhiều hoá đơn: mỗi file XML = 1 dòng soHoaHoaDon của phiếu đó
  async importXmlSoHoa(
    files: Express.Multer.File[],
    body: any,
    userId: number,
  ) {
    if (!files?.length) throw new BadRequestException('Chưa chọn file XML');
    if (files.length > 50)
      throw new BadRequestException('Tối đa 50 file mỗi lần');

    const dataSoHoaId = Number(body.dataSoHoaId);
    if (!Number.isInteger(dataSoHoaId) || dataSoHoaId <= 0) {
      throw new BadRequestException('Thiếu phiếu đề xuất');
    }

    const phieu = await this.prisma.dataSoHoa.findUnique({
      where: { id: dataSoHoaId },
      select: { dmLoaiVbId: true, boPhan: { select: { id: true } } },
    });
    if (!phieu) throw new BadRequestException('Phiếu đề xuất không tồn tại');
    if (Number(phieu.dmLoaiVbId) !== 3) {
      throw new BadRequestException('Chỉ phiếu đề xuất mới có hoá đơn XML');
    }
    // Người dùng phải thuộc bộ phận của phiếu
    await this.assertBoPhan(userId, phieu.boPhan?.id);

    const ptThanhToan = ['tm', 'ck'].includes(String(body.ptThanhToan))
      ? String(body.ptThanhToan)
      : null;
    const nguoi = await this.layNguoiDung(userId);

    const ketQua: {
      file: string;
      status: 'ok' | 'trung' | 'loi';
      message: string;
    }[] = [];

    for (const f of files) {
      const tenFile = Buffer.from(f.originalname, 'latin1').toString('utf8');
      try {
        if (!/\.xml$/i.test(tenFile))
          throw new BadRequestException('Không phải file .xml');
        const hd = this.docXmlHoaDon(f.buffer);

        // Cùng NCC + ký hiệu + số hoá đơn đã nhập (ở phiếu này hoặc phiếu khác) thì bỏ qua
        const trung = await this.timHoaDonTrung(hd);
        if (trung) {
          ketQua.push({
            file: tenFile,
            status: 'trung',
            message: `Hoá đơn ${hd.kyHieu ?? ''} ${hd.soHd} đã nhập ở phiếu #${trung.dataSoHoaId}`,
          });
          continue;
        }

        await this.prisma.$transaction(async (tx) => {
          const { hang, ...head } = hd;
          const hoaDon = await tx.soHoaHoaDon.create({
            data: {
              ...head,
              dataSoHoaId,
              ptThanhToan,
              tenFile: tenFile.slice(0, 255),
            },
            select: { id: true },
          });
          if (hang.length) {
            await tx.soHoaHoaDonHang.createMany({
              data: hang.map((h) => ({ ...h, hoaDonId: hoaDon.id })),
            });
          }

          await tx.history.create({
            data: {
              userEdit: nguoi.fullName || nguoi.userName,
              module: 'SỐ HOÁ',
              action: 'THÊM HOÁ ĐƠN XML',
              recordId: String(dataSoHoaId),
              description: `Thêm hoá đơn ${hd.kyHieu ?? ''} ${hd.soHd} (${tenFile}) vào phiếu đề xuất`,
              newData: {
                soHd: hd.soHd,
                kyHieu: hd.kyHieu,
                mst: hd.mst,
                tongTien: hd.tongTien,
              },
            },
          });
        });

        ketQua.push({
          file: tenFile,
          status: 'ok',
          message: 'Đã thêm hoá đơn',
        });
      } catch (e: any) {
        // P2002 = trùng khoá unique (hai người nhập cùng lúc)
        const message =
          e?.code === 'P2002'
            ? 'Hoá đơn này đã được nhập'
            : e?.response?.message ?? e?.message ?? 'Lỗi không xác định';
        ketQua.push({
          file: tenFile,
          status: e?.code === 'P2002' ? 'trung' : 'loi',
          message: Array.isArray(message)
            ? message.join(', ')
            : String(message),
        });
      }
    }

    return {
      message: 'Hoàn tất',
      content: {
        tong: ketQua.length,
        thanhCong: ketQua.filter((x) => x.status === 'ok').length,
        trung: ketQua.filter((x) => x.status === 'trung').length,
        loi: ketQua.filter((x) => x.status === 'loi').length,
        ketQua,
      },
    };
  }

  // ----- LẤY THÔNG TIN HÓA ĐƠN ----- //
  async getDataXml() {
    const content = await this.prisma.invoiceIt.findMany({
      include: {
        invoiceItDetails: true,
      },
      orderBy: {
        ngayHd: 'desc',
      },
    });
    return { message: 'Thành công', content, date: new Date() };
  }

  // ----- IMPORT XML ----- //
  async importXml(body: any) {
    try {
      return this.prisma.$transaction(async (tx) => {
        const checkInv = await tx.invoiceIt.findFirst({
          where: {
            AND: [{ soHd: parseInt(body.soHd) }, { kyHieuHd: body.kyHieuHd }],
          },
        });

        if (checkInv) {
          throw new HttpException(
            {
              status: HttpStatus.BAD_REQUEST,
              message: `Hóa đơn số ${body.soHd} (${body.kyHieuHd}) đã tồn tại trong hệ thống.`,
            },
            HttpStatus.BAD_REQUEST,
          );
        }

        const data = await this.prisma.invoiceIt.create({
          data: {
            soHd: parseInt(body.soHd),
            kyHieuHd: body.kyHieuHd,
            ngayHd: body.ngayHd, // Là string như định nghĩa
            loaiHinh: body.loaiHinh,
            noiDung: body.noiDung || '',
            tienThue: parseInt(body.tienThue),
            tongTien: parseInt(body.tongTien),
            ptThanhToan: body.ptThanhToan || '',
            mst: body.mst,
            tenNcc: body.tenNcc,
            diaChi: body.diaChi,
            soDt: body.soDt,
            email: body.email,
            stk: body.stk,
            caNhan: body.tenNcc,
            nganHang: body.nganHang,
            webSite: body.webSite,
            createDate: new Date(),
            userId: body.userId || null,
            soTienBangChu: body.soTienBangChu,
            status: true,
          },
        });

        if (Array.isArray(body.danhSachHang) && body.danhSachHang.length > 0) {
          await tx.invoiceItDetails.createMany({
            data: body.danhSachHang.map((item) => {
              const tienThueItem = item.TSuat
                ? Math.round(
                    (parseInt(item.ThTien || '0') * parseFloat(item.TSuat)) /
                      100,
                  )
                : parseInt(item.tienThue || '0') || 0;
              return {
                invoiceItId: data.id,
                danhSachHang: item.THHDVu,
                dvt: item.DVTinh || '',
                sl: parseInt(item.SLuong),
                donGia: parseInt(item.DGia),
                thanhTienTruocVat: parseInt(item.ThTien),
                loaiThue: item.TSuat || '',
                tienThueDongHang: tienThueItem || 0,
                thanhTien: parseInt(body.thanhTien || '0'),
                tongTien: parseInt(body.tongTien || '0'),
                createDate: new Date(),
                userId: body.userId || null,
                status: true,
              };
            }),
          });
        }
        return { message: 'Thành công', data, date: new Date() };
      });
    } catch (error) {}
  }

  // ----- CREATEINV ----- //
  async createInv(body: any) {
    const checkSoHd = await this.prisma.invoiceIt.findFirst({
      where: {
        AND: [{ soHd: parseInt(body.soHd) }, { kyHieuHd: body.kyHieuHd }],
      },
    });

    if (checkSoHd) {
      throw new HttpException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: 'Số hóa đơn theo ký hiệu này đã tồn tại',
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const tongTien = Array.isArray(body.item)
      ? body.item.reduce((sum, item) => {
          const sl = parseInt(item.sl) || 0;
          const donGia = parseFloat(item.donGia) || 0;
          const tyGia = parseFloat(item.tyGia) || 1;
          return sum + sl * donGia * tyGia;
        }, 0)
      : 0;

    const data = await this.prisma.invoiceIt.create({
      data: {
        soHd: parseInt(body.soHd),
        kyHieuHd: body.kyHieuHd,
        ngayHd: body.ngayHd,
        tenNcc: body.tenNcc,
        diaChi: body.diaChi,
        noiDung: body.noiDung,
        tongTien: tongTien,
        loaiHinh: body.loaiHinh,
        ptThanhToan: body.hinhThuc || '',
        tienThue: body.tienThue || 0,
        tyGia: body.tyGia || 1,
        createDate: new Date(),
        stk: body.stk || null,
        caNhan: body.caNhan || null,
        nganHang: body.nganHang || null,
        userId: body.userId || null,
        mst: body.mst || null,
        soTienBangChu: body.soTienBangChu || null,
        status: true,
      },
    });

    // 4️⃣ Tạo chi tiết hóa đơn
    if (Array.isArray(body.item) && body.item.length > 0) {
      await this.prisma.invoiceItDetails.createMany({
        data: body.item.map((item) => {
          const sl = parseInt(item.sl) || 0;
          const donGia = parseFloat(item.donGia) || 0;
          const tyGia = parseFloat(item.tyGia) || 1;

          const thanhTienTruocVat = sl * donGia;

          return {
            invoiceItId: data.id,
            danhSachHang: item.danhSachHang, // ✅ khớp FE
            dvt: item.dvt || '',
            sl,
            donGia,
            thanhTienTruocVat,
            loaiThue: `${item.loaiThue}%` || 'KCT',
            tienThueDongHang: item.tienThueDongHang || 0,
            thanhTien: 0, // ✅ nếu chưa có thuế
            tongTien: tongTien,
            userId: item.userId || null,
            createDate: new Date(),
            status: true,
          };
        }),
      });
    }
    return { message: 'Thành công', data, date: new Date() };
  }

  // ----- USER DELETE INVOICE ----- //
  async removeInv(id: number) {
    return this.prisma.$transaction(async (tx) => {
      const checkInv = await tx.invoiceIt.findFirst({
        where: {
          id: Number(id),
        },
        include: {
          invoiceItDetails: true,
        },
      });

      if (!checkInv) {
        throw new HttpException(
          {
            status: HttpStatus.BAD_REQUEST,
            message: 'Số hóa đơn này không tồn tại',
          },
          HttpStatus.BAD_REQUEST,
        );
      }

      const modifiedDate = new Date();

      const removeInv = await tx.invoiceIt.update({
        where: {
          id: Number(id),
        },
        data: {
          status: false,
          modifiedDate,
        },
      });

      const detailResult = await tx.invoiceItDetails.updateMany({
        where: {
          invoiceItId: checkInv.id,
        },
        data: {
          status: false,
          modifiedDate,
        },
      });

      return {
        message: 'Xóa thành công',
        removeInv,
        date: new Date(),
      };
    });
  }

  // ----- ADMIN DELETE INVOICE ----- //

  // ----- EDIT INV ----- //
  async editInv(body: any) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      let tongTienHang = 0;
      let tongTienThue = 0;

      // 1️⃣ TÍNH TIỀN HEADER
      if (Array.isArray(body.item)) {
        for (const item of body.item) {
          const sl = Number(item.sl) || 0;
          const donGia = Number(item.donGia) || 0;
          const ttTruocVat = sl * donGia;

          const vat = parseFloat(item.loaiThue) || 0;
          const tienThueDongHang = (ttTruocVat * vat) / 100;

          tongTienHang += ttTruocVat;
          tongTienThue += tienThueDongHang;
        }
      }

      const tongTienHeader = tongTienHang + tongTienThue;
      const tienThueHeader = tongTienThue;

      // 2️⃣ UPDATE HEADER
      const editInv = await tx.invoiceIt.update({
        where: {
          soHd_kyHieuHd: {
            soHd: Number(body.soHd),
            kyHieuHd: body.kyHieuHd,
          },
        },
        data: {
          soHd: Number(body.soHd),
          kyHieuHd: body.kyHieuHd,
          ngayHd: body.ngayHd,
          tenNcc: body.tenNcc,
          diaChi: body.diaChi,
          noiDung: body.noiDung,
          tienThue: tienThueHeader,
          tongTien: tongTienHeader,
          loaiHinh: body.loaiHinh,
          ptThanhToan: body.hinhThuc || '',
          modifiedDate: now,
          stk: body.stk || null,
          caNhan: body.caNhan || null,
          nganHang: body.nganHang || null,
          userId: body.userId || null,
          mst: body.mst || null,
          status: true,
        },
      });

      // 3️⃣ LẤY DETAIL CŨ (CHỈ CỦA HÓA ĐƠN NÀY)
      const oldDetails = await tx.invoiceItDetails.findMany({
        where: { invoiceItId: editInv.id, status: true },
        select: { id: true },
      });

      const oldIds = oldDetails.map((d) => d.id);
      const newIds: number[] = [];

      // 4️⃣ UPDATE / CREATE DETAIL (CHỈ TRÊN HÓA ĐƠN NÀY)
      if (Array.isArray(body.item)) {
        for (const item of body.item) {
          const sl = Number(item.sl) || 0;
          const donGia = Number(item.donGia) || 0;
          const ttTruocVat = sl * donGia;

          const vat = parseFloat(item.loaiThue) || 0;
          const tienThueDongHang = (ttTruocVat * vat) / 100;
          const tongTienDongHang = ttTruocVat + tienThueDongHang;

          const commonData = {
            danhSachHang: item.danhSachHang,
            dvt: item.dvt || '',
            sl,
            donGia,
            loaiThue: item.loaiThue,
            thanhTienTruocVat: ttTruocVat,
            tienThueDongHang,
            thanhTien: 0,
            tongTien: tongTienDongHang,
            status: true,
            userId: body.userId || null,
          };

          if (item.id) {
            const id = Number(item.id);
            newIds.push(id);

            await tx.invoiceItDetails.update({
              where: { id },
              data: {
                ...commonData,
                createDate: now,
              },
            });
          } else {
            const created = await tx.invoiceItDetails.create({
              data: {
                invoiceItId: editInv.id,
                ...commonData,
                modifiedDate: now,
              },
            });

            newIds.push(created.id);
          }
        }
      }

      // 5️⃣ SOFT DELETE DETAIL BỊ XÓA (CHỈ CỦA HÓA ĐƠN NÀY)
      const deletedIds = oldIds.filter((id) => !newIds.includes(id));

      if (deletedIds.length > 0) {
        await tx.invoiceItDetails.updateMany({
          where: {
            id: { in: deletedIds },
            invoiceItId: editInv.id,
          },
          data: { status: false, modifiedDate: now },
        });
      }

      return {
        message: 'Thành công',
        editInv,
        date: now,
      };
    });
  }

  // ----- UPLOAD FILE SCAN ----- //
  async uploadScan(id: number, fileName: string) {
    return this.prisma.invoiceIt.update({
      where: { id: Number(id) },
      data: {
        file: fileName,
        modifiedDate: new Date(),
      },
    });
  }

  async tenFileScan(id: number): Promise<string> {
    const hd = await this.prisma.invoiceIt.findUnique({
      where: { id },
      select: { file: true },
    });
    if (!hd?.file) throw new BadRequestException('Hoá đơn chưa có file scan');
    return hd.file;
  }
}
