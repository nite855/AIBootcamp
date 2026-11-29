const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "..");

async function loadDraftsModule() {
  return import(
    pathToFileURL(path.join(ROOT, "src/services/accountDrafts.mjs")).href
  );
}

function createFakeIndexedDB({
  failNextOpen = 0,
  blockNextOpen = false,
  lateSuccessAfterBlock = false,
} = {}) {
  const storeMap = new Map();
  const connections = [];
  let openCalls = 0;
  let blockNext = blockNextOpen;
  let failCount = failNextOpen;
  let triggerLateBlockedSuccess = null;

  function makeConnection() {
    const conn = {
      closed: false,
      onversionchange: null,
      objectStoreNames: { contains: (name) => name === "drafts" },
      createObjectStore() {},
      close() {
        conn.closed = true;
      },
      transaction(_name, _mode) {
        if (conn.closed) {
          throw new Error("InvalidStateError: connection is closed");
        }
        let aborted = false;
        const tx = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort() {
            aborted = true;
            queueMicrotask(() => tx.onabort?.());
          },
          objectStore() {
            return {
              get(key) {
                const req = { result: undefined, onsuccess: null };
                queueMicrotask(() => {
                  if (aborted) return;
                  const val = storeMap.get(key);
                  req.result = val === undefined ? undefined : structuredClone(val);
                  req.onsuccess?.();
                  if (!aborted && _mode === "readonly") {
                    queueMicrotask(() => !aborted && tx.oncomplete?.());
                  }
                });
                return req;
              },
              put(val, key) {
                if (aborted) return;
                storeMap.set(key, structuredClone(val));
                queueMicrotask(() => {
                  if (!aborted) tx.oncomplete?.();
                });
              },
              delete(key) {
                const req = {};
                queueMicrotask(() => {
                  if (aborted) return;
                  storeMap.delete(key);
                  tx.oncomplete?.();
                });
                return req;
              },
            };
          },
        };
        return tx;
      },
    };
    connections.push(conn);
    return conn;
  }

  return {
    storeMap,
    connections,
    getOpenCalls: () => openCalls,
    setBlockNext(v) {
      blockNext = v;
    },
    setFailCount(n) {
      failCount = n;
    },
    fireLateBlockedSuccess() {
      triggerLateBlockedSuccess?.();
    },
    indexedDB: {
      open(_dbName, _version) {
        openCalls += 1;
        const req = {
          result: null,
          error: null,
          onupgradeneeded: null,
          onsuccess: null,
          onerror: null,
          onblocked: null,
        };
        if (failCount > 0) {
          failCount -= 1;
          queueMicrotask(() => {
            req.error = new Error("open failed");
            req.onerror?.();
          });
          return req;
        }
        if (blockNext) {
          blockNext = false;
          queueMicrotask(() => {
            req.onblocked?.();
            if (lateSuccessAfterBlock) {
              triggerLateBlockedSuccess = () => {
                const lateConn = makeConnection();
                req.result = lateConn;
                req.onsuccess?.();
              };
            }
          });
          return req;
        }
        queueMicrotask(() => {
          const conn = makeConnection();
          req.result = conn;
          req.onupgradeneeded?.();
          req.onsuccess?.();
        });
        return req;
      },
    },
  };
}

