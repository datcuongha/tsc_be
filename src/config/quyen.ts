import { PrismaClient } from '@prisma/client';

// Dùng chung cho AuthGuard, AuthService, PhanquyenService, VaitroService
export const prismaQuyen = new PrismaClient();

// ---------------------------------------------------------------------
// Cổng socket: SocketGateway tự đăng ký vào đây khi khởi động,
// nên nơi nào cũng gọi dangXuatUsers() được mà không cần inject gateway.
// ---------------------------------------------------------------------
type CongSocket = {
  forceLogout: (userIds: number[], data: { message: string }) => void;
};

let congSocket: CongSocket | null = null;

export function dangKyCongSocket(gateway: CongSocket) {
  congSocket = gateway;
}

// ---------------------------------------------------------------------
// Quyền hiệu lực của 1 người = quyền của vai trò + quyền riêng ALLOW - quyền riêng DENY
// ---------------------------------------------------------------------
export async function layMaQuyenVaiTro(vaiTroId: number | null | undefined) {
  if (!vaiTroId) return [] as string[];

  const rows = await prismaQuyen.vaiTro_phanQuyen.findMany({
    where: { vaiTroId, phanQuyen: { status: true } },
    select: { phanQuyen: { select: { code: true } } },
  });

  return rows
    .map((r) => r.phanQuyen.code)
    .filter((c): c is string => Boolean(c));
}

export async function tinhQuyenUser(
  userId: number,
  vaiTroId?: number | null,
): Promise<string[]> {
  let roleId = vaiTroId;

  if (roleId === undefined) {
    const u = await prismaQuyen.users.findUnique({
      where: { userId },
      select: { vaiTroId: true },
    });
    roleId = u?.vaiTroId ?? null;
  }

  const codes = new Set<string>(await layMaQuyenVaiTro(roleId));

  const rieng = await prismaQuyen.usersPhanQuyen.findMany({
    where: { userId, phanQuyen: { status: true } },
    select: { loai: true, phanQuyen: { select: { code: true } } },
  });

  for (const r of rieng) {
    const code = r.phanQuyen?.code;
    if (!code) continue;
    if (r.loai === 'DENY') codes.delete(code);
    else codes.add(code);
  }

  return [...codes].sort();
}

// ---------------------------------------------------------------------
// Phiên bản quyền (để AuthGuard từ chối token cũ). Cache ngắn để không
// phải truy vấn DB ở mọi request.
// ---------------------------------------------------------------------
const cacheVersion = new Map<number, { v: number; at: number }>();
const CACHE_MS = 5000;

export async function layQuyenVersion(userId: number): Promise<number> {
  const hit = cacheVersion.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.v;

  const u = await prismaQuyen.users.findUnique({
    where: { userId },
    select: { quyenVersion: true, status: true },
  });

  // -1: không còn người dùng hoặc đã bị khoá → mọi token đều bị từ chối
  const v = !u || u.status === false ? -1 : u.quyenVersion;
  cacheVersion.set(userId, { v, at: Date.now() });
  return v;
}

// ---------------------------------------------------------------------
// Buộc đăng xuất: tăng phiên bản quyền, xoá refresh token, báo qua socket
// ---------------------------------------------------------------------
export async function dangXuatUsers(userIds: number[], lyDo: string) {
  const ids = [...new Set(userIds.map(Number).filter((n) => n > 0))];
  if (ids.length === 0) return 0;

  await prismaQuyen.users.updateMany({
    where: { userId: { in: ids } },
    data: { quyenVersion: { increment: 1 }, refreshToken: null },
  });

  ids.forEach((id) => cacheVersion.delete(id));
  congSocket?.forceLogout(ids, { message: lyDo });

  return ids.length;
}
