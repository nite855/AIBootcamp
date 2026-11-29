// Included inside the app closure. Server records never enter the legacy snapshot.
const serverMode =
  location.protocol !== "file:" && typeof MomentBackend !== "undefined";
let accountUser = null,
  accountEpoch = 0,
  accountBusy = false,
  accountError = "";
let consentPolicies = [],
  consentRequired = false,
  consentManualEdit = false,
  registerMode = false;
let accountMaxRecords = 100,
  pendingCreateId = null,
  pendingCreateText = "";
let accountDraftStore = null,
  openingAccountDrafts = null,
  sessionExpiring = null;
const pendingMemoryDrafts = new Map();
let accountFormDraft = { loginId: "", email: "", consents: null };
const analysisCoordinator = serverMode
  ? MomentBackend.createAnalysisCoordinator()
  : null;

function hasUnpersistedAccountDraft() {
  return pendingMemoryDrafts.size > 0;
}

function accountDraftSnapshot() {
  return {
    schemaVersion: 1,
    text: state.text,
    date: state.date || localDate(),
    currentEntryId: state.currentEntryId || null,
    baseVersion:
      state.currentEntryId &&
      Number.isSafeInteger(state.baseVersion) &&
      state.baseVersion >= 1
        ? state.baseVersion
        : null,
    savedText: state.savedText ?? null,
  };
}

function accountReset({ keepForm = false } = {}) {
  accountEpoch++;
  analysisCoordinator?.cancelAllAnalyses();
  clearTimeout(persistTimer);
  openingAccountDrafts = null;
  accountDraftStore?.close();
  accountDraftStore = null;
  accountUser = null;
  consentRequired = false;
  consentManualEdit = false;
  if (!keepForm) {
    registerMode = false;
    accountFormDraft = { loginId: "", email: "", consents: null };
  }
  generation = 0;
  savedGeneration = 0;
  savingRetry = false;
  lastStorageError = null;
  storageMessage = "자동 임시 보관";
  if (typeof hideUndo === "function") hideUndo();
  Object.assign(state, {
    sessions: [],
    text: "",
    savedText: null,
    currentEntryId: null,
    baseVersion: null,
    selected: null,
    revealed: {},
    pendingReveal: null,
    cardModal: null,
    mode: "real",
    view: "write",
    archiveTab: "records",
    date: localDate(),
    month: localDate().slice(0, 7),
    homeMonth: localDate().slice(0, 7),
    calendarWeek: DiaryStatistics.weekStart(localDate()),
    calendarDay: "",
    page: 0,
    search: "",
    favoritesOnly: false,
    sortOldest: false,
    emotionFilter: "",
    cardFilter: null,
    dateFilter: "",
    catalogType: "all",
    catalogParent: "all",
    catalogStage: null,
    catalogDetail: null,
    shareFrom: "record",
    shareFormat: "card",
    shareSentence: "",
    shareOpts: { quote: true, date: true, name: true, prob: false },
    editing: false,
    deleteConfirm: false,
    error: false,
    status: "",
    writeError: null,
  });
  storeReady = false;
  profile = MomentProfile.normalize(null);
  pendingCreateId = null;
  pendingCreateText = "";
}

