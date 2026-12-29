import { Controller, Get, Query } from '@nestjs/common';
import { HistoryService } from './history.service';
import { Permissions } from 'src/config/permissions';

@Controller('api/history')
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  // ----- LẤY THÔNG TIN LỊCH SỬ ----- //
  @Get('getAllHistory')
  @Permissions('HISTORY_VIEW')
  getAllHistory(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
  ) {
    return this.historyService.getAllHistory(
      Number(page) || 1,
      Number(limit) || 50,
      search ?? '',
      { fromDate, toDate, month, year },
    );
  }
}
