/**
 * JWT Access Token (in-memory only) + HttpOnly Refresh Cookie client for /api/auth/*
 * and authenticated API calls.
 */

let accessToken = null;
let refreshPromise = null;
let authEpoch = 0;
let sessionExpiredHandler = null;
let consentRequiredHandler = null;

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  authEpoch += 1;
  refreshPromise = null;
  accessToken = token || null;
}

export function clearAccessToken() {
  authEpoch += 1;
  refreshPromise = null;
  accessToken = null;
}

export function onSessionExpired(handler) {
  sessionExpiredHandler = typeof handler === "function" ? handler : null;
}

export function onConsentRequired(handler) {
  consentRequiredHandler = typeof handler === "function" ? handler : null;
}

function normalizeValidationItem(item) {
  const rawMsg = typeof item?.msg === "string" ? item.msg.trim() : "";
  const stripped = rawMsg
    .replace(/^Value error,\s*/i, "")
    .replace(/^Assertion failed,\s*/i, "")
    .trim();
  if (stripped && /[가-힣]/.test(stripped)) {
    return stripped;
  }
  const field = Array.isArray(item?.loc) ? String(item.loc.at(-1) || "") : "";
  if (field === "email") return "올바른 이메일 주소를 입력해 주세요.";
  if (field === "password") {
    return "비밀번호는 8자 이상 128자 이하로 입력해 주세요.";
  }
  if (field === "login_id") {
    return "아이디는 4~32자의 영문 소문자, 숫자, _, ., -만 사용할 수 있습니다.";
  }
  if (field === "consents" || field.startsWith("consent")) {
    return "필수 개인정보 및 민감정보 동의 항목을 확인해 주세요.";
  }
  if (field === "text") return "기록 내용을 확인해 주세요.";
  if (field === "record_id") return "기록 식별자 형식을 확인해 주세요.";
  if (field === "record_date") return "기록 날짜 형식을 확인해 주세요.";
  if (field === "expected_version" || field === "version") {
    return "기록 버전 정보를 확인해 주세요.";
  }
  return "입력한 내용을 다시 확인해 주세요.";
}

export function extractApiErrorMessage(
  body,
  fallback = "요청 처리 중 오류가 발생했어요.",
  status = 0,
) {
  if (body && typeof body === "object") {
    if (typeof body.detail === "string" && body.detail.trim()) {
      const cleaned = body.detail.replace(/^Value error,\s*/i, "").trim();
      if (/[가-힣]/.test(cleaned) || status < 500) return cleaned;
    }
    if (
      typeof body.detail?.message === "string" &&
      body.detail.message.trim()
    ) {
      return body.detail.message.trim();
    }
    if (Array.isArray(body.detail) && body.detail.length > 0) {
      return normalizeValidationItem(body.detail[0]);
    }
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message.trim();
    }
  }
  if (status === 502 || status === 503 || status === 504) {
    return "서버가 준비 중이거나 일시적으로 응답하지 않아요. 잠시 후 다시 시도해 주세요.";
  }
  if (status >= 500) {
    return "서버 처리 중 일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요.";
  }
  if (status === 401) return "로그인이 필요합니다.";
  if (status === 403) return "필수 개인정보 및 민감정보 동의 확인이 필요해요.";
  if (status === 413) return "전송할 내용이 허용 크기를 초과했어요.";
  if (status === 422) return "입력한 내용을 다시 확인해 주세요.";
  return fallback;
}

export async function parseResponseJson(response) {
  if (typeof response?.text === "function") {
    const raw = await response.text().catch(() => "");
    if (!raw || !raw.trim()) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof response?.json === "function") {
    return await response.json().catch(() => null);
  }
  return null;
}

export class ApiError extends Error {
  constructor(status, code, message, body = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

function wrapNetworkError(error) {
  if (error instanceof ApiError || error?.name === "AbortError") {
    throw error;
  }
  throw new ApiError(
    0,
    "NETWORK_ERROR",
    "네트워크 연결을 확인하고 다시 시도해 주세요.",
  );
}

export async function refreshSession({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== "function") {
    throw new ApiError(
      0,
      "FETCH_UNAVAILABLE",
      "네트워크 요청을 보낼 수 없는 환경이에요.",
    );
  }
  if (refreshPromise) return refreshPromise;

  const epochAtStart = authEpoch;
  let currentPromise;
  currentPromise = (async () => {
    let response;
    try {
      response = await fetchImpl("/api/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
      });
    } catch (error) {
      if (epochAtStart !== authEpoch) {
        throw new ApiError(401, "AUTH_SUPERSEDED", "인증 상태가 변경되었어요.");
      }
      wrapNetworkError(error);
    }
    const body = await parseResponseJson(response);
    if (epochAtStart !== authEpoch) {
      throw new ApiError(401, "AUTH_SUPERSEDED", "인증 상태가 변경되었어요.");
    }
    if (!response.ok) {
      accessToken = null;
      throw new ApiError(
        response.status,
        body?.code || body?.detail?.code || `HTTP_${response.status}`,
        extractApiErrorMessage(body, "로그인이 필요합니다.", response.status),
        body,
      );
    }
    if (
      !body ||
      typeof body !== "object" ||
      typeof body.access_token !== "string" ||
      !body.access_token ||
      !body.user
    ) {
      throw new ApiError(
        response.status,
        "INVALID_RESPONSE",
        "인증 응답 형식을 확인할 수 없어요.",
        body,
      );
    }
    accessToken = body.access_token;
    return body;
  })();

  refreshPromise = currentPromise;
  try {
    return await currentPromise;
  } finally {
    if (refreshPromise === currentPromise) {
      refreshPromise = null;
    }
  }
}

export async function authorizedFetch(
  url,
  options = {},
  { fetchImpl = globalThis.fetch, retryOn401 = true } = {},
) {
  if (typeof fetchImpl !== "function") {
    throw new ApiError(
      0,
      "FETCH_UNAVAILABLE",
      "네트워크 요청을 보낼 수 없는 환경이에요.",
    );
  }

  const send = async () => {
    const headers = new Headers(options.headers || {});
    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }
    try {
      return await fetchImpl(url, {
        ...options,
        headers,
        credentials: "include",
      });
    } catch (error) {
      wrapNetworkError(error);
    }
  };

