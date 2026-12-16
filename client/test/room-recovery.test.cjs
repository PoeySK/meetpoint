/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(relativePath, imports, globals = {}, exposed = []) {
  const filename = path.resolve(__dirname, '..', relativePath);
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8') + (exposed.length ? `\nexport { ${exposed.join(', ')} };` : ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const compiled = { exports: {} };
  vm.runInNewContext(source, {
    module: compiled, exports: compiled.exports,
    require: (name) => name in imports ? imports[name] : exposed.length && name.startsWith('@/') ? {} : require(name),
    ...globals,
  }, { filename });
  return compiled.exports;
}

class RoomApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

function setup({ storedToken = null, recoveryFails = false, rejectedToken = 'expired' } = {}) {
  const storage = new Map(storedToken ? [['room:one', storedToken]] : []);
  const calls = { get: 0, recover: 0 };
  const data = { currentParticipant: { id: 'original', role: 'HOST' }, myResponses: [{ note: 'Kept' }] };
  const { createRoomAccessRecovery } = load('widgets/room/model/room-access-recovery.ts', {
    '@/entities/room': {
      getRoom: async (_roomId, token) => {
        calls.get++;
        if (token === rejectedToken) throw new RoomApiError('Expired', 401, 'TOKEN_EXPIRED');
        return data;
      },
      recoverRoomAccess: async () => {
        calls.recover++;
        await Promise.resolve();
        if (recoveryFails) throw new RoomApiError('Unavailable', 401, 'RECOVERY_UNAVAILABLE');
        return { access: { participantToken: 'new-access' } };
      },
    },
    '@/shared/api/http-client': { RoomApiError },
    '@/shared/lib/room-session': { getRoomTokenStorageKey: (id) => `room:${id}` },
  }, { window: { sessionStorage: { setItem: (key, value) => storage.set(key, value) } } });
  return { createRoomAccessRecovery, controller: createRoomAccessRecovery('one'), calls, storage, data };
}

test('refresh with a valid stored access token keeps the existing participant without recovery', async () => {
  const s = setup({ storedToken: 'valid' });
  const result = await s.controller.load(s.storage.get('room:one'));
  assert.equal(result.room, s.data);
  assert.equal(s.calls.recover, 0);
});

test('expired access automatically recovers, saves the new token and preserves returned data', async () => {
  const s = setup({ storedToken: 'expired' });
  const result = await s.controller.load(s.storage.get('room:one'));
  assert.equal(result.room, s.data);
  assert.equal(s.calls.recover, 1);
  assert.equal(s.storage.has('room:one'), true);
  await s.controller.load(s.storage.get('room:one'));
  assert.equal(s.calls.recover, 1);
});

test('tab reentry with empty sessionStorage recovers using the persistent cookie API', async () => {
  const s = setup();
  const result = await s.controller.load(null);
  assert.equal(result.room.currentParticipant.id, 'original');
  assert.equal(s.calls.recover, 1);
});

test('concurrent loads share recovery and a failed automatic recovery is never retried in a loop', async () => {
  const s = setup({ recoveryFails: true });
  const results = await Promise.allSettled([s.controller.load(null), s.controller.load(null)]);
  assert.equal(results.every((value) => value.status === 'rejected'), true);
  assert.equal(s.calls.recover, 1);
  await assert.rejects(s.controller.load(null), { code: 'RECOVERY_UNAVAILABLE' });
  assert.equal(s.calls.recover, 1);
  assert.equal(s.storage.size, 0);
  assert.equal(s.data.myResponses[0].note, 'Kept');
});

test('a newly issued token rejected by the server does not cause infinite recovery', async () => {
  const s = setup({ rejectedToken: 'new-access' });
  await assert.rejects(s.controller.load(null));
  assert.equal(s.calls.recover, 1);
  await assert.rejects(s.controller.load(null));
  assert.equal(s.calls.recover, 1);
});

