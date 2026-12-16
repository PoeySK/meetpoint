import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Participant } from './infrastructure/persistence/typeorm/entities/participant.entity';
import { Room } from './infrastructure/persistence/typeorm/entities/room.entity';
import { RoomsController } from './presentation/http/controllers/rooms.controller';
import { ParticipantLifecycleController } from './presentation/http/controllers/participant-lifecycle.controller';
import { RecoverRoomAccessUseCase } from './application/commands/recover-room-access.use-case';
import { RECOVERY_CREDENTIAL } from './application/ports/recovery-credential.port';
import { RecoveryCredentialAdapter } from './infrastructure/security/recovery-credential.adapter';
import { CreateRoomUseCase } from './application/commands/create-room.use-case';
import { JoinParticipantUseCase } from './application/commands/join-participant.use-case';
import { LeaveRoomUseCase } from './application/commands/leave-room.use-case';
import { KickParticipantUseCase } from './application/commands/kick-participant.use-case';
import { GetRoomQuery } from './application/queries/get-room.query';
import { TypeOrmRoomsPersistenceAdapter } from './infrastructure/persistence/typeorm/typeorm-rooms-persistence.adapter';
import { ROOMS_PERSISTENCE } from './application/ports/rooms-persistence.port';
import { RoomAccessModule } from './room-access.module';
import { SchedulingModule } from '../scheduling/scheduling.module';

@Module({
  imports: [
    RoomAccessModule,
    SchedulingModule,
    TypeOrmModule.forFeature([Room, Participant]),
  ],
  controllers: [RoomsController, ParticipantLifecycleController],
  providers: [
    TypeOrmRoomsPersistenceAdapter,
    { provide: ROOMS_PERSISTENCE, useExisting: TypeOrmRoomsPersistenceAdapter },
    RecoverRoomAccessUseCase,
    RecoveryCredentialAdapter,
    { provide: RECOVERY_CREDENTIAL, useExisting: RecoveryCredentialAdapter },
    CreateRoomUseCase,
    JoinParticipantUseCase,
    LeaveRoomUseCase,
    KickParticipantUseCase,
    GetRoomQuery,
  ],
})
export class RoomsModule {}