  let response = await send();
  if (response.status === 401 && retryOn401) {
    let errBody = null;
    if (typeof response.clone === "function") {
      errBody = await parseResponseJson(response.clone());
    }
    if (errBody?.code !== "INVALID_PASSWORD") {
      try {
        await refreshSession({ fetchImpl });
        response = await send();
      } catch (error) {
        if (error?.code !== "AUTH_SUPERSEDED") {
          accessToken = null;
          await sessionExpiredHandler?.(error);
        }
        throw error;
      }
    }
  }

  if (response.status === 403 && consentRequiredHandler) {
    let errBody = null;
    if (typeof response.clone === "function") {
      errBody = await parseResponseJson(response.clone());
    }
    const errCode = errBody?.code || errBody?.detail?.code;
    if (errCode === "CONSENT_REQUIRED") {
      await consentRequiredHandler(
        new ApiError(
          403,
          "CONSENT_REQUIRED",
          extractApiErrorMessage(errBody, undefined, 403),
          errBody,
        ),
      );
    }
  }

  return response;
}

async function jsonRequest(
  url,
  options = {},
  { auth = false, fetchImpl = globalThis.fetch } = {},
) {
  const runner = auth
    ? (u, opts) => authorizedFetch(u, opts, { fetchImpl })
    : async (u, opts) => {
        try {
          return await fetchImpl(u, { ...opts, credentials: "include" });
        } catch (error) {
          wrapNetworkError(error);
        }
      };

  const response = await runner(url, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const body = await parseResponseJson(response);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.code || body?.detail?.code || `HTTP_${response.status}`,
      extractApiErrorMessage(
        body,
        "요청 처리 중 오류가 발생했어요.",
        response.status,
      ),
      body,
    );
  }
  if (body === null || typeof body !== "object") {
    throw new ApiError(
      response.status,
      "INVALID_RESPONSE",
      "서버 응답 형식을 확인할 수 없어요.",
      body,
    );
  }
  return body;
}

export async function fetchConsentPolicies({ fetchImpl = globalThis.fetch } = {}) {
  const data = await jsonRequest(
    "/api/auth/consent-policies",
    { method: "GET" },
    { auth: false, fetchImpl },
  );
  if (!Array.isArray(data)) {
    throw new ApiError(
      200,
      "INVALID_RESPONSE",
      "동의 약관 목록 형식을 확인할 수 없어요.",
      data,
    );
  }
  return data;
}

export async function registerAccount(
  { loginId, email, password, nickname = null, consents },
  { fetchImpl = globalThis.fetch } = {},
) {
  const data = await jsonRequest(
    "/api/auth/register",
    {
      method: "POST",
      body: JSON.stringify({
        login_id: loginId,
        email,
        password,
        nickname: nickname || null,
        consents,
      }),
    },
    { auth: false, fetchImpl },
  );
  setAccessToken(data?.access_token || null);
  return data;
}

export async function loginAccount(
  { loginId, password },
  { fetchImpl = globalThis.fetch } = {},
) {
  const data = await jsonRequest(
    "/api/auth/login",
    {
      method: "POST",
      body: JSON.stringify({
        login_id: loginId,
        password,
      }),
    },
    { auth: false, fetchImpl },
  );
  setAccessToken(data?.access_token || null);
  return data;
}

export async function logoutAccount({ fetchImpl = globalThis.fetch } = {}) {
  await jsonRequest(
    "/api/auth/logout",
    { method: "POST" },
    { auth: false, fetchImpl },
  );
  clearAccessToken();
}

export function fetchMe({ fetchImpl = globalThis.fetch } = {}) {
  return jsonRequest("/api/auth/me", { method: "GET" }, { auth: true, fetchImpl });
}

export async function submitConsents(
  consents,
  { fetchImpl = globalThis.fetch } = {},
) {
  const data = await jsonRequest(
    "/api/auth/consents",
    {
      method: "PUT",
      body: JSON.stringify({ consents }),
    },
    { auth: true, fetchImpl },
  );
  if (data?.access_token) {
    setAccessToken(data.access_token);
  }
  return data;
}

export async function withdrawAccount(
  password,
  { fetchImpl = globalThis.fetch } = {},
) {
  const data = await jsonRequest(
    "/api/auth/withdraw",
    {
      method: "POST",
      body: JSON.stringify({
        password,
        confirm_withdrawal: true,
      }),
    },
    { auth: true, fetchImpl },
  );
  clearAccessToken();
  return data;
}
