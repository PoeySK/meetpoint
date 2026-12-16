export enum CandidateStatus {
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
}

export type CandidateTime = {
  startsAt: string;
  endsAt: string;
  timezone: string;
};

export type CandidatePlace = {
  name: string;
  address: string;
  area: string;
};

export interface CandidateRecord {
  id: string;
  roomId: string;
  displayOrder: number;
  time: CandidateTime;
  place: CandidatePlace;
  estimatedCostPerPersonKrw: number;
  tags: string[];
  status: CandidateStatus;
  version: number;
  archivedAt: Date | null;
  createdByParticipantId: string;
  createdAt: Date;
  updatedAt: Date;
}

export function isDuplicateCandidate(
  candidate: CandidateRecord,
  input: Pick<CandidateRecord, 'time' | 'place'>
): boolean {
  return (
    candidate.time.startsAt === input.time.startsAt &&
    candidate.time.endsAt === input.time.endsAt &&
    candidate.time.timezone === input.time.timezone &&
    candidate.place.name === input.place.name &&
    candidate.place.address === input.place.address &&
    candidate.place.area === input.place.area
  );
}