test("validateAccountDraft rejects negative revision, invalid entry IDs, >10,000 code points, NUL and unsupported formats", async () => {
  const { validateAccountDraft } = await loadDraftsModule();

  const valid = validateAccountDraft({
    schemaVersion: 1,
    revision: 0,
    text: "😀".repeat(10000),
    date: "2026-11-29",
    currentEntryId: "rec-valid-1",
    baseVersion: 2,
    savedText: "이전 저장본",
  });
  assert.equal(Array.from(valid.text).length, 10000);
  assert.equal(valid.baseVersion, 2);

  for (const bad of [
    null,
    [],
    "string",
    { revision: -1, text: "음수 revision" },
    { revision: 1.5, text: "실수 revision" },
    { text: "revision 누락" },
    { schemaVersion: 2, revision: 1, text: "미래 스키마" },
    { revision: 1, text: "알 수 없는 필드", extra: true },
    { revision: 1, text: "잘못된 날짜", date: "2026-02-30" },
    { revision: 1, text: "빈 연결 ID", currentEntryId: "" },
    { revision: 1, text: "공백 연결 ID", currentEntryId: "   " },
    { revision: 1, text: "숫자 연결 ID", currentEntryId: 42 },
    { revision: 1, text: "초과 연결 ID", currentEntryId: "x".repeat(129) },
    { revision: 1, text: "NUL 연결 ID", currentEntryId: "rec\0id" },
    { revision: 1, text: "0 기준 버전", baseVersion: 0 },
    { revision: 1, text: "음수 기준 버전", baseVersion: -2 },
    { revision: 1, text: "문자열 기준 버전", baseVersion: "1" },
    { revision: 1, text: "손상 savedText", savedText: "a\0b" },
  ]) {
    assert.throws(() => validateAccountDraft(bad), /초안 형식을 확인할 수 없어요/);
  }

  assert.throws(
    () => validateAccountDraft({ revision: 1, text: "가".repeat(10001) }),
    /10,000자를 넘어/,
  );
  assert.throws(
    () => validateAccountDraft({ revision: 1, text: "중간에\0널문자" }),
    /읽을 수 없는 문자/,
  );
});

test("createAccountDrafts closes belated connection after onblocked, reconnects after versionchange, and detects tab conflicts", async () => {
  const { createAccountDrafts } = await loadDraftsModule();
  const env = createFakeIndexedDB({
    blockNextOpen: true,
    lateSuccessAfterBlock: true,
  });

  const store1 = createAccountDrafts(env.indexedDB, "user-a");
  await assert.rejects(() => store1.load(), /다른 탭을 닫고/);

  // Belated onsuccess after onblocked must close its leaked connection immediately
  env.fireLateBlockedSuccess();
  assert.equal(env.connections.length, 1);
  assert.equal(env.connections[0].closed, true);

  // Retry load/save on the same store (or reopened store) succeeds once unblocked
  assert.equal(await store1.load(), null);
  await store1.save({
    text: "복구된 초안",
    date: "2026-11-29",
    currentEntryId: null,
  });
  assert.equal(env.storeMap.get("user-a").revision, 1);
  assert.equal(env.storeMap.get("user-a").text, "복구된 초안");

  // Trigger versionchange -> closes active connection, next save reconnects seamlessly
  const activeConn = env.connections.at(-1);
  assert.equal(activeConn.closed, false);
  activeConn.onversionchange();
  assert.equal(activeConn.closed, true);

  await store1.save({
    text: "버전 변경 후 재연결 저장",
    date: "2026-11-29",
    currentEntryId: "rec-1",
    baseVersion: 3,
    savedText: "원본",
  });
  assert.equal(env.storeMap.get("user-a").revision, 2);
  assert.equal(env.storeMap.get("user-a").baseVersion, 3);

  // Another tab opens and advances revision to 3 -> store1 detects conflict without overwriting
  const tab2 = createAccountDrafts(env.indexedDB, "user-a");
  const loadedByTab2 = await tab2.load();
  assert.equal(loadedByTab2.revision, 2);
  await tab2.save({ text: "탭 2의 최신 초안", date: "2026-11-29" });
  assert.equal(env.storeMap.get("user-a").revision, 3);

  await assert.rejects(
    () => store1.save({ text: "탭 1의 충돌 초안", date: "2026-11-29" }),
    /다른 탭에서 초안이 변경됐어요/,
  );
  assert.equal(env.storeMap.get("user-a").text, "탭 2의 최신 초안");
});