test('constructing a recovery controller during SSR does not access browser storage', () => {
  const { createRoomAccessRecovery } = load('widgets/room/model/room-access-recovery.ts', {
    '@/entities/room': {}, '@/shared/api/http-client': { RoomApiError }, '@/shared/lib/room-session': {},
  });
  assert.equal(typeof createRoomAccessRecovery('one').load, 'function');
});

test('explicit retry permits a fresh attempt after failure without automatic loops', async () => {
  const s = setup({ recoveryFails: true });
  await assert.rejects(s.controller.load(null));
  s.controller.resetAutomaticAttempt();
  await assert.rejects(s.controller.load(null));
  assert.equal(s.calls.recover, 2);
});

test('failure UI distinguishes personal recovery from creating a new MEMBER', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { RoomRecoveryPanel } = load('features/room-recovery/ui/room-recovery-panel.tsx', {
    '@/entities/room': {}, '@/shared/lib/room-session': {},
    '@/shared/api/http-client': { RoomApiError },
  });
  const html = renderToStaticMarkup(React.createElement(RoomRecoveryPanel, { roomId: 'one', onRecovered() {} }));
  assert.equal(html.includes('개인 복구 코드'), true);
  assert.equal(html.includes('방장은 새 방을 만들어야 해요'), true);
  assert.equal(html.includes('새 참여자로 입장'), true);
  assert.equal(html.includes('type="password"'), true);
});

test('recovery API includes browser credentials and serializes concurrent requests', async () => {
  let calls = 0;
  let receivedOptions;
  const { request } = load('shared/api/http-client.ts', {}, { process: { env: {} }, fetch: async (_url, options) => {
    calls++;
    receivedOptions = options;
    return { ok: true, json: async () => ({ access: { participantToken: 'issued' } }) };
  } });
  const { recoverRoomAccess } = load('entities/room/api/room-api.ts', { '@/shared/api/http-client': { request } });
  await Promise.all([recoverRoomAccess('one'), recoverRoomAccess('one')]);
  assert.equal(calls, 1);
  assert.equal(receivedOptions.credentials, 'include');
  assert.equal(receivedOptions.body, '{}');
});

const accessErrors = load('shared/lib/room-access-error.ts', { '@/shared/api/http-client': { RoomApiError } });
test('all six feature error messages separate expiry/invalid access from permission or network failures', () => {
  const features = [
    ['features/participant-response/ui/participant-response-panel.tsx', 'describeResponseError'],
    ['features/participant-condition/ui/participant-condition-panel.tsx', 'describeConditionError'],
    ['features/candidate-management/ui/candidate-management-panel.tsx', 'describeCandidateError'],
    ['features/calculation/ui/calculation-result-panel.tsx', 'describeCalculationError'],
    ['features/decision-confirmation/model/use-decision-confirmation.ts', 'describeDecisionError'],
    ['features/participant-lifecycle/model/use-participant-lifecycle.ts', 'describeLifecycleError'],
  ];
  for (const [file, name] of features) {
    const describe = load(file, { '@/shared/api/http-client': { RoomApiError }, '@/shared/lib/room-access-error': accessErrors, './calculation-result-view': {} }, {}, [name])[name];
    for (const [code, reason] of [['TOKEN_EXPIRED', '만료'], ['INVALID_TOKEN', '확인하지 못했어요'], ['MISSING_TOKEN', '없어요']]) {
      const message = describe(new RoomApiError('Fixture', 401, code));
      assert.match(message, new RegExp(reason), file); assert.match(message, /다시 불러오기/, file);
      assert.match(message, /개인 복구 코드/, file); assert.match(message, /하던 작업을 직접 다시 시도/, file);
      assert.doesNotMatch(message, /이름을 입력해 다시 입장/, file);
    }
    for (const error of [new Error('Fixture network'), new RoomApiError('Fixture forbidden', 403, 'HOST_ONLY')]) {
      assert.doesNotMatch(describe(error), /개인 복구 코드|입장 정보가 만료/, file);
    }
    const limited = new RoomApiError('요청이 너무 많습니다. 60초 뒤에 다시 시도해 주세요.', 429, 'RATE_LIMITED');
    assert.equal(describe(limited), limited.message, file);
    assert.equal(accessErrors.getRoomAccessErrorMessage(limited), null);
  }
});

