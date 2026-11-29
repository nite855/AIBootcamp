const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "..");

async function loadClients() {
  const authMod = await import(
    pathToFileURL(path.join(ROOT, "src/services/authClient.mjs")).href
  );
  const recordsMod = await import(
    pathToFileURL(path.join(ROOT, "src/services/recordsClient.mjs")).href
  );
  return { authMod, recordsMod };
}

test("authClient stores access token in memory, retries 401 via refresh, and clears on logout", async () => {
  const { authMod } = await loadClients();
  authMod.clearAccessToken();

  let callIndex = 0;
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push({
      url,
      method: init.method,
      auth: init.headers?.get?.("Authorization") || null,
      credentials: init.credentials,
    });
    callIndex += 1;
    if (url === "/api/auth/login") {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            access_token: "token-1",
            expires_in: 900,
            consent_required: false,
            missing_required_codes: [],
            user: {
              id: "u1",
              login_id: "alice01",
              email: "a@example.com",
              nickname: "alice01",
              is_adult_14_plus: true,
              created_at: "2026-11-17T00:00:00Z",
            },
            consents: [],
          };
        },
      };
    }
    if (url === "/api/records" && callIndex === 2) {
      return {
        ok: false,
        status: 401,
        async json() {
          return { detail: "expired" };
        },
      };
    }
    if (url === "/api/auth/refresh") {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            access_token: "token-2",
            expires_in: 900,
            consent_required: false,
            missing_required_codes: [],
            user: {
              id: "u1",
              login_id: "alice01",
              email: "a@example.com",
              nickname: "alice01",
              is_adult_14_plus: true,
              created_at: "2026-11-17T00:00:00Z",
            },
            consents: [],
          };
        },
      };
    }
    if (url === "/api/records" && callIndex === 4) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { records: [], total_count: 0, max_records: 100 };
        },
      };
    }
    if (url === "/api/auth/logout") {
      return {
        ok: true,
        status: 200,
        async json() {
          return { message: "ok" };
        },
      };
    }
    throw new Error(`Unexpected call: ${url} #${callIndex}`);
  };

  await authMod.loginAccount(
    { loginId: "alice01", password: "Password123!" },
    { fetchImpl: fakeFetch },
  );
  assert.equal(authMod.getAccessToken(), "token-1");

  const res = await authMod.authorizedFetch(
    "/api/records",
    { method: "GET" },
    { fetchImpl: fakeFetch },
  );
  assert.equal(res.status, 200);
  assert.equal(authMod.getAccessToken(), "token-2");
  assert.equal(calls[3].auth, "Bearer token-2");
  assert.equal(calls[2].credentials, "include");

  await authMod.logoutAccount({ fetchImpl: fakeFetch });
  assert.equal(authMod.getAccessToken(), null);
});

test("recordsClient sends confirm_card_deletion flag and normalizes server record DTO", async () => {
  const { authMod, recordsMod } = await loadClients();
  authMod.setAccessToken("token-ok");

  const requests = [];
  const fakeFetch = async (url, init = {}) => {
    requests.push({ url, method: init.method });
    if (url.startsWith("/api/records?") || url === "/api/records") {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            total_count: 1,
            max_records: 100,
            records: [
              {
                id: "rec-1",
                db_id: "uuid-1",
                text: "좋은 하루",
                record_date: "2026-11-17",
                version: 1,
                favorite: true,
                created_at: "2026-11-17T01:00:00Z",
                updated_at: "2026-11-17T01:00:00Z",
                analysis: { status: "pending" },
              },
            ],
          };
        },
      };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          deleted_record_id: "rec-1",
          deleted_card_unlock: true,
          relocked_card_key: "pos_1:2",
        };
      },
    };
  };

  const list = await recordsMod.fetchAccountRecords({ fetchImpl: fakeFetch });
  assert.equal(list.maxRecords, 100);
  assert.equal(list.records[0].recordDate, "2026-11-17");
  assert.equal(list.records[0].favorite, true);

  await recordsMod.deleteAccountRecord(
    "rec-1",
    { confirmCardDeletion: true },
    { fetchImpl: fakeFetch },
  );
  assert.equal(requests[1].url, "/api/records/rec-1?confirm_card_deletion=true");
  assert.equal(requests[1].method, "DELETE");
  authMod.clearAccessToken();
});

