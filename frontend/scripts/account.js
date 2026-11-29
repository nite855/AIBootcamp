// Included inside the app closure. Server records never enter the legacy snapshot.
const serverMode =
  location.protocol !== "file:" && typeof MomentBackend !== "undefined";
let accountUser = null,
  accountEpoch = 0,
  accountBusy = false,
  accountError = "";
let consentPolicies = [],
  consentRequired = false,
  registerMode = false;
let accountMaxRecords = 100,
  pendingCreateId = null,
  pendingCreateText = "";
let accountDraftStore = null;
const analysisCoordinator = serverMode
  ? MomentBackend.createAnalysisCoordinator()
  : null;
function accountReset() {
  accountEpoch++;
  analysisCoordinator?.cancelAllAnalyses();
  clearTimeout(persistTimer);
  accountDraftStore?.close();
  accountDraftStore = null;
  accountUser = null;
  consentRequired = false;
  registerMode = false;
  generation = 0;
  savedGeneration = 0;
  Object.assign(state, {
    sessions: [],
    text: "",
    savedText: null,
    currentEntryId: null,
    selected: null,
    revealed: {},
    mode: "real",
    view: "write",
    date: localDate(),
  });
  storeReady = false;
  profile = MomentProfile.normalize(null);
  pendingCreateId = null;
}
if (serverMode)
  MomentBackend.onSessionExpired((error) => {
    accountReset();
    accountError = error.message;
    render();
  });