test("server-mode account lifecycle: retry-save never calls legacy DiaryStorage, session expiry preserves draft per account, and midnight/reconnect reconciles versions", async () => {
  const { createAccountDrafts } = await loadDraftsModule();
  const DiaryCore = require("../scripts/diary-core.js");
  const DiaryStatistics = require("../scripts/statistics.js");
  const MomentProfile = require("../scripts/profile.js");
  const CardexCore = require("../scripts/core.js");

  const draftEnv = createFakeIndexedDB({ failNextOpen: 1 });
  let legacyDiaryStorageLoads = 0;
  let currentToday = "2026-11-29";
  let sessionExpiredCb = null;
  const serverRecordsByUser = {
    "user-a": [
      {
        id: "rec-today",
        text: "오늘 저장된 글",
        recordDate: "2026-11-29",
        version: 1,
        favorite: false,
        analysis: { status: "valid" },
      },
    ],
    "user-b": [],
  };
  let activeServerUser = "user-a";

  const state = {
    view: "write",
    mode: "real",
    policy: "single",
    text: "",
    date: currentToday,
    sessions: [],
    selected: null,
    currentEntryId: null,
    baseVersion: null,
    savedText: null,
    shareSentence: "",
    shareOpts: { quote: true, date: true, name: true, prob: false },
    error: false,
    status: "",
  };

  const context = vm.createContext({
    state,
    location: { protocol: "http:" },
    CardexCore,
    DiaryCore,
    DiaryStatistics,
    MomentProfile,
    profileStorage: null,
    profile: MomentProfile.normalize(null),
    DiaryStorage: {
      create: () => ({
        async load() {
          legacyDiaryStorageLoads += 1;
          return {
            text: "레거시 초안",
            date: "2026-11-28",
            policy: "single",
            currentEntryId: null,
            savedText: null,
            sessions: [{ id: "legacy-1", text: "레거시 기록" }],
          };
        },
      }),
    },
    MomentBackend: {
      createAnalysisCoordinator: () => ({
        cancelAllAnalyses() {},
        cancelRecordAnalysis() {},
        async runRecordAnalysis() {},
      }),
      onSessionExpired(fn) {
        sessionExpiredCb = fn;
      },
      onConsentRequired() {},
      createAccountDrafts,
      async fetchAccountRecords() {
        return {
          records: structuredClone(serverRecordsByUser[activeServerUser]),
          maxRecords: 100,
        };
      },
      async refreshSession() {
        return {
          access_token: "tok",
          consent_required: false,
          consents: [],
          user: {
            id: activeServerUser,
            nickname: activeServerUser,
          },
        };
      },
      async logoutAccount() {},
    },
    localDate: () => currentToday,
    longDate: (d) => d,
    saveLabel: () => "기록 남기기",
    saveErrorText: (m) => m,
    firstLine: (t) => t,
    currentRecord: () => null,
    todayRealRecord: () =>
      state.sessions.filter((x) => x.recordDate === currentToday).at(-1) || null,
    rollDate() {
      const today = currentToday;
      if (state.date === today) return false;
      state.date = today;
      const current = state.sessions.find((x) => x.id === state.currentEntryId);
      const text = String(state.text || "").trim();
      if (!text) {
        if (current && current.recordDate !== today) {
          state.currentEntryId = null;
          state.savedText = null;
          state.baseVersion = null;
        }
        return false;
      }
      if (
        current &&
        current.recordDate !== today &&
        text === String(state.savedText ?? "").trim()
      ) {
        state.text = "";
        state.savedText = null;
        state.currentEntryId = null;
        state.baseVersion = null;
        state.status = "날짜가 바뀌었어요. 지난 기록은 저장돼 있고, 오늘의 새 기록장을 열었어요.";
      } else {
        if (current && current.recordDate !== today) {
          state.currentEntryId = null;
          state.savedText = null;
          state.baseVersion = null;
        }
        state.status = "날짜가 바뀌었어요. 쓰던 내용은 새 날짜 기록으로 저장돼요.";
      }
      return true;
    },
    hideUndo() {},
    render() {},
    app: { querySelector: () => null, querySelectorAll: () => [] },
    window: {
      indexedDB: draftEnv.indexedDB,
      localStorage: {
        getItem: () => null,
        setItem() {},
        removeItem() {},
      },
      addEventListener() {},
    },
    document: {
      visibilityState: "visible",
      addEventListener() {},
      getElementById: () => null,
    },
    structuredClone,
    setTimeout,
    clearTimeout,
  });

  const persistenceSrc = fs.readFileSync(
    path.join(ROOT, "scripts/persistence.js"),
    "utf8",
  );
  const accountSrc = fs.readFileSync(
    path.join(ROOT, "scripts/account.js"),
    "utf8",
  );
  vm.runInContext(
    `${persistenceSrc}\n${accountSrc}\nglobalThis.harness = { restore, persist, markChanged, accountRestore, applyAccount, accountAction, getInternal: () => ({ storeReady, accountDraftStore: Boolean(accountDraftStore), lastStorageError, accountError, generation, savedGeneration }) };`,
    context,
  );
  const h = context.harness;

  // 1. Initial login fails to open IndexedDB (failNextOpen: 1) -> accountDraftStore is null, server records stay intact
  await h.accountRestore();
  assert.equal(h.getInternal().accountDraftStore, false);
  assert.equal(h.getInternal().storeReady, false);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].id, "rec-today");

  // User types in memory while draft store is unavailable, then triggers restore() / retry-save
  state.text = "저장소 실패 중 작성한 메모리 원문";
  state.currentEntryId = "rec-today";
  state.baseVersion = 1;
  state.savedText = "오늘 저장된 글";
  h.markChanged();

  await h.restore();
  assert.equal(
    legacyDiaryStorageLoads,
    0,
    "serverMode restore() must never read legacy DiaryStorage",
  );
  assert.equal(h.getInternal().accountDraftStore, true);
  assert.equal(h.getInternal().storeReady, true);
  assert.equal(state.text, "저장소 실패 중 작성한 메모리 원문");
  assert.equal(
    draftEnv.storeMap.get("user-a").text,
    "저장소 실패 중 작성한 메모리 원문",
  );

  // 2. Session expires right after typing unsaved text -> saved to user-a before reset, hidden from user-b
  state.text = "세션 만료 직전 아직 미보관된 원문";
  state.shareSentence = "계정 A 전용 인용구";
  h.markChanged();
  await sessionExpiredCb(new Error("세션이 만료되었습니다."));
  assert.equal(state.text, "");
  assert.equal(state.shareSentence, "");
  assert.equal(
    draftEnv.storeMap.get("user-a").text,
    "세션 만료 직전 아직 미보관된 원문",
  );

  // Account B logs in -> never sees Account A's draft or state
  activeServerUser = "user-b";
  await h.applyAccount({
    consent_required: false,
    consents: [],
    user: { id: "user-b", nickname: "UserB" },
  });
  assert.equal(state.text, "");
  assert.equal(state.sessions.length, 0);

  // 3. Account A logs back in mid-edit when server record version is still 1 -> keeps edit link & baseVersion 1
  activeServerUser = "user-a";
  await h.applyAccount({
    consent_required: false,
    consents: [],
    user: { id: "user-a", nickname: "UserA" },
  });
  assert.equal(state.text, "세션 만료 직전 아직 미보관된 원문");
  assert.equal(state.currentEntryId, "rec-today");
  assert.equal(state.baseVersion, 1);

  // 4. Server record advances to version 2 on another device -> reconnecting detaches stale baseVersion 1 while preserving text
  serverRecordsByUser["user-a"][0].version = 2;
  serverRecordsByUser["user-a"][0].text = "다른 기기에서 수정한 글";
  await h.applyAccount({
    consent_required: false,
    consents: [],
    user: { id: "user-a", nickname: "UserA" },
  });
  assert.equal(state.text, "세션 만료 직전 아직 미보관된 원문");
  assert.equal(state.currentEntryId, null);
  assert.equal(state.baseVersion, null);
  assert.match(state.status, /다른 기기나 탭에서 기록이 변경됐어요/);

  // 5. Midnight rollover with unchanged saved record clears editor for the new day
  state.text = "다른 기기에서 수정한 글";
  state.currentEntryId = "rec-today";
  state.baseVersion = 2;
  state.savedText = "다른 기기에서 수정한 글";
  state.date = "2026-11-29";
  h.markChanged();
  await h.persist();

  currentToday = "2026-11-30";
  await h.applyAccount({
    consent_required: false,
    consents: [],
    user: { id: "user-a", nickname: "UserA" },
  });
  assert.equal(state.date, "2026-11-30");
  assert.equal(state.text, "");
  assert.equal(state.currentEntryId, null);
});