test("concurrent 401s share one refresh, stale refresh loses to logout/other login, and wrong withdraw password skips refresh", async () => {
  const { authMod } = await loadClients();
  authMod.setAccessToken("expired-token");

  let refreshCount = 0;
  let expiredEvents = 0;
  authMod.onSessionExpired(() => {
    expiredEvents += 1;
  });

  const failingRefreshFetch = async (url) => {
    if (url === "/api/auth/refresh") {
      refreshCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return new Response(
        JSON.stringify({ code: "REFRESH_TOKEN_EXPIRED", detail: "만료됨" }),
        { status: 401 },
      );
    }
    return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
  };

  const [r1, r2, r3] = await Promise.allSettled([
    authMod.authorizedFetch("/api/records", {}, { fetchImpl: failingRefreshFetch }),
    authMod.authorizedFetch("/api/cards", {}, { fetchImpl: failingRefreshFetch }),
    authMod.authorizedFetch("/api/auth/me", {}, { fetchImpl: failingRefreshFetch }),
  ]);
  assert.equal(r1.status, "rejected");
  assert.equal(r2.status, "rejected");
  assert.equal(r3.status, "rejected");
  assert.equal(refreshCount, 1, "concurrent 401s must issue only one refresh");
  assert.ok(expiredEvents >= 1);

  // Race: refresh in flight for Account A while Account B logs in -> Account B's token must win
  let resolveRefresh;
  const raceFetch = async (url) => {
    if (url === "/api/auth/refresh") {
      return new Promise((resolve) => {
        resolveRefresh = () =>
          resolve(
            new Response(
              JSON.stringify({
                access_token: "stale-token-a",
                expires_in: 900,
                consent_required: false,
                missing_required_codes: [],
                user: { id: "u-a", nickname: "A" },
                consents: [],
              }),
              { status: 200 },
            ),
          );
      });
    }
    if (url === "/api/auth/login") {
      return new Response(
        JSON.stringify({
          access_token: "fresh-token-b",
          expires_in: 900,
          consent_required: false,
          missing_required_codes: [],
          user: { id: "u-b", nickname: "B" },
          consents: [],
        }),
        { status: 200 },
      );
    }
    throw new Error("unexpected url " + url);
  };

  const inflightRefresh = authMod.refreshSession({ fetchImpl: raceFetch });
  await authMod.loginAccount(
    { loginId: "bob01", password: "Password123!" },
    { fetchImpl: raceFetch },
  );
  assert.equal(authMod.getAccessToken(), "fresh-token-b");
  resolveRefresh();
  await assert.rejects(() => inflightRefresh, { code: "AUTH_SUPERSEDED" });
  assert.equal(authMod.getAccessToken(), "fresh-token-b");

  // Wrong withdraw password (401 INVALID_PASSWORD) must NOT call refresh or clear Account B's token
  let withdrawRefreshCalled = false;
  await assert.rejects(
    () =>
      authMod.withdrawAccount("wrong", {
        fetchImpl: async (url) => {
          if (url === "/api/auth/refresh") withdrawRefreshCalled = true;
          return new Response(
            JSON.stringify({
              code: "INVALID_PASSWORD",
              detail: "비밀번호가 일치하지 않습니다.",
            }),
            { status: 401 },
          );
        },
      }),
    /비밀번호가 일치하지 않습니다/,
  );
  assert.equal(withdrawRefreshCalled, false);
  assert.equal(authMod.getAccessToken(), "fresh-token-b");

  // Failed logout (502 HTML page) keeps access token intact and surfaces Korean guidance
  await assert.rejects(
    () =>
      authMod.logoutAccount({
        fetchImpl: async () =>
          new Response("<html><body>502 Bad Gateway</body></html>", {
            status: 502,
          }),
      }),
    /서버가 준비 중이거나 일시적으로 응답하지 않아요/,
  );
  assert.equal(authMod.getAccessToken(), "fresh-token-b");

  authMod.onSessionExpired(null);
  authMod.clearAccessToken();
});

test("HTML error pages, empty bodies, invalid JSON, structured 403 and Pydantic 422 produce Korean messages", async () => {
  const { authMod, recordsMod } = await loadClients();
  authMod.setAccessToken("tok-valid");

  let consentNotice = null;
  authMod.onConsentRequired((err) => {
    consentNotice = err;
  });

  // 1. Structured 403 CONSENT_REQUIRED
  await assert.rejects(
    () =>
      recordsMod.fetchAccountRecords({
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              detail: {
                code: "CONSENT_REQUIRED",
                message: "최신 필수 개인정보 및 민감정보 처리 동의가 필요합니다.",
                missing_required_codes: ["privacy_collection"],
              },
            }),
            { status: 403 },
          ),
      }),
    /최신 필수 개인정보 및 민감정보 처리 동의가 필요합니다/,
  );
  assert.equal(consentNotice?.code, "CONSENT_REQUIRED");

  // 2. Pydantic 422 array with English email error and Value error prefix
  await assert.rejects(
    () =>
      authMod.registerAccount(
        {
          loginId: "alice",
          email: "not-an-email",
          password: "Password123!",
          consents: [],
        },
        {
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                detail: [
                  {
                    type: "value_error",
                    loc: ["body", "email"],
                    msg: "value is not a valid email address: An email address must have an @-sign.",
                  },
                ],
              }),
              { status: 422 },
            ),
        },
      ),
    /올바른 이메일 주소를 입력해 주세요/,
  );

  // 3. Empty 200 body / broken JSON -> Korean INVALID_RESPONSE
  for (const raw of ["", "{broken-json", "<html>not json</html>"]) {
    await assert.rejects(
      () =>
        recordsMod.fetchAccountRecords({
          fetchImpl: async () => new Response(raw, { status: 200 }),
        }),
      /서버 응답 형식을 확인할 수 없어요/,
    );
  }

  authMod.onConsentRequired(null);
  authMod.clearAccessToken();
});