function accountScreen() {
  if (!serverMode || (accountUser && !consentRequired)) return false;
  app.innerHTML = `<main class="workspace"><section class="panel"><h1>오늘의 모먼트</h1><h2>${consentRequired ? "이용 동의" : registerMode ? "회원가입" : "로그인"}</h2><form id="account-form">
    ${consentRequired ? "" : '<label>아이디<input name="loginId" autocomplete="username" required></label><label>비밀번호<input name="password" type="password" autocomplete="current-password" required></label>'}
    ${registerMode && !consentRequired ? '<label>이메일<input name="email" type="email" required></label>' : ""}
    ${registerMode || consentRequired ? consentPolicies.map((p) => `<label><input type="checkbox" name="consent:${E(p.code)}" ${p.is_required ? "required" : ""} ${p.agreed && !p.needs_reconsent ? "checked" : ""}>${E(p.title)} (${p.is_required ? "필수" : "선택"})<small>${E(p.summary)}</small></label><details><summary>동의 내용 보기</summary><p>${E(p.purpose)}</p><p>${E(p.items)}</p><p>${E(p.retention_period)}</p><p>${E(p.refusal_notice)}</p></details>`).join("") : ""}
    <p role="alert">${E(accountError)}</p><button class="primary" ${accountBusy || loading ? "disabled" : ""}>${consentRequired ? "동의하고 계속" : registerMode ? "가입하기" : "로그인"}</button></form>
    <button id="account-toggle" class="quiet" ${loading || accountBusy ? "disabled" : ""}>${consentRequired ? "로그아웃" : registerMode ? "로그인으로" : "회원가입"}</button></section></main>`;
  app.querySelector("#account-toggle").onclick = async () => {
    if (consentRequired) { await accountAction("account-logout"); return; }
    if (accountBusy || loading) return;
    accountBusy = true;
    app.querySelectorAll('input, button').forEach(control => { control.disabled = true; });
    try {
      consentPolicies = await MomentBackend.fetchConsentPolicies();
      registerMode = !registerMode;
      accountError = "";
    } catch (error) {
      accountError = error.message;
    } finally {
      accountBusy = false;
    }
    render();
  };
  app.querySelector("#account-form").onsubmit = async (event) => {
    event.preventDefault();
    if (accountBusy || loading) return;
    const form = new FormData(event.target);
    accountBusy = true;
    accountError = "";
    event.target.querySelector("button").disabled = true;
    try {
      const consents = consentPolicies.map((p) => ({
        code: p.code,
        version: p.version,
        agreed: form.has("consent:" + p.code),
      }));
      const payload = consentRequired
        ? await MomentBackend.submitConsents(consents)
        : registerMode
          ? await MomentBackend.registerAccount({
              loginId: form.get("loginId"),
              password: form.get("password"),
              email: form.get("email"),
              consents,
            })
          : await MomentBackend.loginAccount({
              loginId: form.get("loginId"),
              password: form.get("password"),
            });
      await applyAccount(payload);
    } catch (error) {
      accountReset();
      accountError = error.message;
    } finally {
      accountBusy = false;
      render();
    }
  };
  return true;
}
async function applyAccount(payload) {
  accountUser = payload.user;
  profile = MomentProfile.load(profileStorage);
  try {
    if (!profileStorage?.getItem('moment-card:profile-v1')) {
      profile = MomentProfile.normalize({name:accountUser.nickname});
    }
  } catch { /* Display defaults when browser preferences are unavailable. */ }
  consentRequired = Boolean(payload.consent_required);
  consentPolicies = payload.consents || [];
  if (consentRequired) return;
  const epoch = accountEpoch;
  const data = await MomentBackend.fetchAccountRecords();
  if (epoch !== accountEpoch) return;
  state.sessions = data.records;
  accountMaxRecords = data.maxRecords;
  storeReady = true;
  try {
    const drafts = MomentBackend.createAccountDrafts(
      window.indexedDB,
      accountUser.id,
    );
    const value = await drafts.load();
    if (epoch !== accountEpoch) {
      drafts.close();
      return;
    }
    accountDraftStore = drafts;
    if (value)
      Object.assign(state, {
        text: value.text,
        currentEntryId: value.currentEntryId || null,
      });
  } catch (error) {
    state.status = "초안을 불러오지 못했어요. " + error.message;
    state.error = true;
  }
}
async function accountRestore() {
  try {
    await applyAccount(await MomentBackend.refreshSession());
  } catch (error) {
    accountReset();
    accountError = error.status === 401 ? "" : error.message;
  } finally {
    loading = false;
    render();
  }
}
async function analyzeAccountRecord(record) {
  const epoch = accountEpoch;
  await analysisCoordinator.runRecordAnalysis({
    record,
    getRecordById: (id) => state.sessions.find((r) => r.id === id),
    isRealMode: () => epoch === accountEpoch && state.mode === "real",
    onApplyAnalysis: async (current, analysis, result) => {
      current.analysis =
        result.errorCode === "MODEL_NOT_READY"
          ? { status: "pending", message: analysis.message, retryable: true }
          : analysis;
      state.status =
        analysis.status === "valid"
          ? "감정 카드를 열었어요."
          : analysis.message;
      render();
    },
  });
}
async function flushAccountDraft() {
  if (generation !== savedGeneration && !await persist()) {
    throw Error(lastStorageError || '초안을 보관하지 못했어요. 내용을 복사한 뒤 다시 시도해 주세요.');
  }
}
async function accountAction(a) {
  if (!serverMode) return false;
  if (a === 'account-consents') {
    try {
      await flushAccountDraft();
      const current = await MomentBackend.fetchMe();
      consentPolicies = current.consents;
      consentRequired = true;
    } catch (error) { state.status = error.message; state.error = true; }
    render(); return true;
  }
  if (a === "account-withdraw") {
    const dialog = document.createElement("dialog");
    dialog.className = "read-dialog";
    dialog.innerHTML =
      '<form method="dialog"><h2>회원 탈퇴</h2><p>계정과 기록, 카드가 삭제됩니다.</p><label>비밀번호<input type="password" name="password" autocomplete="current-password" required></label><p role="alert"></p><button type="button" data-cancel>취소</button><button class="primary">탈퇴하기</button></form>';
    document.body.append(dialog);
    dialog.querySelector("[data-cancel]").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.querySelector("form").onsubmit = async (event) => {
      event.preventDefault();
      const button = dialog.querySelector(".primary");
      button.disabled = true;
      try {
        await MomentBackend.withdrawAccount(
          dialog.querySelector("input").value,
        );
        try { await accountDraftStore?.save({text:'',currentEntryId:null}); }
        catch { accountError = '계정은 삭제됐지만 이 기기의 초안 보관함을 확인해 주세요.'; }
        accountReset();
        dialog.close();
        render();
      } catch (error) {
        dialog.querySelector("[role=alert]").textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
    dialog.showModal();
    return true;
  }
  if (a === "account-logout") {
    try {
      await flushAccountDraft();
      await MomentBackend.logoutAccount();
      accountReset();
    } catch (error) {
      state.status = error.message;
      state.error = true;
    }
    render();
    return true;
  }
  if (state.mode !== "real" && a !== "save") return false;
  const handled = [
    "save",
    "save-example",
    "favorite",
    "delete-example",
    "delete-all",
    "retry-analysis",
    "account-import",
  ];
  if (!handled.includes(a)) return false;
  if (accountBusy) return true;
  const epoch = accountEpoch;
  accountBusy = true;
  try {
    const current = currentRecord();
    if (a === "account-import") {
      const legacy = await DiaryStorage.create(window.indexedDB).load();
      if (!legacy?.sessions.length) {
        state.status = "가져올 기존 기록이 없어요.";
        return true;
      }
      if (
        !(await confirmAction(
          `기존 브라우저 기록 ${legacy.sessions.length}편을 현재 계정으로 가져올까요?`,
          document.activeElement,
          { title: "기존 기록 가져오기", accept: "가져오기" },
        ))
      )
        return true;
      await MomentBackend.importAccountRecords(legacy.sessions);
      if (epoch === accountEpoch)
        state.sessions = (await MomentBackend.fetchAccountRecords()).records;
      state.status = "기존 기록을 가져왔어요.";
      return true;
    }
    if (a === "retry-analysis") {
      if (current) await analyzeAccountRecord(current);
      return true;
    }
    if (a === "save" || a === "save-example") {
      const text =
        a === "save"
          ? state.text
          : document.getElementById("sample-text").value;
      DiaryCore.validate([{ text }]);
      if (state.mode === "example") {
        if (
          !(await confirmAction(
            "현재 계정의 실제 기록으로 저장할까요?",
            document.activeElement,
          ))
        )
          return true;
        state.mode = "real";
      }
      const previous = a === "save" ? todayRealRecord() : current;
      if (
        previous &&
        a === "save" &&
        state.currentEntryId !== previous.id &&
        !(await confirmAction(
          "오늘 기록을 지금 쓴 내용으로 바꿀까요?",
          document.activeElement,
          { title: "오늘 기록 바꾸기", accept: "바꾸기" },
        ))
      )
        return true;
      if (!previous && (!pendingCreateId || pendingCreateText !== text)) {
        pendingCreateId = MomentRecordId.create();
        pendingCreateText = text;
      }
      let saved;
      try {
        saved = previous
          ? await MomentBackend.updateAccountRecord(previous.id, {
              text,
              recordDate: previous.recordDate,
              expectedVersion: previous.version,
            })
          : await MomentBackend.createAccountRecord({
              id: pendingCreateId,
              text,
              recordDate: localDate(),
            });
      } catch (error) {
        const records = (await MomentBackend.fetchAccountRecords()).records;
        if (epoch === accountEpoch) state.sessions = records;
        saved = records.find(
          (r) =>
            r.id === (previous?.id || pendingCreateId) &&
            r.text === text &&
            r.recordDate === (previous?.recordDate || localDate()),
        );
        if (!saved) throw error;
      }
      if (epoch !== accountEpoch) return true;
      pendingCreateId = null;
      const index = state.sessions.findIndex((r) => r.id === saved.id);
      if (index < 0) state.sessions.push(saved);
      else state.sessions[index] = saved;
      state.selected = saved.id;
      state.currentEntryId = saved.id;
      state.savedText = text;
      state.editing = false;
      state.status = "기록을 저장했어요. 감정을 읽고 있어요.";
      state.error = false;
      openSavedCard();
      render();
      await analyzeAccountRecord(saved);
    } else if (a === "favorite" && current) {
      const saved = await MomentBackend.setAccountRecordFavorite(
        current.id,
        !current.favorite,
      );
      if (epoch === accountEpoch) Object.assign(current, saved);
    } else if (a === "delete-example" || a === "delete-all") {
      const deleted =
        a === "delete-example" && current ? structuredClone(current) : null;
      const impact = deleted
        ? await MomentBackend.fetchDeleteImpact(deleted.id)
        : null;
      if (
        !(await confirmAction(
          impact?.will_relock_card
            ? "마지막 연결 기록이라 카드가 다시 잠겨요. 삭제할까요?"
            : "기록과 연결된 카드가 삭제됩니다. 계속할까요?",
          document.activeElement,
        ))
      )
        return true;
      if (a === "delete-all")
        await MomentBackend.deleteAllAccountRecords({
          confirmCardDeletion: true,
        });
      else if (current)
        await MomentBackend.deleteAccountRecord(current.id, {
          confirmCardDeletion: true,
        });
      if (epoch !== accountEpoch) return true;
      analysisCoordinator.cancelAllAnalyses();
      state.sessions = (await MomentBackend.fetchAccountRecords()).records;
      state.selected = null;
      state.currentEntryId = null;
      state.view = "write";
      if (deleted) {
        toast.hidden = false;
        toast.querySelector("#toast-copy").textContent = "기록을 삭제했어요.";
        toast.querySelector("[data-toast-undo]").onclick = async () => {
          try {
            if (epoch !== accountEpoch) return;
            await MomentBackend.importAccountRecords([deleted]);
            if (epoch !== accountEpoch) return;
            state.sessions = (
              await MomentBackend.fetchAccountRecords()
            ).records;
            toast.hidden = true;
            const restored = state.sessions.find((r) => r.id === deleted.id);
            if (restored) await analyzeAccountRecord(restored);
            render();
          } catch (error) {
            state.status = error.message;
            state.error = true;
            render();
          }
        };
      }
    }
  } catch (error) {
    if (epoch === accountEpoch) {
      state.error = true;
      state.status = error.message;
    }
  } finally {
    accountBusy = false;
    render();
  }
  return true;
}
