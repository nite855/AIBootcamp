export const ACCOUNT_DRAFTS_DB = "moment-account-drafts-v1";
export const DRAFT_TEXT_LIMIT = 10000;
const RECORD_ID_LIMIT = 128;
const ALLOWED_KEYS = new Set([
  "schemaVersion",
  "revision",
  "text",
  "date",
  "currentEntryId",
  "baseVersion",
  "savedText",
]);

function isValidDay(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T12:00:00Z`)) &&
    new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value
  );
}

function isValidEntryId(value) {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= RECORD_ID_LIMIT &&
    !value.includes("\0")
  );
}

export function validateAccountDraft(value, { requireRevision = true } = {}) {
  const formatError = () => {
    throw Error("초안 형식을 확인할 수 없어요.");
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    formatError();
  }
  for (const key of Object.keys(value)) {
    if (!ALLOWED_KEYS.has(key)) formatError();
  }
  if (value.schemaVersion !== undefined && value.schemaVersion !== 1) {
    formatError();
  }
  if (requireRevision) {
    if (!Number.isSafeInteger(value.revision) || value.revision < 0) {
      formatError();
    }
  } else if (
    value.revision !== undefined &&
    (!Number.isSafeInteger(value.revision) || value.revision < 0)
  ) {
    formatError();
  }

  if (typeof value.text !== "string") formatError();
  if (value.text.includes("\0")) {
    throw Error("읽을 수 없는 문자가 있어 초안을 보관하지 못했어요.");
  }
  if (Array.from(value.text).length > DRAFT_TEXT_LIMIT) {
    throw Error(
      "초안이 10,000자를 넘어 임시 보관하지 못했어요. 원문은 화면에 남아 있어요.",
    );
  }

  if (value.date !== undefined && value.date !== null && !isValidDay(value.date)) {
    formatError();
  }
  if (
    value.currentEntryId !== undefined &&
    value.currentEntryId !== null &&
    !isValidEntryId(value.currentEntryId)
  ) {
    formatError();
  }
  if (
    value.baseVersion !== undefined &&
    value.baseVersion !== null &&
    (!Number.isSafeInteger(value.baseVersion) || value.baseVersion < 1)
  ) {
    formatError();
  }
  if (value.savedText !== undefined && value.savedText !== null) {
    if (
      typeof value.savedText !== "string" ||
      value.savedText.includes("\0") ||
      Array.from(value.savedText).length > DRAFT_TEXT_LIMIT
    ) {
      formatError();
    }
  }

  return {
    schemaVersion: 1,
    revision: requireRevision ? value.revision : (value.revision ?? 0),
    text: value.text,
    date: value.date ?? null,
    currentEntryId: value.currentEntryId ?? null,
    baseVersion: value.baseVersion ?? null,
    savedText: value.savedText ?? null,
  };
}

export function createAccountDrafts(indexedDB, userId) {
  let database = null,
    opening = null,
    revision = 0,
    loaded = false,
    corrupted = false,
    closed = false,
    queue = Promise.resolve();

  function assertUserId() {
    if (typeof userId !== "string" || !userId.trim() || userId.includes("\0")) {
      throw Error("계정 초안 식별자를 확인할 수 없어요.");
    }
  }

  function openDatabase() {
    assertUserId();
    if (closed) {
      return Promise.reject(Error("초안 저장소 연결이 종료됐어요."));
    }
    if (database) {
      return Promise.resolve(database);
    }
    if (opening) {
      return opening;
    }
    if (!indexedDB || typeof indexedDB.open !== "function") {
      return Promise.reject(Error("초안 저장소를 사용할 수 없어요."));
    }

    const attempt = new Promise((resolve, reject) => {
      let request;
      try {
        request = indexedDB.open(ACCOUNT_DRAFTS_DB, 1);
      } catch (error) {
        reject(error || Error("초안 저장소를 열지 못했어요."));
        return;
      }
      let settled = false;
      request.onupgradeneeded = () => {
        const result = request.result;
        if (!result.objectStoreNames?.contains?.("drafts")) {
          result.createObjectStore("drafts");
        }
      };
      request.onsuccess = () => {
        const conn = request.result;
        if (settled || closed) {
          try {
            conn?.close?.();
          } catch {
            /* Ignore close failures on late/cancelled open. */
          }
          if (!settled) {
            settled = true;
            reject(Error("초안 저장소 연결이 종료됐어요."));
          }
          return;
        }
        settled = true;
        conn.onversionchange = () => {
          try {
            conn.close();
          } finally {
            if (database === conn) database = null;
          }
        };
        database = conn;
        resolve(conn);
      };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        reject(request.error || Error("초안 저장소를 열지 못했어요."));
      };
      request.onblocked = () => {
        if (settled) return;
        settled = true;
        reject(Error("다른 탭을 닫고 다시 시도해 주세요."));
      };
    });

    const cleanup = () => {
      if (opening === attempt) opening = null;
    };
    attempt.then(cleanup, cleanup);
    opening = attempt;
    return attempt;
  }

  async function load() {
    const conn = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = conn.transaction("drafts", "readonly");
      const request = transaction.objectStore("drafts").get(userId);
      transaction.oncomplete = () => {
        const raw = request.result;
        if (raw === undefined || raw === null) {
          revision = 0;
          loaded = true;
          corrupted = false;
          resolve(null);
          return;
        }
        try {
          const validated = validateAccountDraft(raw, { requireRevision: true });
          revision = validated.revision;
          loaded = true;
          corrupted = false;
          resolve(validated);
        } catch (error) {
          corrupted = true;
          reject(error);
        }
      };
      transaction.onerror = transaction.onabort = () =>
        reject(transaction.error || Error("초안을 불러오지 못했어요."));
    });
  }

  function save(value) {
    const captured = structuredClone(value);
    const operation = queue.then(async () => {
      if (closed) throw Error("초안 저장소 연결이 종료됐어요.");
      if (corrupted) {
        throw Error("초안 형식을 확인할 수 없어요. 현재 내용을 복사해 주세요.");
      }
      const normalized = validateAccountDraft(captured, {
        requireRevision: false,
      });
      const conn = await openDatabase();
      if (closed) throw Error("초안 저장소 연결이 종료됐어요.");
      return new Promise((resolve, reject) => {
        const transaction = conn.transaction("drafts", "readwrite");
        const store = transaction.objectStore("drafts");
        const request = store.get(userId);
        let failure = null;
        let nextRevision = revision + 1;
        request.onsuccess = () => {
          const current = request.result;
          if (current !== undefined && current !== null) {
            try {
              validateAccountDraft(current, { requireRevision: true });
            } catch (error) {
              corrupted = true;
              failure = error;
              transaction.abort();
              return;
            }
          }
          if ((current?.revision ?? 0) !== revision) {
            failure = Error(
              "다른 탭에서 초안이 변경됐어요. 현재 내용을 복사하고 새로고침해 주세요.",
            );
            transaction.abort();
            return;
          }
          nextRevision = revision + 1;
          try {
            store.put({ ...normalized, revision: nextRevision }, userId);
          } catch (error) {
            failure = error;
            transaction.abort();
          }
        };
        transaction.oncomplete = () => {
          revision = nextRevision;
          loaded = true;
          resolve();
        };
        transaction.onerror = transaction.onabort = () =>
          reject(
            failure || transaction.error || Error("초안을 보관하지 못했어요."),
          );
      });
    });
    queue = operation.catch(() => {});
    return operation;
  }

  function clear() {
    const operation = queue.then(async () => {
      if (closed) throw Error("초안 저장소 연결이 종료됐어요.");
      const conn = await openDatabase();
      return new Promise((resolve, reject) => {
        const transaction = conn.transaction("drafts", "readwrite");
        transaction.objectStore("drafts").delete(userId);
        transaction.oncomplete = () => {
          revision = 0;
          loaded = true;
          corrupted = false;
          resolve();
        };
        transaction.onerror = transaction.onabort = () =>
          reject(transaction.error || Error("초안을 정리하지 못했어요."));
      });
    });
    queue = operation.catch(() => {});
    return operation;
  }

  function close() {
    closed = true;
    const conn = database;
    database = null;
    try {
      conn?.close?.();
    } catch {
      /* Ignore close errors on already-closed connections. */
    }
  }

  return { load, save, clear, close };
}
