import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ParticipantRole,
  ParticipantStatus,
  isActiveParticipant,
} from '../../domain/participant/participant';
import { ROOM_ACCESS, type RoomAccessPort } from '../ports/room-access.port';
import { RoomSchedulePort } from '../ports/room-schedule.port';
import { isRoomEditable } from '../../domain/room/room-state';
import { removeParticipant } from './remove-participant';

@Injectable()
export class KickParticipantUseCase {
  constructor(
    private readonly persistence: RoomSchedulePort,
    @Inject(ROOM_ACCESS) private readonly access: RoomAccessPort
  ) {}

  async execute(
    roomId: string,
    targetParticipantId: string,
    accessToken: string | undefined
  ) {
    const actor = await this.access.authorize(roomId, accessToken);
    if (actor.participant.role !== ParticipantRole.HOST) {
      throw new ForbiddenException('HOST_ONLY');
    }

    return this.persistence.transaction(async (repositories) => {
      const { rooms, participants } = repositories;
      const room = await rooms.findById(roomId, { lock: true });
      if (!room) {
        throw new NotFoundException('RESOURCE_NOT_FOUND');
      }

      const actorParticipant = await participants.findById(
        actor.participant.id
      );
      if (
        !actorParticipant ||
        actorParticipant.roomId !== room.id ||
        actorParticipant.role !== ParticipantRole.HOST ||
        room.hostParticipantId !== actorParticipant.id
      ) {
        throw new ForbiddenException('HOST_ONLY');
      }
      if (!isActiveParticipant(actorParticipant)) {
        throw new ConflictException('ROOM_STATE_CONFLICT');
      }

      const target = await participants.findById(targetParticipantId);
      if (!target || target.roomId !== room.id) {
        throw new NotFoundException('RESOURCE_NOT_FOUND');
      }
      if (!isRoomEditable(room)) {
        throw new ConflictException('ROOM_STATE_CONFLICT');
      }
      if (
        target.id === actorParticipant.id ||
        target.role !== ParticipantRole.MEMBER ||
        !isActiveParticipant(target)
      ) {
        throw new ConflictException('ROOM_STATE_CONFLICT');
      }

      return removeParticipant(
        repositories,
        room,
        target,
        ParticipantStatus.REMOVED
      );
    });
  }
}
