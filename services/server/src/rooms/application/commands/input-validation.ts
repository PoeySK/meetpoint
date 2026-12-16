import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  ParticipantRole,
  type ParticipantRecord,
} from '../../domain/participant/participant';
import type { RoomRecord } from '../../domain/room/room-status';

export type NormalizedCreateRoomInput = {
  title: string;
  timezone: string;
  displayName: string;
};

export function validateCreateRoomInput(
  input: unknown
): NormalizedCreateRoomInput {
  const candidate = input as
    | {
        title?: unknown;
        timezone?: unknown;
        host?: { displayName?: unknown };
      }
    | null
    | undefined;
  const title =
    typeof candidate?.title === 'string' ? candidate.title.trim() : '';
  const timezone =
    typeof candidate?.timezone === 'string' ? candidate.timezone.trim() : '';
  const displayName =
    typeof candidate?.host?.displayName === 'string'
      ? candidate.host.displayName.trim()
      : '';

  if (!title || title.length > 80) {
    throw new BadRequestException('VALIDATION_ERROR');
  }
  if (!displayName || displayName.length > 30) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
  } catch {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  return { title, timezone, displayName };
}

export function validateJoinParticipantInput(input: unknown): string {
  const candidate = input as { displayName?: unknown } | null | undefined;
  const displayName =
    typeof candidate?.displayName === 'string'
      ? candidate.displayName.trim()
      : '';

  if (!displayName || displayName.length > 30) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  return displayName;
}

export function assertHostParticipant(
  room: RoomRecord,
  participant: ParticipantRecord
): void {
  if (
    room.hostParticipantId !== participant.id ||
    participant.roomId !== room.id ||
    participant.role !== ParticipantRole.HOST
  ) {
    throw new InternalServerErrorException(
      'Room host participant does not match the Room ownership record.'
    );
  }
}