async function handleSessionExpired(error) {
  if (sessionExpiring) return sessionExpiring;
  sessionExpiring = (async () => {
    const prevUser = accountUser;
    const prevStore = accountDraftStore;
    const hasUnsaved =
      Boolean(prevUser?.id) &&
      (generation !== savedGeneration || lastStorageError || !prevStore) &&
      (String(state.text || "").length > 0 || Boolean(state.currentEntryId));
    const capturedDraft = hasUnsaved ? accountDraftSnapshot() : null;
    clearTimeout(persistTimer);

    let savedToIndexedDB = false;
    let keptInMemory = false;
    if (prevUser?.id && capturedDraft) {
      let tempStore = null;
      try {
        const targetStore =
          prevStore ||
          (tempStore = MomentBackend.createAccountDrafts(
            window.indexedDB,
            prevUser.id,
          ));
        if (tempStore) await tempStore.load();
        await targetStore.save(capturedDraft);
        pendingMemoryDrafts.delete(prevUser.id);
        savedToIndexedDB = true;
      } catch {
        pendingMemoryDrafts.set(prevUser.id, structuredClone(capturedDraft));
        keptInMemory = true;
      } finally {
        tempStore?.close();
      }
    }

    accountReset();
    const baseMsg =
      error?.message || "로그인 세션이 만료되었어요. 다시 로그인해 주세요.";
    accountError = savedToIndexedDB
      ? `${baseMsg} 작성 중이던 초안은 이 기기에 안전하게 보관했어요.`
      : keptInMemory
        ? `${baseMsg} 초안 저장소에 보관하지 못한 내용은 이 탭을 닫지 않고 같은 계정으로 다시 로그인하면 복구돼요.`
        : baseMsg;
    loading = false;
    render();
  })();
  try {
    await sessionExpiring;
  } finally {
    sessionExpiring = null;
  }
}

async function handleConsentRequired(error) {
  if (!accountUser) return;
  try {
    await flushAccountDraft();
  } catch {
    /* Keep current memory draft in pendingMemoryDrafts if IndexedDB is unavailable. */
    if (accountUser?.id && String(state.text || "").length > 0) {
      pendingMemoryDrafts.set(
        accountUser.id,
        structuredClone(accountDraftSnapshot()),
      );
    }
  }
  try {
    const current = await MomentBackend.fetchMe();
    if (Array.isArray(current?.consents)) consentPolicies = current.consents;
  } catch {
    /* Fall back to existing policy list when /me cannot be reached. */
  }
  consentRequired = true;
  consentManualEdit = false;
  accountFormDraft.consents = null;
  accountError =
    error?.message || "최신 필수 개인정보 및 민감정보 처리 동의가 필요합니다.";
  render();
}

if (serverMode) {
  MomentBackend.onSessionExpired(handleSessionExpired);
  MomentBackend.onConsentRequired?.(handleConsentRequired);
}

function captureAccountFormInputs(formElement) {
  if (!formElement) return;
  const loginField = formElement.querySelector('[name="loginId"]');
  const emailField = formElement.querySelector('[name="email"]');
  if (loginField) accountFormDraft.loginId = loginField.value;
  if (emailField) accountFormDraft.email = emailField.value;
  const boxes = [...formElement.querySelectorAll('input[type="checkbox"][name^="consent:"]')];
  if (boxes.length) {
    accountFormDraft.consents = Object.fromEntries(
      boxes.map((box) => [box.name.slice("consent:".length), box.checked]),
    );
  }
}

function isConsentChecked(policy) {
  if (
    accountFormDraft.consents &&
    Object.prototype.hasOwnProperty.call(accountFormDraft.consents, policy.code)
  ) {
    return Boolean(accountFormDraft.consents[policy.code]);
  }
  return Boolean(policy.agreed && !policy.needs_reconsent);
}

