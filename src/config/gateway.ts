// import {
//   WebSocketGateway,
//   WebSocketServer,
//   SubscribeMessage,
//   ConnectedSocket,
//   MessageBody,
// } from '@nestjs/websockets';

// import { Server, Socket } from 'socket.io';

// @WebSocketGateway({
//   cors: {
//     origin: '*',
//   },
// })
// export class SocketGateway {
//   @WebSocketServer()
//   server: Server;

//   private users = new Map<number, string>();

//   @SubscribeMessage('join')
//   handleJoin(@ConnectedSocket() client: Socket, @MessageBody() userId: number) {
//     console.log('JOIN:', userId, client.id);

//     this.users.set(userId, client.id);

//     console.log('Users:', [...this.users.entries()]);
//   }

//   notifyUser(userId: number, data: any) {
//     const socketId = this.users.get(userId);

//     console.log('Notify =>', userId);
//     console.log('SocketId =>', socketId);

//     if (!socketId) {
//       console.log('❌ User chưa join');
//       return;
//     }

//     this.server.to(socketId).emit('notify', data);

//     console.log('✅ Emit notify');
//   }
// }
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
} from '@nestjs/websockets';

import { Server, Socket } from 'socket.io';

import { dangKyCongSocket } from '../config/quyen';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
})
export class SocketGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  // Một người có thể mở nhiều tab/thiết bị nên lưu danh sách socket
  private users = new Map<number, Set<string>>();

  constructor() {
    dangKyCongSocket(this);
  }

  @SubscribeMessage('join')
  handleJoin(@ConnectedSocket() client: Socket, @MessageBody() userId: number) {
    const id = Number(userId);
    if (!id) return;

    client.data.userId = id;

    if (!this.users.has(id)) this.users.set(id, new Set());
    this.users.get(id)!.add(client.id);

    console.log('JOIN:', id, client.id);
  }

  handleDisconnect(client: Socket) {
    const id = client.data?.userId as number | undefined;
    if (!id) return;

    const sockets = this.users.get(id);
    sockets?.delete(client.id);
    if (sockets && sockets.size === 0) this.users.delete(id);
  }

  private emitToUser(userId: number, event: string, data: any) {
    const sockets = this.users.get(userId);

    if (!sockets || sockets.size === 0) {
      return false;
    }

    sockets.forEach((socketId) => this.server.to(socketId).emit(event, data));
    return true;
  }

  // Giữ nguyên cách dùng cũ
  notifyUser(userId: number, data: any) {
    const ok = this.emitToUser(userId, 'notify', data);
    if (!ok) console.log('❌ User chưa join:', userId);
  }

  // Báo cho trình duyệt của người dùng tự đăng xuất
  forceLogout(userIds: number[], data: { message: string }) {
    userIds.forEach((id) => this.emitToUser(id, 'force-logout', data));
  }
}
