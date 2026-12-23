import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

@Injectable()
export class HistoryService {
  prisma = new PrismaClient();

  // Tên cột thời gian của bảng history. Nếu bảng của bạn đặt tên khác
  // (vd: createdAt, ngayTao, time...) thì chỉ cần sửa đúng 1 dòng này.
  private readonly DATE_FIELD = 'createDate';

  async getAllHistory(
    page = 1,
    limit = 50,
    search = '',
    filter?: {
      fromDate?: string;
      toDate?: string;
      month?: string;
      year?: string;
    },
  ) {
    const safePage = Math.max(Number(page) || 1, 1);
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
    const skip = (safePage - 1) * safeLimit;

    const searchValue = String(search ?? '').trim();

    const selectedMonth = Number(filter?.month);
    const selectedYear = Number(filter?.year);

    if (
      filter?.month &&
      (!selectedMonth || selectedMonth < 1 || selectedMonth > 12)
    ) {
      throw new BadRequestException('Tháng không hợp lệ');
    }
    if (filter?.month && !selectedYear) {
      throw new BadRequestException('Vui lòng chọn năm khi lọc tháng');
    }

    // ===== Lọc theo thời gian (múi giờ +07:00) =====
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
      const mm = String(selectedMonth).padStart(2, '0');
      const nn = String(nextMonth).padStart(2, '0');

      dateFilter = {
        gte: new Date(`${selectedYear}-${mm}-01T00:00:00.000+07:00`),
        lt: new Date(`${nextYear}-${nn}-01T00:00:00.000+07:00`),
      };
    } else if (selectedYear > 0) {
      dateFilter = {
        gte: new Date(`${selectedYear}-01-01T00:00:00.000+07:00`),
        lt: new Date(`${selectedYear + 1}-01-01T00:00:00.000+07:00`),
      };
    }

    // ===== Điều kiện where: tìm kiếm + thời gian =====
    const where: any = {
      ...(searchValue
        ? {
            OR: [
              { userEdit: { contains: searchValue } },
              { module: { contains: searchValue } },
              { action: { contains: searchValue } },
              { recordId: { contains: searchValue } },
              { description: { contains: searchValue } },
            ],
          }
        : {}),
      ...(dateFilter ? { [this.DATE_FIELD]: dateFilter } : {}),
    } satisfies Prisma.historyWhereInput;

    // findMany trả về MẢNG các dòng, không phải [content, total].
    // Muốn lấy cả dữ liệu lẫn tổng số thì chạy findMany + count trong $transaction.
    const [content, total] = await this.prisma.$transaction([
      this.prisma.history.findMany({
        where,
        orderBy: { id: 'desc' },
        skip,
        take: safeLimit,
      }),
      this.prisma.history.count({ where }),
    ]);

    // Danh sách năm có dữ liệu thật trong bảng (không phụ thuộc bộ lọc), cho ô chọn Năm
    const yearRows = await this.prisma.$queryRaw<{ y: number | bigint }[]>`
      SELECT DISTINCT YEAR(createDate) AS y
      FROM history
      WHERE createDate IS NOT NULL
      ORDER BY y DESC
    `;
    const years = yearRows.map((r) => String(Number(r.y)));

    return {
      message: 'Thành công',
      content,
      years,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(Math.ceil(total / safeLimit), 1),
      },
      date: new Date(),
    };
  }
}