function accountScreen() {
  if (!serverMode || (accountUser && !consentRequired)) return false;
  const passwordAuto = registerMode ? "new-password" : "current-password";
  const busy = accountBusy || loading;
  const heading = consentRequired
    ? "이용 동의 확인"
    : registerMode
      ? "회원가입"
      : "로그인";
  const subcopy = consentRequired
    ? "기록과 감정 카드를 안전하게 보관하기 위해 필수 동의 항목을 확인해 주세요."
    : registerMode
      ? "하루 한 편의 기록으로 나만의 감정 카드를 모아 보세요."
      : "남겨 둔 하루의 기록과 감정 카드를 내 계정에서 이어 보세요.";
  const modeSwitch = consentRequired
    ? ""
    : `<div class="account-switch" role="group" aria-label="계정 시작 방식"><button type="button"${registerMode ? ' id="account-toggle"' : ""} class="account-tab" aria-pressed="${!registerMode}" ${busy ? "disabled" : ""}>로그인</button><button type="button"${registerMode ? "" : ' id="account-toggle"'} class="account-tab" aria-pressed="${registerMode}" ${busy ? "disabled" : ""}>회원가입</button></div>`;
  const fields = consentRequired
    ? ""
    : `<div class="account-fields"><label class="account-field"><span class="account-label">아이디</span><input name="loginId" autocomplete="username" placeholder="${registerMode ? "영문 소문자·숫자 4~32자" : "아이디를 입력해 주세요"}" value="${E(accountFormDraft.loginId)}" required></label>${registerMode ? `<label class="account-field"><span class="account-label">이메일</span><input name="email" type="email" autocomplete="email" placeholder="name@example.com" value="${E(accountFormDraft.email)}" required></label>` : ""}<label class="account-field"><span class="account-label">비밀번호</span><input name="password" type="password" autocomplete="${passwordAuto}" placeholder="${registerMode ? "비밀번호 8자 이상" : "비밀번호를 입력해 주세요"}" required></label></div>`;
  const consents =
    registerMode || consentRequired
      ? `<div class="consent-group" role="group" aria-labelledby="consent-group-title"><div class="consent-group-head"><strong id="consent-group-title">개인정보 및 민감정보 처리 동의</strong><small>필수 항목에 동의하면 기록 저장과 감정 읽기를 이용할 수 있어요</small></div><div class="consent-list">${consentPolicies.map((p) => `<div class="consent-card"><label class="consent-item"><input type="checkbox" name="consent:${E(p.code)}" ${p.is_required ? "required" : ""} ${isConsentChecked(p) ? "checked" : ""}><span class="consent-copy"><span class="consent-title-row"><strong>${E(p.title)}</strong><em class="consent-badge ${p.is_required ? "is-required" : "is-optional"}">${p.is_sensitive ? `${p.is_required ? "필수" : "선택"} · 민감정보` : p.is_required ? "필수" : "선택"}</em></span><small>${E(p.summary)}</small></span></label><details class="consent-details"><summary>동의 내용 보기</summary><div class="consent-details-body"><p>${E(p.purpose)}</p><p>${E(p.items)}</p><p>${E(p.retention_period)}</p><p>${E(p.refusal_notice)}</p></div></details></div>`).join("")}</div></div>`
      : "";
  const secondaryActions = consentRequired
    ? `<div class="account-secondary-actions">${consentManualEdit ? `<button id="account-consent-cancel" type="button" class="quiet" ${busy ? "disabled" : ""}>설정으로 돌아가기</button>` : ""}<button id="account-toggle" type="button" class="quiet" ${busy ? "disabled" : ""}>로그아웃</button></div>`
    : "";
  document.title = `${consentRequired ? "이용 동의" : registerMode ? "회원가입" : "로그인"} · 오늘의 모먼트`;
  app.innerHTML = `<div class="shell account-shell"><main id="main-content" class="workspace account-workspace"><div class="account-stage"><section class="panel account-panel" aria-labelledby="account-heading"><div class="account-brand" aria-label="오늘의 모먼트"><span class="brand-dot" aria-hidden="true"></span><span class="brand-word">moment</span><span class="account-brand-sub">오늘의 모먼트</span></div>${modeSwitch}<div class="account-head"><h1 id="account-heading">${heading}</h1><p class="account-subcopy">${subcopy}</p></div><form id="account-form">${fields}${consents}<p class="account-alert" role="alert">${E(accountError)}</p><button type="submit" class="primary account-submit" ${busy ? "disabled" : ""}>${consentRequired ? "동의하고 계속" : registerMode ? "가입하기" : "로그인"}</button></form>${secondaryActions}</section></div></main></div>`;

  const cancelBtn = app.querySelector("#account-consent-cancel");
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      if (accountBusy || loading) return;
      consentRequired = false;
      consentManualEdit = false;
      accountFormDraft.consents = null;
      accountError = "";
      render();
    };
  }

  app.querySelector("#account-toggle").onclick = async () => {
    const formEl = app.querySelector("#account-form");
    captureAccountFormInputs(formEl);
    if (consentRequired) {
      await accountAction("account-logout");
      return;
    }
    if (accountBusy || loading) return;
    if (registerMode) {
      registerMode = false;
      accountFormDraft.consents = null;
      accountError = "";
      render();
      return;
    }
    accountBusy = true;
    app.querySelectorAll("input, button").forEach((control) => {
      control.disabled = true;
    });
    try {
      consentPolicies = await MomentBackend.fetchConsentPolicies();
      registerMode = true;
      accountFormDraft.consents = null;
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
    captureAccountFormInputs(event.target);
    const form = new FormData(event.target);
    const submittingConsent = consentRequired;
    const submittingRegister = registerMode;
    accountBusy = true;
    accountError = "";
    event.target.querySelector("button").disabled = true;
    try {
      const consents = consentPolicies.map((p) => ({
        code: p.code,
        version: p.version,
        agreed: form.has("consent:" + p.code),
      }));
      const payload = submittingConsent
        ? await MomentBackend.submitConsents(consents)
        : submittingRegister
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
      if (!submittingConsent) {
        accountReset({ keepForm: true });
        registerMode = submittingRegister;
      }
      accountError = error.message;
    } finally {
      accountBusy = false;
      render();
    }
  };
  return true;
}

