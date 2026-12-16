import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Participant } from './entities/participant.entity';
import { Room } from './entities/room.entity';
import type {
  ParticipantRepositoryPort,
  RoomRepositoryPort,
  RoomsPersistencePort,
  RoomsRepositories,
} from '../../../application/ports/rooms-persistence.port';
import {
  toParticipantEntity,
  toParticipantRecord,
  toRoomEntity,
  toRoomRecord,
} from './mappers/record-mappers';

@Injectable()
export class TypeOrmRoomsPersistenceAdapter implements RoomsPersistencePort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  transaction<T>(
    work: (repositories: RoomsRepositories) => Promise<T>
  ): Promise<T> {
    return this.dataSource.transaction((manager) =>
      work(createRoomRepositories(manager))
    );
  }
}

export function createRoomRepositories(
  manager: EntityManager
): RoomsRepositories {
  return {
    rooms: createRoomRepository(manager),
    participants: createParticipantRepository(manager),
  };
}

function createRoomRepository(manager: EntityManager): RoomRepositoryPort {
  const repository = manager.getRepository(Room);

  return {
    async findById(id, options) {
      const entity = await repository.findOne({
        where: { id },
        ...(options?.lock
          ? { lock: { mode: 'pessimistic_write' as const } }
          : {}),
      });
      return entity ? toRoomRecord(entity) : null;
    },
    async findByCode(roomCode, options) {
      const entity = await repository.findOne({
        where: { roomCode },
        ...(options?.lock
          ? { lock: { mode: 'pessimistic_write' as const } }
          : {}),
      });
      return entity ? toRoomRecord(entity) : null;
    },
    async save(room) {
      return toRoomRecord(await repository.save(toRoomEntity(room)));
    },
  };
}

function createParticipantRepository(
  manager: EntityManager
): ParticipantRepositoryPort {
  const repository = manager.getRepository(Participant);

  return {
    async findById(id) {
      const entity = await repository.findOneBy({ id });
      return entity ? toParticipantRecord(entity) : null;
    },
    async findByTokenHash(tokenHash) {
      const entity = await repository.findOneBy({ tokenHash });
      return entity ? toParticipantRecord(entity) : null;
    },
    async findByRoomId(roomId) {
      const entities = await repository.find({
        where: { roomId },
        order: { joinedAt: 'ASC' },
      });
      return entities.map(toParticipantRecord);
    },
    async save(participant) {
      return toParticipantRecord(
        await repository.save(toParticipantEntity(participant))
      );
    },
  };
}