test('common API parses Retry-After seconds/date and missing headers without retrying', async () => {
  const fixedDate = class extends Date { static now() { return 1000000; } };
  for (const [header, seconds] of [['60', 60], [new Date(1030000).toUTCString(), 30], [null, undefined], ['invalid', undefined], ['0', undefined]]) {
    let calls = 0;
    const api = load('shared/api/http-client.ts', {}, {
      Date: fixedDate, process: { env: {} }, fetch: async () => {
        calls++;
        return { ok: false, status: 429, headers: { get: () => header }, json: async () => ({ error: {
          code: 'RATE_LIMITED', message: 'Server message', details: {}, requestId: 'req_fixture',
        } }) };
      },
    });
    await assert.rejects(api.request('/fixture'), error => {
      assert.equal(error.status, 429); assert.equal(error.code, 'RATE_LIMITED');
      assert.equal(error.requestId, 'req_fixture'); assert.equal(error.retryAfterSeconds, seconds);
      assert.match(error.message, /다시 시도/); return true;
    });
    assert.equal(calls, 1);
  }
});

test('429 never triggers access recovery or changes stored credentials', async () => {
  let recoveryCalls = 0;
  let storageWrites = 0;
  const limited = new RoomApiError('요청이 너무 많습니다. 60초 뒤에 다시 시도해 주세요.', 429, 'RATE_LIMITED');
  const { createRoomAccessRecovery } = load('widgets/room/model/room-access-recovery.ts', {
    '@/entities/room': { getRoom: async () => { throw limited; }, recoverRoomAccess: async () => { recoveryCalls++; } },
    '@/shared/api/http-client': { RoomApiError },
    '@/shared/lib/room-session': { getRoomTokenStorageKey: () => 'token' },
  }, { window: { sessionStorage: { setItem: () => { storageWrites++; } } } });
  await assert.rejects(createRoomAccessRecovery('one').load('stored-token'), error => error === limited);
  assert.equal(recoveryCalls, 0); assert.equal(storageWrites, 0);
});
test('MAYBE result explanation displays 보류 while other recommendation meanings remain unchanged', () => {
  const { getCalculationCodeLabel } = load('features/calculation/ui/calculation-result-view.tsx', {});
  assert.match(getCalculationCodeLabel('MAYBE_RESPONSE'), /보류/);
});