function applyRestoredAccountDraft(value) {
  if (!value) return;
  const today = localDate();
  const restoredDate = value.date || today;
  const restoredText = value.text ?? "";
  const restoredSavedText = value.savedText ?? null;
  const linked = value.currentEntryId
    ? state.sessions.find((r) => r.id === value.currentEntryId)
    : null;
  const hasUnsavedChanges =
    Boolean(String(restoredText).trim()) &&
    (restoredSavedText === null ||
      String(restoredText).trim() !== String(restoredSavedText).trim());

  state.date = restoredDate;
  if (!value.currentEntryId) {
    Object.assign(state, {
      text: restoredText,
      currentEntryId: null,
      baseVersion: null,
      savedText: null,
    });
  } else if (!linked) {
    Object.assign(state, {
      text: hasUnsavedChanges ? restoredText : "",
      currentEntryId: null,
      baseVersion: null,
      savedText: null,
    });
    if (hasUnsavedChanges) {
      state.status =
        "연결된 기록이 삭제되어 작성 중이던 내용을 새 초안으로 남겨 두었어요.";
    }
  } else if (!hasUnsavedChanges) {
    if (!String(restoredText).trim()) {
      Object.assign(state, {
        text: "",
        currentEntryId: null,
        baseVersion: null,
        savedText: null,
      });
    } else {
      Object.assign(state, {
        text: linked.text,
        currentEntryId: linked.id,
        baseVersion: linked.version,
        savedText: linked.text,
      });
    }
  } else if (
    value.baseVersion !== null &&
    value.baseVersion !== undefined &&
    value.baseVersion !== linked.version
  ) {
    Object.assign(state, {
      text: restoredText,
      currentEntryId: null,
      baseVersion: null,
      savedText: null,
      status:
        "다른 기기나 탭에서 기록이 변경됐어요. 작성 중이던 초안은 그대로 남겨 두었어요.",
    });
  } else {
    Object.assign(state, {
      text: restoredText,
      currentEntryId: linked.id,
      baseVersion: value.baseVersion ?? linked.version,
      savedText: restoredSavedText ?? linked.text,
    });
  }

  if (typeof rollDate === "function") rollDate();
}

async function ensureAccountDraftStore() {
  if (!accountUser || consentRequired) {
    throw Error("로그인이 필요해요.");
  }
  if (accountDraftStore) return accountDraftStore;
  if (openingAccountDrafts) return openingAccountDrafts;

  const epoch = accountEpoch;
  const userId = accountUser.id;
  const attempt = (async () => {
    const candidate = MomentBackend.createAccountDrafts(
      window.indexedDB,
      userId,
    );
    let stored;
    try {
      stored = await candidate.load();
    } catch (error) {
      candidate.close();
      throw error;
    }
    if (epoch !== accountEpoch || accountUser?.id !== userId) {
      candidate.close();
      throw Error("계정 상태가 변경되었어요.");
    }
    if (
      generation !== savedGeneration &&
      stored &&
      stored.text &&
      stored.text !== state.text
    ) {
      candidate.close();
      throw Error(
        "보관된 초안이 있어요. 현재 내용을 복사한 뒤 새로고침해 주세요.",
      );
    }
    accountDraftStore = candidate;
    storeReady = true;
    if (generation === savedGeneration && stored) {
      applyRestoredAccountDraft(stored);
    }
    return candidate;
  })();

  const cleanup = () => {
    if (openingAccountDrafts === attempt) openingAccountDrafts = null;
  };
  attempt.then(cleanup, cleanup);
  openingAccountDrafts = attempt;
  return attempt;
}

