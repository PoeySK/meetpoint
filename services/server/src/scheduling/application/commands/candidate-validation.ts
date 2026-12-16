import { BadRequestException } from '@nestjs/common';
import {
  type CandidatePlace,
  type CandidateRecord,
  type CandidateTime,
} from '../../domain/candidate/candidate';

export type NormalizedCandidateInput = {
  displayOrder: number;
  time: CandidateTime;
  place: CandidatePlace;
  estimatedCostPerPersonKrw: number;
  tags: string[];
};

export function validateCandidateInput(
  input: unknown
): NormalizedCandidateInput {
  const candidate = input as
    | {
        displayOrder?: unknown;
        time?: {
          startsAt?: unknown;
          endsAt?: unknown;
          timezone?: unknown;
        };
        place?: {
          name?: unknown;
          address?: unknown;
          area?: unknown;
        };
        estimatedCostPerPersonKrw?: unknown;
        tags?: unknown;
      }
    | null
    | undefined;
  const startsAt = candidate?.time?.startsAt;
  const endsAt = candidate?.time?.endsAt;
  const timezone = candidate?.time?.timezone;
  const placeName = candidate?.place?.name;
  const address = candidate?.place?.address;
  const area = candidate?.place?.area;
  const tags = candidate?.tags;

  if (
    typeof candidate?.displayOrder !== 'number' ||
    !Number.isInteger(candidate.displayOrder) ||
    candidate.displayOrder < 1
  ) {
    throw new BadRequestException('VALIDATION_ERROR');
  }
  if (
    typeof startsAt !== 'string' ||
    typeof endsAt !== 'string' ||
    typeof timezone !== 'string'
  ) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  const startDate = new Date(startsAt);
  const endDate = new Date(endsAt);
  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    endDate.getTime() <= startDate.getTime()
  ) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
  } catch {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  if (
    typeof placeName !== 'string' ||
    placeName.trim().length < 1 ||
    placeName.trim().length > 120 ||
    typeof address !== 'string' ||
    address.trim().length < 1 ||
    address.trim().length > 120 ||
    typeof area !== 'string' ||
    area.trim().length < 1
  ) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  if (
    typeof candidate.estimatedCostPerPersonKrw !== 'number' ||
    !Number.isInteger(candidate.estimatedCostPerPersonKrw) ||
    candidate.estimatedCostPerPersonKrw < 0 ||
    candidate.estimatedCostPerPersonKrw > 2_000_000
  ) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  if (
    !Array.isArray(tags) ||
    tags.length > 10 ||
    tags.some((tag) => typeof tag !== 'string' || tag.trim().length === 0)
  ) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  return {
    displayOrder: candidate.displayOrder,
    time: { startsAt, endsAt, timezone },
    place: {
      name: placeName.trim(),
      address: address.trim(),
      area: area.trim(),
    },
    estimatedCostPerPersonKrw: candidate.estimatedCostPerPersonKrw,
    tags: tags.map((tag) => (tag as string).trim().toUpperCase()),
  };
}

export function validateCandidateUpdateInput(
  input: unknown,
  existing: CandidateRecord
): NormalizedCandidateInput {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  const patch = input as Record<string, unknown>;
  const allowedFields = new Set([
    'displayOrder',
    'time',
    'place',
    'estimatedCostPerPersonKrw',
    'tags',
  ]);
  const keys = Object.keys(patch);
  if (keys.length === 0 || keys.some((key) => !allowedFields.has(key))) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  return validateCandidateInput({
    displayOrder: Object.prototype.hasOwnProperty.call(patch, 'displayOrder')
      ? patch.displayOrder
      : existing.displayOrder,
    time: Object.prototype.hasOwnProperty.call(patch, 'time')
      ? patch.time
      : existing.time,
    place: Object.prototype.hasOwnProperty.call(patch, 'place')
      ? patch.place
      : existing.place,
    estimatedCostPerPersonKrw: Object.prototype.hasOwnProperty.call(
      patch,
      'estimatedCostPerPersonKrw'
    )
      ? patch.estimatedCostPerPersonKrw
      : existing.estimatedCostPerPersonKrw,
    tags: Object.prototype.hasOwnProperty.call(patch, 'tags')
      ? patch.tags
      : existing.tags,
  });
}

export function validateCandidateVersion(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value.trim())) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  const version = Number(value.trim());
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new BadRequestException('VALIDATION_ERROR');
  }

  return version;
}
