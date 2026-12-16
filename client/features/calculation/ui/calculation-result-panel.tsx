'use client';

import { startCalculation } from '@/entities/calculation';
import type { CalculationPayload } from '@/entities/calculation';
import type { DecisionPayload } from '@/entities/decision';
import type { RoomDetailsResponse } from '@/entities/room';
import {
  CalculationStatus,
  CompletedResult,
  isCalculationRunning,
} from './calculation-result-view';
import {
  DecisionConfirmationPanel,
  useDecisionConfirmation,
} from '@/features/decision-confirmation';
import { RoomApiError } from '@/shared/api/http-client';
import { getRoomAccessErrorMessage } from '@/shared/lib/room-access-error';
import { createClientRequestId } from '@/shared/lib/client-request-id';
import { useEffect, useRef, useState } from 'react';

type CalculationResultPanelProps = {
  roomId: string;
  token: string;
  participantId: string;
  room: RoomDetailsResponse;
  onRoomReload: () => Promise<void>;
  latestScoreResult: CalculationPayload | null;
  decision: DecisionPayload | null;
};

type CalculationAttempt = {
  roomId: string;
  participantId: string;
  clientRequestId: string;
};

type CalculationActionError = {
  message: string;
  attempt: CalculationAttempt | null;
};

function describeCalculationError(error: unknown) {
  if (error instanceof RoomApiError && error.status === 429) return error.message;
  if (error instanceof RoomApiError) {
    if (error.code === 'HOST_ONLY') {
      return '방장만 추천 결과를 만들 수 있습니다.';
    }
    if (error.code === 'CALCULATION_IN_PROGRESS') {
      return '추천 결과를 준비하고 있습니다. 준비되면 결과를 보여드릴게요.';
    }
    if (error.code === 'PARTICIPANT_COUNT_OUT_OF_RANGE') {
      return '추천 결과를 만들려면 현재 참여자가 3~6명이어야 합니다.';
    }
    if (error.code === 'NO_ACTIVE_CANDIDATES') {
      return '추천 결과를 만들려면 후보가 2~5개 필요합니다.';
    }
    if (error.code === 'ROOM_STATE_CONFLICT') {
      return '현재 방 상태에서는 추천 결과를 만들 수 없습니다.';
    }
    const accessMessage = getRoomAccessErrorMessage(error);
    if (accessMessage) return accessMessage;
    if (error.code === 'SOLVER_UNAVAILABLE' || error.code === 'SOLVER_ERROR') {
      return '추천 결과를 준비하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    }
  }

  return '추천 결과를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
}

const isRunning = isCalculationRunning;

export function CalculationResultPanel({
  roomId,
  token,
  participantId,
  room,
  onRoomReload,
  latestScoreResult,
  decision: loadedDecision,
}: CalculationResultPanelProps) {
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<CalculationActionError | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(
    null
  );
  const calculation = latestScoreResult;
  const isLoadingResult =
    isStarting || (room.room.status === 'CALCULATING' && !calculation);
  const calculationVersion = calculation
    ? `${calculation.id}:${calculation.status}`
    : null;
  const defaultCandidateId =
    calculation?.status === 'COMPLETED'
      ? calculation.ranking[0] ?? calculation.candidates[0]?.candidateId ?? null
      : null;
  const previousCalculationVersion = useRef<string | null>(null);
  const isHost = participantId === room.room.hostParticipantId;

  const {
    decision,
    decisionError,
    decisionNotice,
    acknowledgeIssues,
    setAcknowledgeIssues,
    decisionNote,
    setDecisionNote,
    isConfirming,
    reopenReason,
    setReopenReason,
    isReopening,
    handleConfirm,
    handleReopen,
    resetDecisionDraft,
    selectedCandidate,
    selectedCandidateHasIssues,
    coverageIsComplete,
  } = useDecisionConfirmation({
    calculation,
    decision: loadedDecision,
    onRoomReload,
    room,
    roomId,
    selectedCandidateId,
    token,
  });

  useEffect(() => {
    if (previousCalculationVersion.current !== calculationVersion) {
      setSelectedCandidateId(defaultCandidateId);
      resetDecisionDraft();
    }
    previousCalculationVersion.current = calculationVersion;
  }, [calculationVersion, defaultCandidateId, resetDecisionDraft]);

  async function reloadAfterStart() {
    try {
      await onRoomReload();
    } catch {
      setError({
        message: '계산을 요청했지만 최신 방 정보를 불러오지 못했습니다.',
        attempt: null,
      });
    }
  }

  async function handleStart(attempt: CalculationAttempt = {
    roomId,
    participantId,
    clientRequestId: createClientRequestId(),
  }) {
    setIsStarting(true);
    setError(null);
    setSelectedCandidateId(null);
    resetDecisionDraft();

    try {
      await startCalculation(roomId, token, attempt.clientRequestId);
      await reloadAfterStart();
    } catch (requestError) {
      setError({ message: describeCalculationError(requestError), attempt });
    } finally {
      setIsStarting(false);
    }
  }

  async function handleRetry() {
    if (!error || isStarting) return;
    if (error.attempt) {
      if (error.attempt.roomId === roomId && error.attempt.participantId === participantId) {
        await handleStart(error.attempt);
      }
      return;
    }

    setIsStarting(true);
    setError(null);
    try {
      await reloadAfterStart();
    } finally {
      setIsStarting(false);
    }
  }

  function handleSelectCandidate(candidateId: string) {
    if (candidateId === selectedCandidateId) return;
    setSelectedCandidateId(candidateId);
    resetDecisionDraft();
  }

  const canStartRecommendation =
    (room.room.status === 'OPEN' || room.room.status === 'CALCULATED') &&
    room.participants.length >= 3 && room.participants.length <= 6 &&
    room.candidates.length >= 2 && room.candidates.length <= 5;

  return (
    <section className='mp-card p-4 sm:p-6'>
      <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
        <div className='space-y-1.5'>
          <h2 className='text-xl font-semibold tracking-tight text-slate-950'>
            모임 추천 결과 확인
          </h2>
          <p className='text-sm leading-6 text-slate-500'>
            후보별 의견과 선택 조건을 함께 살펴 시간·예산·특징·이동 부담을
            비교합니다. 선택 조건을 입력하지 않은 사람의 의견도 반영됩니다.
          </p>
        </div>
        {isHost && room.room.status !== 'CONFIRMED' && room.room.status !== 'CLOSED' && (
          <button
            className='mp-button mp-button-primary min-h-11 shrink-0'
            disabled={
              !canStartRecommendation ||
              isStarting ||
              isRunning(calculation?.status)
            }
            onClick={() => void handleStart()}
            type='button'
          >
            {isStarting || isRunning(calculation?.status) || room.room.status === 'CALCULATING'
              ? '결과 준비 중...'
              : '추천 결과 만들기'}
          </button>
        )}
      </div>

      {error && (
        <div className='mt-4 flex flex-col gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-sm leading-5 text-rose-700 sm:flex-row sm:items-center sm:justify-between'>
          <span role='alert'>{error.message}</span>
          {isHost && (!error.attempt ||
            (error.attempt.roomId === roomId && error.attempt.participantId === participantId &&
              room.room.status !== 'CONFIRMED' && room.room.status !== 'CLOSED')) && (
            <button
              className='mp-button mp-button-secondary self-start border-rose-200 px-3 py-1.5 text-xs text-rose-700 hover:border-rose-300 hover:bg-white sm:self-auto'
              disabled={isStarting}
              onClick={() => void handleRetry()}
              type='button'
            >
              다시 시도
            </button>
          )}
        </div>
      )}
      {isLoadingResult && !calculation && (
        <div className='mt-4 flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600'>
          <span className='h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-slate-600' />
          추천 결과를 불러오고 있습니다.
        </div>
      )}

      {!room.room.latestScoreResultId && !isLoadingResult && !error && (
        <p className='mt-4 rounded-xl bg-slate-50 px-3 py-2.5 text-sm leading-5 text-slate-600'>
          {room.room.status === 'CLOSED'
            ? '이 방은 종료됐어요.'
            : canStartRecommendation
              ? '아직 추천 결과가 없어요. 방장이 결과를 만들면 이곳에서 볼 수 있어요.'
              : '참여자가 3명 이상이고 후보가 2개 이상이면 방장이 추천 결과를 만들 수 있어요.'}
        </p>
      )}

      {calculation && (
        <div className='mt-4 space-y-4'>
          <CalculationStatus calculation={calculation} />
          <CompletedResult
            calculation={calculation}
            isHost={isHost}
            onSelectCandidate={handleSelectCandidate}
            room={room}
            selectedCandidateId={selectedCandidateId}
          />
        </div>
      )}

      <DecisionConfirmationPanel
        acknowledgeIssues={acknowledgeIssues}
        calculation={calculation}
        coverageIsComplete={coverageIsComplete}
        decision={decision}
        decisionError={decisionError}
        decisionNotice={decisionNotice}
        decisionNote={decisionNote}
        isConfirming={isConfirming}
        isHost={isHost}
        isReopening={isReopening}
        onAcknowledgeIssuesChange={setAcknowledgeIssues}
        onConfirm={handleConfirm}
        onDecisionNoteChange={setDecisionNote}
        onReopen={() => void handleReopen()}
        onReopenReasonChange={setReopenReason}
        reopenReason={reopenReason}
        roomStatus={room.room.status}
        selectedCandidate={selectedCandidate}
        selectedCandidateHasIssues={selectedCandidateHasIssues}
        selectedSchedule={room.candidates.find(
          (candidate) => candidate.id === selectedCandidate?.candidateId
        )}
      />
    </section>
  );
}
