export function createAccountDrafts(indexedDB, userId) {
  let database,
    revision = 0,
    queue = Promise.resolve();
  async function load() {
    database = await new Promise((resolve, reject) => {
      const request = indexedDB.open("moment-account-drafts-v1", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("drafts");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () =>
        reject(Error("다른 탭을 닫고 다시 시도해 주세요."));
    });
    database.onversionchange = () => database.close();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("drafts", "readonly");
      const request = transaction.objectStore("drafts").get(userId);
      transaction.oncomplete = () => {
        const value = request.result;
        if (
          value &&
          (typeof value.text !== "string" ||
            !Number.isSafeInteger(value.revision))
        ) {
          reject(Error("초안 형식을 확인할 수 없어요."));
          return;
        }
        revision = value?.revision || 0;
        resolve(value || null);
      };
      transaction.onerror = transaction.onabort = () =>
        reject(transaction.error);
    });
  }
  function save(value) {
    const captured = structuredClone(value);
    const operation = queue.then(
      () =>
        new Promise((resolve, reject) => {
          const transaction = database.transaction("drafts", "readwrite");
          const store = transaction.objectStore("drafts");
          const request = store.get(userId);
          let conflict = false;
          request.onsuccess = () => {
            if ((request.result?.revision || 0) !== revision) {
              conflict = true;
              transaction.abort();
            } else store.put({ ...captured, revision: revision + 1 }, userId);
          };
          transaction.oncomplete = () => {
            revision++;
            resolve();
          };
          transaction.onerror = transaction.onabort = () =>
            reject(
              conflict
                ? Error(
                    "다른 탭에서 초안이 변경됐어요. 현재 내용을 복사하고 새로고침해 주세요.",
                  )
                : transaction.error || Error("초안을 보관하지 못했어요."),
            );
        }),
    );
    queue = operation.catch(() => {});
    return operation;
  }
  return { load, save, close: () => database?.close() };
}