async function restoreAccountDrafts() {
  if (!accountUser || consentRequired) {
    await accountRestore();
    return;
  }
  savingRetry = true;
  syncWriteControls();
  try {
    await ensureAccountDraftStore();
    if (generation !== savedGeneration) {
      await persist();
    } else {
      lastStorageError = null;
      state.error = false;
      state.status = "";
      showStorage("자동 임시 보관");
    }
  } catch (error) {
    storeReady = false;
    lastStorageError = error.message;
    state.error = true;
    state.status = error.message;
    showStorage(error.message);
  } finally {
    savingRetry = false;
    loading = false;
    render();
  }
}

async function applyAccount(payload) {
  const switchingUser = accountUser && accountUser.id !== payload.user?.id;
  if (switchingUser) accountReset();
  accountUser = payload.user;
  accountError = "";
  consentManualEdit = false;
  accountFormDraft = { loginId: "", email: "", consents: null };
  profile = MomentProfile.load(profileStorage);
  try {
    if (!profileStorage?.getItem("moment-card:profile-v1")) {
      profile = MomentProfile.normalize({ name: accountUser.nickname });
    }
  } catch {
    /* Display defaults when browser preferences are unavailable. */
  }
  consentRequired = Boolean(payload.consent_required);
  consentPolicies = payload.consents || [];
  if (consentRequired) return;

  const epoch = accountEpoch;
  const data = await MomentBackend.fetchAccountRecords();
  if (epoch !== accountEpoch) return;
  state.sessions = data.records;
  accountMaxRecords = data.maxRecords;
  state.date = localDate();

  const memoryFallback = pendingMemoryDrafts.get(accountUser.id) || null;
  try {
    accountDraftStore?.close();
    accountDraftStore = null;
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
    storeReady = true;
    lastStorageError = null;
    if (memoryFallback) {
      applyRestoredAccountDraft(memoryFallback);
      markChanged();
      await persist();
    } else if (value) {
      applyRestoredAccountDraft(value);
      showStorage("자동 임시 보관");
    } else {
      showStorage("자동 임시 보관");
    }
  } catch (error) {
    storeReady = false;
    if (memoryFallback) {
      applyRestoredAccountDraft(memoryFallback);
      generation++;
    }
    lastStorageError = "초안을 불러오지 못했어요. " + error.message;
    state.status = lastStorageError;
    state.error = true;
    showStorage(lastStorageError);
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
      if (epoch !== accountEpoch) return;
      if (result.status === 404 || result.status === 409) {
        try {
          const refreshed = await MomentBackend.fetchAccountRecords();
          if (epoch === accountEpoch) {
            state.sessions = refreshed.records;
          }
        } catch {
          /* Keep existing records if refresh lookup fails. */
        }
        state.status = analysis.message;
        state.error = true;
        render();
        return;
      }
      current.analysis =
        result.errorCode === "MODEL_NOT_READY"
          ? { status: "pending", message: analysis.message, retryable: true }
          : analysis;
      state.status =
        analysis.status === "valid"
          ? "감정 카드를 열었어요."
          : analysis.message;
      state.error = analysis.status === "error";
      render();
    },
  });
}

async function flushAccountDraft() {
  if (
    (generation !== savedGeneration || lastStorageError || !accountDraftStore) &&
    (String(state.text || "").length > 0 || Boolean(state.currentEntryId))
  ) {
    if (!(await persist())) {
      throw Error(
        lastStorageError ||
          "초안을 보관하지 못했어요. 내용을 복사한 뒤 다시 시도해 주세요.",
      );
    }
  }
}