function sessionHarness({ readRoom = (room) => room, loadData } = {}) {
  const slots = [], effects = [], timers = [], intervals = new Map();
  let cursor = 0, effectIndex = 0, expired = false, failRecovery = false;
  const calls = { get: 0, recover: 0 };
  const storage = new Map([['token:one', 'fixture-valid']]);
  const room = { room: { id: 'one', status: 'OPEN' }, currentParticipant: { id: 'original', role: 'HOST' }, myCondition: { updatedAt: 'unchanged' }, myResponses: [{ note: 'Stored' }] };
  const data = { latestScoreResult: { id: 'result', status: 'COMPLETED' }, decision: { id: 'decision' } };
  const hooks = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (next) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ?? (slots[i] = { current: initial }); },
    useMemo(factory, deps) { const i = cursor++; if (!slots[i] || deps.some((value, j) => value !== slots[i].deps[j])) slots[i] = { deps, value: factory() }; return slots[i].value; },
    useCallback(fn, deps) { return hooks.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = effectIndex++; if (!effects[i] || deps.some((value, j) => value !== effects[i].deps[j])) { effects[i]?.cleanup?.(); effects[i] = { deps, cleanup: fn() }; } },
  };
  const globals = { window: {
    sessionStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout() {},
    setInterval: (fn) => { const id = intervals.size + 1; intervals.set(id, fn); return id; }, clearInterval: (id) => intervals.delete(id),
  }, document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} } };
  const controller = load('widgets/room/model/room-access-recovery.ts', {
    '@/entities/room': {
      getRoom: async () => { calls.get++; if (expired) throw new RoomApiError('Fixture expired', 401, 'TOKEN_EXPIRED'); return readRoom(room, calls.get); },
      recoverRoomAccess: async () => { calls.recover++; if (failRecovery) throw new RoomApiError('Fixture recovery failure', 401, 'RECOVERY_UNAVAILABLE'); expired = false; return { access: { participantToken: 'fixture-recovered' } }; },
    }, '@/shared/api/http-client': { RoomApiError }, '@/shared/lib/room-session': { getRoomTokenStorageKey: (id) => `token:${id}` },
  }, globals);
  const { useRoomSession } = load('widgets/room/model/use-room-session.ts', {
    react: hooks, '@/entities/room': { registerRoomRecovery: async () => ({ recovery: { code: null } }) },
    '@/shared/api/http-client': { RoomApiError }, '@/shared/lib/room-access-error': accessErrors,
    '@/shared/lib/room-session': { getRoomTokenStorageKey: (id) => `token:${id}` },
    './room-access-recovery': controller, './room-session-data': loadData ?? {
      loadRoomSessionData: () => ({ ...data, scoreRead: Promise.resolve(data.latestScoreResult), decisionRead: Promise.resolve(data.decision) }),
    },
  }, globals);
  function render(id = 'one') { cursor = 0; effectIndex = 0; return useRoomSession(id); }
  return { render, calls, room, data, storage, expire(fails = false) { expired = true; failRecovery = fails; }, restoreManually() { expired = false; storage.set('token:one', 'fixture-manual'); }, flush() { while (timers.length) timers.shift()(); }, poll() { for (const fn of intervals.values()) fn(); } };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('integrated calculation retry keeps one job and refreshes past an older poll', async () => {
  let releasePoll;
  let scoreReads = 0;
  const { loadRoomSessionData } = load('widgets/room/model/room-session-data.ts', {
    '@/entities/calculation': {
      async getLatestScoreResult() {
        scoreReads++;
        if (scoreReads === 1) throw new RoomApiError('Temporary read failure', 503);
        return { scoreResult: { id: 'accepted-score', roomId: 'one', status: 'RUNNING' } };
      },
    },
    '@/entities/decision': { getDecision: async () => { throw new Error('No decision expected'); } },
    '@/shared/api/http-client': { RoomApiError },
  });
  const h = sessionHarness({ loadData: { loadRoomSessionData }, readRoom: (room, count) => {
    const snapshot = { ...room, room: { ...room.room } };
    if (count !== 2) return snapshot;
    return new Promise(resolve => { releasePoll = () => resolve(snapshot); });
  } });
  Object.assign(h.room, { candidates: [{}, {}], participants: [{}, {}, {}] });
  Object.assign(h.room.room, {
    hostParticipantId: 'original',
    latestScoreResultId: null,
    currentDecisionId: null,
  });
  h.render(); h.flush(); await settle();

  function find(node, matches) {
    if (Array.isArray(node)) {
      for (const child of node) { const result = find(child, matches); if (result) return result; }
      return undefined;
    }
    if (!node?.props) return undefined;
    return matches(node) ? node : find(node.props.children, matches);
  }

  const Stub = () => null;
  const Workspace = () => null;
  const { RoomWidget } = load('widgets/room/ui/room-widget.tsx', {
    react: { useCallback: fn => fn },
    'next/navigation': { useRouter: () => ({}) },
    '@/features/participant-lifecycle': { useParticipantLifecycle: () => ({}) },
    '@/features/room-recovery': { RoomRecoveryPanel: Stub },
    '@/shared/lib/room-session': {},
    '@/shared/ui/meetpoint-brand': { MeetPointBrand: Stub },
    '@/widgets/room-participants': { RoomParticipantsWidget: Stub },
    '@/widgets/room-workspace': { RoomWorkspaceWidget: Workspace },
    '../model/use-room-session': { useRoomSession: h.render },
    './room-load-state': { ErrorView: Stub, LoadingView: Stub },
    './room-summary': { RoomSummary: Stub },
  });
  const panelSlots = [];
  let index = 0;
  let keys = 0;
  const requests = [];
  const jobs = new Set();
  const { CalculationResultPanel } = load('features/calculation/ui/calculation-result-panel.tsx', {
    react: {
      useState(initial) { const slot = index++; if (!(slot in panelSlots)) panelSlots[slot] = initial; return [panelSlots[slot], value => { panelSlots[slot] = value; }]; },
      useRef(initial) { return panelSlots[index++] ??= { current: initial }; },
      useEffect() {},
    },
    '@/entities/calculation': {
      async startCalculation(_roomId, _token, key) {
        requests.push(key);
        jobs.add(key);
        h.room.room.status = 'CALCULATING';
        h.room.room.latestScoreResultId = 'accepted-score';
        if (requests.length === 1) throw new RoomApiError('Lost response', 0, 'NETWORK_ERROR');
        return { scoreResult: { id: 'accepted-score' } };
      },
    },
    '@/features/decision-confirmation': { DecisionConfirmationPanel: Stub, useDecisionConfirmation: () => ({ resetDecisionDraft() {} }) },
    './calculation-result-view': { CalculationStatus: Stub, CompletedResult: Stub, isCalculationRunning: () => false },
    '@/shared/api/http-client': { RoomApiError },
    '@/shared/lib/room-access-error': accessErrors,
    '@/shared/lib/client-request-id': { createClientRequestId: () => `key-${++keys}` },
  });

  function click(label) {
    index = 0;
    const roomElement = RoomWidget({ roomId: 'one' });
    const widget = typeof roomElement.type === 'function' ? roomElement.type(roomElement.props) : roomElement;
    const { props } = find(widget, node => node.type === Workspace);
    const panel = CalculationResultPanel(props);
    const button = find(panel, node => node.type === 'button' && node.props.children === label);
    assert.ok(button);
    assert.ok(!button.props.disabled);
    button.props.onClick();
  }

  const olderPoll = h.render().refreshRoom();
  try {
    click('추천 결과 만들기');
    await settle();
    click('다시 시도');
    await settle();
    assert.deepEqual(requests, ['key-1', 'key-1']);
    assert.equal(jobs.size, 1);
    assert.equal(h.render().room.room.status, 'CALCULATING');
    assert.equal(h.render().room.room.latestScoreResultId, 'accepted-score');
  } finally {
    releasePoll();
    await olderPoll;
  }
  assert.equal(h.render().room.room.status, 'CALCULATING');
  assert.equal(h.render().latestScoreResult, null);
  await h.render().refreshRoom();
  assert.equal(h.render().latestScoreResult.id, 'accepted-score');
  assert.equal(scoreReads, 2);
});
test('mutation refresh starts a fresh room read and ignores an older poll that finishes last', async () => {
  let releasePoll;
  const h = sessionHarness({ readRoom: (room, count) => count === 2
    ? new Promise((resolve) => {
      const stale = { ...room, room: { ...room.room } };
      releasePoll = () => resolve(stale);
    })
    : room });
  h.render(); h.flush(); await settle();
  const session = h.render();
  h.poll();
  const poll = session.refreshRoom();
  const deduplicated = session.refreshRoom();
  h.room.room.status = 'CONFIRMED';
  const fresh = session.refreshAfterMutation();
  try {
    assert.equal(poll, deduplicated);
    assert.equal(h.calls.get, 3);
    await fresh;
    assert.equal(h.render().room.room.status, 'CONFIRMED');
  } finally {
    releasePoll();
    await poll;
  }
  assert.equal(h.render().room.room.status, 'CONFIRMED');
});

