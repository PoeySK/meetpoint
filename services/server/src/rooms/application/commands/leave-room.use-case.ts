import {
  ConflictException,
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
export class LeaveRoomUseCase {
  constructor(
    private readonly persistence: RoomSchedulePort,
    @Inject(ROOM_ACCESS) private readonly access: RoomAccessPort
  ) {}

  async execute(roomId: string, accessToken: string | undefined) {
    const actor = await this.access.authorize(roomId, accessToken);
    return this.persistence.transaction(async (repositories) => {
      const { rooms, participants } = repositories;
      const room = await rooms.findById(roomId, { lock: true });
      if (!room) {
        throw new NotFoundException('RESOURCE_NOT_FOUND');
      }

      const participant = await participants.findById(actor.participant.id);
      if (!participant || participant.roomId !== room.id) {
        throw new NotFoundException('RESOURCE_NOT_FOUND');
      }
      if (!isRoomEditable(room)) {
        throw new ConflictException('ROOM_STATE_CONFLICT');
      }
      if (participant.role !== ParticipantRole.MEMBER) {
        throw new ConflictException('ROOM_STATE_CONFLICT');
      }
      if (!isActiveParticipant(participant)) {
        throw new ConflictException('ROOM_STATE_CONFLICT');
      }

      return removeParticipant(
        repositories,
        room,
        participant,
        ParticipantStatus.LEFT
      );
    });
  }
}
