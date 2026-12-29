import { prismaQuyen, tinhQuyenUser } from '../config/quyen';

export const MA_XEM_TAT_CA_BP = 'SO_HOA_XEM_TAT_CA_BP';
export const MA_QUAN_LY_TAT_CA_BP = 'SO_HOA_QUAN_LY_TAT_CA_BP';

export type PhamViBoPhan = {
  xemTatCa: boolean;
  quanLyTatCa: boolean;
  boPhanGan: number[];
  boPhanXem: number[];
  // Hợp của boPhanGan và boPhanXem: các bộ phận user được THẤY
  boPhanThay: number[];
};

// Cùng cách chuẩn hoá mã quyền với QuyenGuard (chữ hoa, ký tự lạ thành "_")
const chuanHoa = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toUpperCase()
    .replace(/[.\-:/\s]+/g, '_');

const duyNhat = (ds: unknown[]): number[] => [
  ...new Set(
    ds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0),
  ),
];

// Bộ phận được gán cho user (xem + sửa)
async function layBoPhanGan(userId: number): Promise<number[]> {
  const rows = await prismaQuyen.khoiBpUser.findMany({
    where: { userId, boPhanId: { not: null } },
    select: { boPhanId: true },
  });
  return duyNhat(rows.map((r) => r.boPhanId));
}

// Phạm vi chỉ xem được gán riêng cho user: từng bộ phận + toàn bộ bộ phận của mỗi khối được gán
async function layBoPhanXemRieng(userId: number): Promise<number[]> {
  const rows = await prismaQuyen.userPhamViXem.findMany({
    where: { userId },
    select: { maKhoi: true, boPhanId: true },
  });

  const khoi = [
    ...new Set(rows.map((r) => r.maKhoi).filter((k): k is string => !!k)),
  ];

  // Các bộ phận của khối lấy từ khoiBpUser: bộ phận mới thêm vào khối tự được thấy
  const theoKhoi = khoi.length
    ? await prismaQuyen.khoiBpUser.findMany({
        where: { maKhoi: { in: khoi }, boPhanId: { not: null } },
        select: { boPhanId: true },
        distinct: ['boPhanId'],
      })
    : [];

  return duyNhat([
    ...rows.map((r) => r.boPhanId),
    ...theoKhoi.map((r) => r.boPhanId),
  ]);
}

export async function layPhamViBoPhan(userId: number): Promise<PhamViBoPhan> {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) {
    return {
      xemTatCa: false,
      quanLyTatCa: false,
      boPhanGan: [],
      boPhanXem: [],
      boPhanThay: [],
    };
  }

  const [maQuyen, boPhanGan, xemRieng, user] = await Promise.all([
    // Quyền hiệu lực = quyền vai trò + quyền riêng ALLOW - quyền riêng DENY
    tinhQuyenUser(uid),
    layBoPhanGan(uid),
    layBoPhanXemRieng(uid),
    prismaQuyen.users.findUnique({
      where: { userId: uid },
      select: { thuKyCuaId: true },
    }),
  ]);

  const codes = new Set(maQuyen.map(chuanHoa));
  const quanLyTatCa = codes.has(MA_QUAN_LY_TAT_CA_BP);
  // Quản lý tất cả thì đương nhiên xem được tất cả
  const xemTatCa = quanLyTatCa || codes.has(MA_XEM_TAT_CA_BP);

  // Thư ký: thấy thêm (chỉ xem) mọi thứ sếp thấy được
  let theoSep: number[] = [];
  const sepId = Number(user?.thuKyCuaId);
  if (Number.isInteger(sepId) && sepId > 0 && sepId !== uid) {
    const [ganSep, xemSep] = await Promise.all([
      layBoPhanGan(sepId),
      layBoPhanXemRieng(sepId),
    ]);
    theoSep = [...ganSep, ...xemSep];
  }

  const boPhanXem = duyNhat([...xemRieng, ...theoSep]).filter(
    (id) => !boPhanGan.includes(id),
  );

  return {
    xemTatCa,
    quanLyTatCa,
    boPhanGan,
    boPhanXem,
    boPhanThay: duyNhat([...boPhanGan, ...boPhanXem]),
  };
}
