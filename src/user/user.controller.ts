import {
  Controller,
  Get,
  Post,
  Body,
  Delete,
  Query,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { UserService } from './user.service';
import { Permissions } from 'src/config/permissions';

// Chính mình thì luôn được, còn của người khác thì phải có mã quyền
function chinhMinhHoacQuanLy(req: any, userId: unknown, maQuyen: string) {
  const laChinhMinh = Number(req.user?.userId) === Number(userId);
  const laQuanLy = (req.user?.permissions ?? []).includes(maQuyen);

  if (!laChinhMinh && !laQuanLy) {
    throw new ForbiddenException('Bạn không có quyền với tài khoản này');
  }
}
@Controller('api/user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  // ----- LẤY THÔNG TIN USER ----- //
  @Get('getAllUser')
  getAllUser() {
    return this.userService.getAllUser();
  }

  // ----- TẠO USER ----- //
  @Post('createUser')
  @Permissions('USER_CREATE')
  createUser(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.fullName;
    return this.userService.createUser(body, currentUser, req.user);
  }

  // ----- EDIT USER ----- //
  @Post('editUser')
  @Permissions('USER_EDIT')
  editUser(@Body() body: any, @Req() req: any) {
    const currentUser = req.user.fullName;
    return this.userService.editUser(body, currentUser, req.user);
  }

  // ----- ĐỔI MẬT KHẨU ----- //
  @Post('changePass')
  changePass(
    @Body() body: { userId: number; pass: string; passCu?: string },
    @Req() req: any,
  ) {
    chinhMinhHoacQuanLy(req, body.userId, 'USER_EDIT');
    const currentUser = req.user.fullName;
    return this.userService.changePass(body, currentUser, req.user);
  }

  // ----- TẠM NGƯNG USER ----- //
  @Delete('delUser')
  @Permissions('USER_DELETE')
  delUser(@Query('id') id: number, @Req() req: any) {
    const currentUser = req.user.fullName;
    return this.userService.delUser(id, currentUser);
  }

  // ----- LẤY THÔNG TIN MỘT USER ----- //
  @Get('getUserInfo')
  getUserInfo(@Query('id') id: number, @Req() req: any) {
    chinhMinhHoacQuanLy(req, id, 'USER_VIEW');
    return this.userService.getUserInfo(id);
  }

  // ----- EDIT THÔNG TIN 1 USER ----- //
  @Post('editUserInfo')
  editUserInfo(@Body() body: any, @Req() req: any) {
    chinhMinhHoacQuanLy(req, body.userId, 'USER_EDIT');
    const currentUser = req.user.fullName;
    return this.userService.editUserInfo(body, currentUser);
  }

  // ----- LẤY USER DOMAIN ----- //
  @Get('syncUserDomain')
  @Permissions('USER_API')
  syncUserDomain() {
    return this.userService.syncUserDomain();
  }
}
