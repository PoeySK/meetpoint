import { Module } from '@nestjs/common';
import { TypeOrmRoomAccessAdapter } from './infrastructure/persistence/typeorm/typeorm-room-access.adapter';
import { AccessTokenAdapter } from './infrastructure/security/access-token.adapter';
import {
  ACCESS_TOKEN,
  ROOM_ACCESS,
} from './application/ports/room-access.port';
import { RoomRateLimiter } from './presentation/http/rate-limit/room-rate-limiter';
import { RoomRateLimitGuard } from './presentation/http/rate-limit/room-rate-limit.guard';

@Module({
  providers: [
    RoomRateLimiter,
    RoomRateLimitGuard,
    TypeOrmRoomAccessAdapter,
    { provide: ROOM_ACCESS, useExisting: TypeOrmRoomAccessAdapter },
    AccessTokenAdapter,
    { provide: ACCESS_TOKEN, useExisting: AccessTokenAdapter },
  ],
  exports: [ROOM_ACCESS, ACCESS_TOKEN, RoomRateLimiter, RoomRateLimitGuard],
})
export class RoomAccessModule {}