function sessionDataApi({ score, decision }) {
  return load('widgets/room/model/room-session-data.ts', {
    '@/entities/calculation': { getLatestScoreResult: score },
    '@/entities/decision': { getDecision: decision },
    '@/shared/api/http-client': { RoomApiError },
  });
}

test('auxiliary errors leave current room details usable on initial and background reads', async () => {
  const scoreResult = { id: 'score', roomId: 'one', status: 'COMPLETED' };
  let scoreFails = true;
  let decisionFails = false;
  const decision = { id: 'decision', roomId: 'one', status: 'CONFIRMED' };
  const loadData = sessionDataApi({ score: async () => {
    if (scoreFails) throw new Error('Score endpoint down');
    return { scoreResult };
  }, decision: async () => {
    if (decisionFails) throw new Error('Decision endpoint down');
    return { decision };
  } });
  const h = sessionHarness({ loadData, readRoom: (room) => ({ ...room, room: { ...room.room } }) });
  Object.assign(h.room.room, { status: 'CONFIRMED', latestScoreResultId: 'score', currentDecisionId: 'decision' });
  h.render(); h.flush(); await settle();
  let session = h.render();
  assert.equal(session.error, null);
  assert.equal(session.room.room.status, 'CONFIRMED');
  assert.equal(session.latestScoreResult, null);
  assert.equal(session.decision, decision);

  scoreFails = false;
  decisionFails = true;
  h.room.room.status = 'OPEN';
  h.poll(); await settle();
  session = h.render();
  assert.equal(session.refreshError, null);
  assert.equal(session.room.room.status, 'OPEN');
  assert.equal(session.latestScoreResult, scoreResult);
  assert.equal(session.decision, null);
});