async function accountAction(a) {
  if (!serverMode) return false;
  if (a === "retry-save") {
    await restoreAccountDrafts();
    return true;
  }
  if (a === "account-consents") {
    try {
      await flushAccountDraft();
      const current = await MomentBackend.fetchMe();
      consentPolicies = current.consents;
      consentRequired = true;
      consentManualEdit = !current.consent_required;
      accountFormDraft.consents = null;
      accountError = "";
    } catch (error) {
      state.status = error.message;
      state.error = true;
    }
    render();
    return true;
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
        const withdrawnId = accountUser?.id;
        await MomentBackend.withdrawAccount(
          dialog.querySelector("input").value,
        );
        let cleanupWarning = "";
        if (withdrawnId) {
          pendingMemoryDrafts.delete(withdrawnId);
          try {
            window.localStorage.removeItem(
              "moment-card:profile-v1:" + withdrawnId,
            );
          } catch {
            /* Ignore localStorage cleanup errors. */
          }
          let tempCleanup = null;
          try {
            const target =
              accountDraftStore ||
              (tempCleanup = MomentBackend.createAccountDrafts(
                window.indexedDB,
                withdrawnId,
              ));
            await target.clear();
          } catch {
            cleanupWarning =
              "계정은 삭제됐지만 이 기기의 초안 보관함을 확인해 주세요.";
          } finally {
            tempCleanup?.close();
          }
        }
        accountReset();
        accountError = cleanupWarning;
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
      if (!consentRequired) await flushAccountDraft();
      await MomentBackend.logoutAccount();
      accountReset();
      accountError = "";
    } catch (error) {
      state.status = error.message;
      state.error = true;
      if (consentRequired) accountError = error.message;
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
  if (a === "save" && rollDate()) {
    render();
    return true;
  }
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
      if (epoch === accountEpoch) {
        const refreshed = await MomentBackend.fetchAccountRecords();
        if (epoch === accountEpoch) {
          state.sessions = refreshed.records;
          accountMaxRecords = refreshed.maxRecords;
        }
      }
      state.error = false;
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
      try {
        DiaryCore.validate([{ text }]);
      } catch (validationError) {
        if (a === "save") {
          state.error = true;
          state.status = state.writeError = saveErrorText(
            validationError.message,
          );
          render();
          document.getElementById("diary-text")?.focus();
          return true;
        }
        throw validationError;
      }
      const previous = a === "save" ? todayRealRecord() : current;
      const willReplaceToday =
        Boolean(previous) &&
        a === "save" &&
        state.currentEntryId !== previous.id &&
        String(text || "").trim() !== String(previous.text || "").trim();
      if (state.mode === "example") {
        const replaceCopy = willReplaceToday
          ? ` 오늘 이미 남긴 기록("${firstLine(previous.text, 24)}")이 지금 쓴 내용으로 바뀌고, 카드도 다시 봉인돼요.`
          : "";
        if (
          !(await confirmAction(
            `예시 모드를 끄고 지금 쓴 내용을 현재 계정의 실제 기록으로 저장합니다. 예시 기록은 실제 기록에 섞이지 않아요.${replaceCopy}`,
            document.activeElement,
            {
              title: "실제 기록으로 저장",
              accept: willReplaceToday ? "바꿔서 저장" : "실제 기록으로 저장",
            },
          ))
        )
          return true;
        state.mode = "real";
      } else if (
        willReplaceToday &&
        !(await confirmAction(
          `오늘 이미 남긴 기록("${firstLine(previous.text, 24)}")이 지금 쓴 내용으로 바뀌고, 카드도 다시 봉인돼요. 이전 내용은 되돌릴 수 없어요.`,
          document.activeElement,
          { title: "오늘 기록 바꾸기", accept: "바꿔서 저장" },
        ))
      )
        return true;

      if (!previous && (!pendingCreateId || pendingCreateText !== text)) {
        pendingCreateId = MomentRecordId.create();
        pendingCreateText = text;
      }
      const expectedVersion =
        previous &&
        a === "save" &&
        state.currentEntryId === previous.id &&
        Number.isSafeInteger(state.baseVersion)
          ? state.baseVersion
          : previous?.version;
      let saved;
      try {
        saved = previous
          ? await MomentBackend.updateAccountRecord(previous.id, {
              text,
              recordDate: previous.recordDate,
              expectedVersion,
            })
          : await MomentBackend.createAccountRecord({
              id: pendingCreateId,
              text,
              recordDate: localDate(),
            });
      } catch (error) {
        let records = null;
        try {
          const fetched = await MomentBackend.fetchAccountRecords();
          records = fetched.records;
          if (epoch === accountEpoch) {
            state.sessions = records;
            accountMaxRecords = fetched.maxRecords;
          }
        } catch {
          /* Preserve original save error when background list refresh fails. */
        }
        if (records) {
          saved = records.find(
            (r) =>
              r.id === (previous?.id || pendingCreateId) &&
              r.text === text &&
              r.recordDate === (previous?.recordDate || localDate()),
          );
          if (
            !saved &&
            a === "save" &&
            previous &&
            error?.code === "RECORD_VERSION_CONFLICT"
          ) {
            const latest = records.find((r) => r.id === previous.id);
            if (latest && latest.version !== expectedVersion) {
              state.currentEntryId = null;
              state.baseVersion = null;
              state.savedText = null;
            }
          }
        }
        if (!saved) throw error;
      }
      if (epoch !== accountEpoch) return true;
      pendingCreateId = null;
      pendingCreateText = "";
      const index = state.sessions.findIndex((r) => r.id === saved.id);
      if (index < 0) state.sessions.push(saved);
      else state.sessions[index] = saved;
      state.selected = saved.id;
      state.editing = false;
      state.error = false;
      state.writeError = null;
      if (a === "save") {
        state.currentEntryId = saved.id;
        state.baseVersion = saved.version;
        state.savedText = text;
        state.date = localDate();
        markChanged();
        void persist();
        state.status = "기록을 저장했어요. 감정을 읽고 있어요.";
        openSavedCard();
      } else {
        if (state.currentEntryId === saved.id) {
          state.text = text;
          state.savedText = text;
          state.baseVersion = saved.version;
          markChanged();
          void persist();
        }
        state.status = "기록을 수정했어요. 감정을 읽고 있어요.";
      }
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
      const confirmCopy =
        a === "delete-all"
          ? `내 계정의 기록 ${state.sessions.length}편과 연결된 카드, 작성 중인 초안을 모두 삭제해요. 되돌릴 수 없어요.`
          : impact?.will_relock_card
            ? "마지막 연결 기록이라 카드가 다시 잠겨요. 삭제할까요?"
            : "기록과 연결된 카드가 삭제됩니다. 계속할까요?";
      if (
        !(await confirmAction(
          confirmCopy,
          document.activeElement,
          a === "delete-all"
            ? { title: "모든 기록 삭제", accept: "모두 삭제" }
            : undefined,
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
      if (a === "delete-all") analysisCoordinator.cancelAllAnalyses();
      else if (deleted) analysisCoordinator.cancelRecordAnalysis(deleted.id);
      const refreshed = await MomentBackend.fetchAccountRecords();
      if (epoch !== accountEpoch) return true;
      state.sessions = refreshed.records;
      accountMaxRecords = refreshed.maxRecords;
      state.selected = null;
      if (a === "delete-all") {
        state.text = "";
        state.savedText = null;
        state.currentEntryId = null;
        state.baseVersion = null;
        markChanged();
        void persist();
        state.status = "모든 기록과 초안을 삭제했어요.";
      } else if (deleted && state.currentEntryId === deleted.id) {
        state.currentEntryId = null;
        state.savedText = null;
        state.baseVersion = null;
        markChanged();
        void persist();
      }
      state.view =
        a === "delete-all" || state.entryFrom === "write" ? "write" : "history";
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
