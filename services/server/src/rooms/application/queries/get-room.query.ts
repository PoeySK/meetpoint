import {
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { ROOM_ACCESS, type RoomAccessPort } from '../ports/room-access.port';
import { RoomSchedulePort } from '../ports/room-schedule.port';
import { isActiveParticipant } from '../../domain/participant/participant';
import { assertHostParticipant } from '../commands/input-validation';

@Injectable()
export class GetRoomQuery {
  constructor(
    private readonly persistence: RoomSchedulePort,
    @Inject(ROOM_ACCESS) private readonly access: RoomAccessPort
  ) {}

  async execute(roomId: string, accessToken?: string) {
    const { room, participant: currentParticipant } =
      await this.access.authorize(roomId, accessToken);

    return this.persistence.transaction(async (transaction) => {
      const activeParticipants = (
        await transaction.participants.findByRoomId(room.id)
      ).filter(isActiveParticipant);
      const schedule = await transaction.getSchedule(
        room.id,
        currentParticipant.id
      );
      const hostParticipant = activeParticipants.find(
        (candidate) => candidate.id === room.hostParticipantId
      );

      if (!hostParticipant) {
        throw new InternalServerErrorException(
          'Room host participant was not found.'
        );
      }
      assertHostParticipant(room, hostParticipant);

      return {
        room,
        hostParticipant,
        currentParticipant,
        participants: activeParticipants,
        ...schedule,
      };
    });
  }
}