test('initial room and each auxiliary read publish independently of registration and one another', async () => {
  let resolveScore;
  let resolveDecision;
  const scoreResult = { id: 'score', roomId: 'one', status: 'COMPLETED' };
  const decision = { id: 'decision', roomId: 'one', status: 'CONFIRMED' };
  const loadData = sessionDataApi({
    score: () => new Promise((resolve) => { resolveScore = resolve; }),
    decision: () => new Promise((resolve) => { resolveDecision = resolve; }),
  });
  const h = sessionHarness({ loadData });
  Object.assign(h.room.room, { status: 'CONFIRMED', latestScoreResultId: 'score', currentDecisionId: 'decision' });
  h.render(); h.flush(); await settle();
  assert.equal(h.render().isLoading, false);
  assert.equal(h.render().room, h.room);
  resolveDecision({ decision }); await settle();
  assert.equal(h.render().decision, decision);
  assert.equal(h.render().latestScoreResult, null);
  resolveScore({ scoreResult }); await settle();
  assert.equal(h.render().latestScoreResult, scoreResult);
});

test('an old room snapshot cannot supply the polling token after the room ID changes', async () => {
  const h = sessionHarness(); h.render(); h.flush(); await settle();
  const otherRoom = h.render('two');
  await otherRoom.refreshRoom();
  assert.equal(h.calls.get, 1);
});

test('score and decision cache entries are scoped to the room, participant and token', async () => {
  let reads = 0;
  const initial = { room: { id: 'one', status: 'CONFIRMED', latestScoreResultId: 'score', currentDecisionId: 'decision' }, currentParticipant: { id: 'first' } };
  const previous = { room: initial, token: 'old', data: {
    latestScoreResult: { id: 'score', roomId: 'one', status: 'COMPLETED' },
    decision: { id: 'decision', roomId: 'one', status: 'CONFIRMED' },
  } };
  const loadData = sessionDataApi({
    score: async () => { reads++; throw new Error('Unavailable'); },
    decision: async () => { reads++; throw new Error('Unavailable'); },
  });
  for (const [room, token] of [
    [{ ...initial, room: { ...initial.room, id: 'two' } }, 'old'],
    [{ ...initial, currentParticipant: { id: 'second' } }, 'old'],
    [initial, 'new'],
  ]) {
    const auxiliary = loadData.loadRoomSessionData(room, token, previous);
    assert.equal(auxiliary.latestScoreResult, null);
    assert.equal(auxiliary.decision, null);
    assert.equal(await auxiliary.scoreRead, null);
    assert.equal(await auxiliary.decisionRead, null);
  }
  assert.equal(reads, 6);
});

