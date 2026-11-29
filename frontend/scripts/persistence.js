// Included inside the app closure by the standalone builder.
let storage, loading = true, storeReady = false, generation = 0, savedGeneration = 0;
let savingRetry = false;
let persistTimer, lastStorageError, storageMessage = '기록을 불러오는 중…';
const snapshot = () => ({ text: state.text, date: state.date, sessions: state.sessions,
  policy: "single", currentEntryId: state.currentEntryId || null, savedText: state.savedText ?? null });
// app.js speakStatus() voices state.status from the live regions; storage.test.cjs loads this file alone.
const speak = () => { if (typeof speakStatus === 'function') speakStatus(); };
function showStorage(message) {
  storageMessage = message;
  const el = app.querySelector('#save-status');
  if (el) el.textContent = message;
  syncWriteControls();
}
function syncWriteControls() {
  const editor=app.querySelector('.write-editor');if(!editor)return;
  const failed=Boolean(!loading && (lastStorageError || !storeReady)), button=editor.querySelector('.write-actions>.primary');
  button.dataset.action=lastStorageError?'retry-save':'save';
  // saveLabel() (home-view.js) names a new record, an edit or a replacement of today's record; phones drop ".save-long".
  button.innerHTML=savingRetry?'재시도 중…':lastStorageError?'다시 시도':saveLabel();button.disabled=loading||savingRetry;
  editor.dataset.storageError=String(failed);
  editor.querySelector('#save-status').hidden=failed;
  editor.querySelector('[data-action=storage-details]').hidden=!failed;
}
function markChanged() {
  generation++;
  // Draft autosave says 임시 보관, so it never reads like the record itself being saved (2026-11-24 critique);
  // right after typing it stays calm instead of warning about unsaved changes.
  showStorage('쓰는 중');
}
function schedulePersist() {
  markChanged();
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => { void persist(); }, 500);
}
async function persist() {
  clearTimeout(persistTimer);
  const savingGeneration = generation;
  const isServer = typeof serverMode !== 'undefined' && serverMode;
  const savingAccount = isServer ? accountEpoch : null;
  showStorage('임시 보관 중');
  try {
    if (isServer) {
      if (!accountUser || consentRequired) throw Error("로그인이 필요해요.");
      const draftPayload = accountDraftSnapshot();
      if (DiaryCore.lengthState(draftPayload.text).level === 'over')
        throw Error('초안이 10,000자를 넘어 임시 보관하지 못했어요. 원문은 화면에 남아 있어요.');
      if (draftPayload.text.includes('\0'))
        throw Error('읽을 수 없는 문자가 있어 초안을 보관하지 못했어요.');
      const store = await ensureAccountDraftStore();
      if (savingAccount !== accountEpoch) return false;
      await store.save(draftPayload);
      if (savingAccount !== accountEpoch) return false;
      pendingMemoryDrafts.delete(accountUser.id);
      storeReady = true;
    } else {
      if (!storeReady) throw Error('저장소를 사용할 수 없어요. 재시도하거나 내용을 복사해 주세요.');
      await storage.save(snapshot());
    }
    savedGeneration = Math.max(savedGeneration, savingGeneration);
    if (state.status === lastStorageError) {
      state.error = false;
      state.status = '';
      const feedback = app.querySelector('#feedback');
      if (feedback) { feedback.textContent = ''; feedback.classList.remove('error'); }
      speak();
    }
    lastStorageError = null;
    showStorage(generation === savedGeneration ? '임시 보관됨' : '임시 보관 중');
    return true;
  } catch (error) {
    if (savingAccount !== null && savingAccount !== accountEpoch) return false;
    lastStorageError = error.message;
    state.error = true;
    state.status = error.message;
    showStorage(error.message);
    const feedback = app.querySelector('#feedback');
    if (feedback) { feedback.textContent = error.message; feedback.classList.add('error'); }
    speak(); // #alerter, once per new message
    return false;
  }
}
async function restore() {
  if (typeof serverMode !== 'undefined' && serverMode) {
    await restoreAccountDrafts();
    return;
  }
  loading = true;
  render();
  try {
    const candidate = DiaryStorage.create(window.indexedDB);
    const data = await candidate.load();
    // Never replace a memory-only draft with data that appeared while storage was unavailable.
    if (generation !== savedGeneration && data) throw Error('보관된 기록이 있어요. 현재 내용을 복사한 뒤 새로고침해 주세요.');
    storage = candidate;
    storeReady = true;
    if (data) {
      // One record per day only: an older "multi" snapshot keeps its records but writes as "single".
      const { text, date, sessions, currentEntryId, savedText } = data;
      Object.assign(state, { text, date, sessions, policy: "single", currentEntryId, savedText });
    }
    showStorage('자동 임시 보관');
    if (generation !== savedGeneration) await persist();
  } catch (error) {
    storeReady = false;
    state.error = true;
    state.status = '저장소를 열지 못했어요. 메모리에서 계속 작성할 수 있어요. ' + error.message;
    showStorage(state.status);
  } finally {
    loading = false;
    // A snapshot from an earlier day opens on today (app.js rollDate; storage.test.cjs loads this file alone).
    if (typeof rollDate === 'function' && storeReady) rollDate();
    render();
  }
}
window.addEventListener('beforeunload', e => {
  const unpersistedAccount = typeof hasUnpersistedAccountDraft === 'function' && hasUnpersistedAccountDraft();
  if (generation !== savedGeneration || unpersistedAccount) { e.preventDefault(); e.returnValue = ''; }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && generation !== savedGeneration && !loading) void persist();
});
