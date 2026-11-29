import {
  ApiError,
  authorizedFetch,
  extractApiErrorMessage,
  parseResponseJson,
} from "./authClient.mjs";
import {
  evaluateCardProbabilities,
  CARD_POLICY_VERSION,
} from "../domain/cardPolicy.mjs";

function mapAnalysisFromServer(analysis) {
  if (!analysis || analysis.status === "pending") {
    return { status: "pending" };
  }
  if (analysis.status === "error") {
    return {
      status: "error",
      version: analysis.version,
      errorCode: analysis.error_code || "ANALYSIS_ERROR",
      message: analysis.message || "분석을 완료하지 못했어요.",
    };
  }
  if (
    analysis.status !== "valid" ||
    analysis.truncated !== false ||
    analysis.card_policy_version !== CARD_POLICY_VERSION
  ) {
    throw new ApiError(200, "INVALID_RESPONSE", "분석 결과 형식을 확인할 수 없어요.");
  }
  const card = evaluateCardProbabilities(analysis.probabilities);
  if (card.card_key !== analysis.card_key || card.card_stage !== analysis.card_stage) {
    throw new ApiError(200, "INVALID_RESPONSE", "카드 결과가 일치하지 않아요.");
  }
  return {
    status: "valid",
    version: analysis.version,
    taxonomy_version: analysis.taxonomy_version,
    model_version: analysis.model_version || "unknown",
    probabilities: analysis.probabilities,
    truncated: analysis.truncated,
    dominant_emotion: analysis.dominant_emotion,
    dominant_ratio: analysis.dominant_ratio,
    ties: analysis.ties,
    card_stage: analysis.card_stage,
    card_key: analysis.card_key,
    card_policy_version: analysis.card_policy_version,
  };
}

export function normalizeServerRecord(row) {
  if (
    !row ||
    typeof row.id !== "string" ||
    typeof row.text !== "string" ||
    !Number.isSafeInteger(row.version) ||
    row.version < 1 ||
    typeof row.record_date !== "string"
  ) {
    throw new ApiError(200, "INVALID_RESPONSE", "기록 형식을 확인할 수 없어요.");
  }
  return {
    id: row.id,
    dbId: row.db_id,
    text: row.text,
    recordDate: row.record_date,
    version: row.version,
    favorite: Boolean(row.favorite),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    analysis: mapAnalysisFromServer(row.analysis),
  };
}

async function apiJson(url, options = {}, { fetchImpl = globalThis.fetch } = {}) {
  const response = await authorizedFetch(
    url,
    {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    },
    { fetchImpl },
  );
  const body = await parseResponseJson(response);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.code || body?.detail?.code || `HTTP_${response.status}`,
      extractApiErrorMessage(
        body,
        "서버 요청 처리에 실패했어요.",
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

export async function fetchAccountRecords({ fetchImpl = globalThis.fetch } = {}) {
  const data = await apiJson("/api/records", { method: "GET" }, { fetchImpl });
  if (!Array.isArray(data?.records)) {
    throw new ApiError(200, "INVALID_RESPONSE", "기록 목록을 확인할 수 없어요.");
  }
  return {
    records: data.records.map(normalizeServerRecord),
    totalCount: data?.total_count ?? 0,
    maxRecords: data?.max_records ?? 100,
  };
}

export async function createAccountRecord(
  { id, text, recordDate, favorite = false },
  { fetchImpl = globalThis.fetch } = {},
) {
  const row = await apiJson(
    "/api/records",
    {
      method: "POST",
      body: JSON.stringify({
        record_id: id,
        text,
        record_date: recordDate,
        favorite,
      }),
    },
    { fetchImpl },
  );
  return normalizeServerRecord(row);
}

export async function updateAccountRecord(
  recordId,
  { text, recordDate, expectedVersion },
  { fetchImpl = globalThis.fetch } = {},
) {
  const row = await apiJson(
    `/api/records/${encodeURIComponent(recordId)}`,
    {
      method: "PUT",
      body: JSON.stringify({
        text,
        record_date: recordDate,
        ...(expectedVersion === undefined ? {} : { expected_version: expectedVersion }),
      }),
    },
    { fetchImpl },
  );
  return normalizeServerRecord(row);
}

export async function setAccountRecordFavorite(
  recordId,
  favorite,
  { fetchImpl = globalThis.fetch } = {},
) {
  const row = await apiJson(
    `/api/records/${encodeURIComponent(recordId)}/favorite`,
    {
      method: "PATCH",
      body: JSON.stringify({ favorite: Boolean(favorite) }),
    },
    { fetchImpl },
  );
  return normalizeServerRecord(row);
}

export function fetchDeleteImpact(recordId, { fetchImpl = globalThis.fetch } = {}) {
  return apiJson(
    `/api/records/${encodeURIComponent(recordId)}/delete-impact`,
    { method: "GET" },
    { fetchImpl },
  );
}

export function deleteAccountRecord(
  recordId,
  { confirmCardDeletion = false } = {},
  { fetchImpl = globalThis.fetch } = {},
) {
  const qs = confirmCardDeletion ? "?confirm_card_deletion=true" : "";
  return apiJson(
    `/api/records/${encodeURIComponent(recordId)}${qs}`,
    { method: "DELETE" },
    { fetchImpl },
  );
}

export function deleteAllAccountRecords(
  { confirmCardDeletion = false } = {},
  { fetchImpl = globalThis.fetch } = {},
) {
  const qs = confirmCardDeletion ? "?confirm_card_deletion=true" : "";
  return apiJson(`/api/records${qs}`, { method: "DELETE" }, { fetchImpl });
}

export function importAccountRecords(entries, { fetchImpl = globalThis.fetch } = {}) {
  return apiJson(
    "/api/records/import",
    {
      method: "POST",
      body: JSON.stringify({
        entries: entries.map((e) => ({
          record_id: e.id,
          text: e.text,
          record_date: e.recordDate,
          favorite: Boolean(e.favorite),
          version: e.version || 1,
          created_at: e.createdAt || null,
          updated_at: e.updatedAt || null,
        })),
      }),
    },
    { fetchImpl },
  );
}

export function fetchCollectedCards({ fetchImpl = globalThis.fetch } = {}) {
  return apiJson("/api/cards", { method: "GET" }, { fetchImpl });
}