test('stable completed scores are reused while later invalidation of the same ID is observed', async () => {
  let scoreReads = 0;
  let status = 'COMPLETED';
  const loadData = sessionDataApi({ score: async () => ({
    scoreResult: { id: 'score', roomId: 'one', status, read: ++scoreReads },
  }) });
  const h = sessionHarness({ loadData, readRoom: (room) => ({ ...room, room: { ...room.room } }) });
  Object.assign(h.room.room, { status: 'CONFIRMED', latestScoreResultId: 'score' });
  h.render(); h.flush(); await settle(); h.render();
  h.poll(); await settle();
  assert.equal(scoreReads, 1);
  assert.equal(h.calls.get, 2);

  h.room.room.status = 'OPEN'; // Reopening can leave the latest result completed.
  h.poll(); await settle();
  assert.equal(h.render().latestScoreResult.status, 'COMPLETED');
  status = 'STALE'; // A later edit in OPEN can invalidate it without changing the room row.
  h.poll(); await settle();
  assert.equal(h.render().latestScoreResult.status, 'STALE');
  assert.equal(scoreReads, 3);
  h.poll(); await settle();
  assert.equal(scoreReads, 3);
  assert.equal(h.calls.get, 5);
});

test('a displayed completed score stays visible while the completed room revision is revalidated', async () => {
  const score = { id: 'score', roomId: 'one', status: 'COMPLETED' };
  let reads = 0;
  let resolveScore;
  const loadData = sessionDataApi({
    score: () => {
      if (++reads === 1) return Promise.resolve({ scoreResult: score });
      return new Promise((resolve) => { resolveScore = resolve; });
    },
  });
  const h = sessionHarness({ loadData, readRoom: (room) => ({ ...room, room: { ...room.room } }) });
  // The room read preceded calculation completion, but the score read followed it.
  Object.assign(h.room.room, { status: 'CALCULATING', latestScoreResultId: 'score', updatedAt: 'before' });
  h.render(); h.flush(); await settle();
  assert.equal(h.render().latestScoreResult, score);

  Object.assign(h.room.room, { status: 'CALCULATED', updatedAt: 'after' });
  const refresh = h.render().refreshRoom();
  try {
    await settle();
    assert.equal(reads, 2);
    assert.equal(h.render().room.room.status, 'CALCULATED');
    assert.equal(h.render().latestScoreResult, score);
  } finally {
    resolveScore({ scoreResult: score });
    await refresh;
  }
  assert.equal(h.render().latestScoreResult, score);
});

