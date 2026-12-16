import type { ParticipantRecord } from '../../domain/participant/participant';
import type { RoomRecord } from '../../domain/room/room-status';

export type RepositoryLookupOptions = {
  lock?: boolean;
};

export interface RoomRepositoryPort {
  findById(
    id: string,
    options?: RepositoryLookupOptions
  ): Promise<RoomRecord | null>;
  findByCode(
    roomCode: string,
    options?: RepositoryLookupOptions
  ): Promise<RoomRecord | null>;
  save(room: RoomRecord): Promise<RoomRecord>;
}

export interface ParticipantRepositoryPort {
  findById(id: string): Promise<ParticipantRecord | null>;
  findByTokenHash(tokenHash: string): Promise<ParticipantRecord | null>;
  findByRoomId(roomId: string): Promise<ParticipantRecord[]>;
  save(participant: ParticipantRecord): Promise<ParticipantRecord>;
}

export interface RoomsRepositories {
  rooms: RoomRepositoryPort;
  participants: ParticipantRepositoryPort;
}

export interface RoomsPersistencePort {
  transaction<T>(
    work: (repositories: RoomsRepositories) => Promise<T>
  ): Promise<T>;
}

export const ROOMS_PERSISTENCE = Symbol('ROOMS_PERSISTENCE');