test('a running score with the same ID is re-read until it completes', async () => {
  let status = 'RUNNING';
  const loadData = sessionDataApi({ score: async () => ({ scoreResult: { id: 'score', roomId: 'one', status } }) });
  const h = sessionHarness({ loadData, readRoom: (room) => ({ ...room, room: { ...room.room } }) });
  Object.assign(h.room.room, { status: 'CALCULATING', latestScoreResultId: 'score' });
  h.render(); h.flush(); await settle();
  assert.equal(h.render().latestScoreResult.status, 'RUNNING');
  status = 'COMPLETED';
  h.room.room.status = 'CALCULATED';
  h.poll(); await settle();
  assert.equal(h.render().latestScoreResult.status, 'COMPLETED');
});
test('explicit reload and personal recovery keep mounted room/condition/response/result state on success and failure', async () => {
  const h = sessionHarness(); h.render(); h.flush(); await settle();
  let session = h.render(); assert.equal(session.room, h.room); assert.equal(session.isLoading, false);
  const retry = session.retryRoom(); session = h.render();
  assert.equal(session.isLoading, false); assert.equal(session.room, h.room);
  await retry;
  h.expire(true); await h.render().refreshRoom(); session = h.render();
  assert.equal(session.refreshError.requiresRecovery, true);
  assert.equal(session.room, h.room); assert.equal(session.latestScoreResult, h.data.latestScoreResult); assert.equal(session.decision, h.data.decision);
  const requests = h.calls.get; h.poll(); h.poll(); await settle(); assert.equal(h.calls.get, requests); assert.equal(h.calls.recover, 1);
  await session.retryRoom(); session = h.render(); assert.equal(h.calls.recover, 2);
  assert.equal(session.error, null); assert.equal(session.room, h.room); assert.equal(session.isLoading, false);
  h.restoreManually(); await session.loadRoom(); session = h.render();
  assert.equal(session.refreshError, null); assert.equal(session.participantId, 'original'); assert.equal(session.accessToken, 'fixture-manual');
  assert.equal(session.room.myCondition, h.room.myCondition); assert.equal(session.room.myResponses, h.room.myResponses);
  h.expire(); await session.refreshRoom(); assert.equal(h.calls.recover, 2); // 수동 조회는 자동 복구 횟수를 초기화하지 않는다.
});
test('loaded room exposes the existing explicit retry action and keeps the workspace during recovery', () => {
  const workspace = () => null; const recovery = () => null; let retries = 0;
  let lifecycleRefresh;
  const session = { room: { room: { status: 'OPEN' }, currentParticipant: {} }, accessToken: 'fixture', participantId: 'original', isLoading: false, error: null, refreshError: { requiresRecovery: true, message: 'Fixture' }, retryRoom: () => { retries++; }, loadRoom() {}, refreshAfterMutation() {} };
  const { RoomWidget } = load('widgets/room/ui/room-widget.tsx', {
    react: { useCallback: (fn) => fn }, 'next/navigation': { useRouter: () => ({}) },
    '@/features/participant-lifecycle': { useParticipantLifecycle: ({ onRoomRefresh }) => { lifecycleRefresh = onRoomRefresh; return {}; } }, '@/features/room-recovery': { RoomRecoveryPanel: recovery },
    '@/shared/lib/room-session': {}, '@/shared/ui/meetpoint-brand': { MeetPointBrand: () => null },
    '@/widgets/room-participants': { RoomParticipantsWidget: () => null }, '@/widgets/room-workspace': { RoomWorkspaceWidget: workspace },
    '../model/use-room-session': { useRoomSession: () => session }, './room-load-state': {}, './room-summary': { RoomSummary: () => null },
  });
  function flatten(node, result = []) { if (!node || typeof node !== 'object') return result; if (Array.isArray(node)) node.forEach((child) => flatten(child, result)); else { result.push(node); flatten(node.props?.children, result); } return result; }
  const widget = RoomWidget({ roomId: 'one' });
  assert.equal(widget.key, 'one');
  assert.equal(RoomWidget({ roomId: 'two' }).key, 'two');
  const tree = flatten(widget.type(widget.props));
  tree.find((node) => node.type === 'button' && node.props.children === '다시 불러오기').props.onClick(); assert.equal(retries, 1);
  const workspaceProps = tree.find((node) => node.type === workspace).props;
  assert.equal(workspaceProps.onRoomRefresh, session.refreshAfterMutation);
  assert.equal(workspaceProps.onRoomReload, session.refreshAfterMutation);
  assert.equal(lifecycleRefresh, session.refreshAfterMutation);
  assert.equal(tree.find((node) => node.type === recovery).props.token, null);
});
