(function (root, factory) {
  const api = factory(
    typeof module === "object" ? require("./core.js") : root.CardexCore,
  );
  if (typeof module === "object") module.exports = api;
  else root.DiaryCards = api;
})(globalThis, function (C) {
  function resolve(record) {
    if (!record) return { status: "pending", stage: 0 };
    const a = record.analysis;
    if (!a || a.status !== "valid")
      return { status: a?.status === "error" ? "error" : "pending", stage: 0 };
    if (a.version !== record.version) return { status: "pending", stage: 0 };
    try {
      C.validateAnalysis(a);
    } catch {
      return { status: "error", stage: 0 };
    }
    const score = Math.max(...C.IDS.map((id) => a.probabilities[id]));
    if (a.card_policy_version) {
      if (a.card_policy_version !== 'card-stage-strict-gt-v1' ||
          ![1, 2, 3].includes(a.card_stage) ||
          a.card_key !== `${a.dominant_emotion}:${a.card_stage}`)
        return { status: 'error', stage: 0 };
      const stage = score > 2 / 3 ? 3 : score > 1 / 3 ? 2 : 1;
      const ties = C.IDS.filter(id => a.probabilities[id] === score);
      if (stage !== a.card_stage || ties[0] !== a.dominant_emotion)
        return { status: 'error', stage: 0 };
      return { recordId: record.id, status: 'ready', type: ties[0], ties, score, stage, cardKey: a.card_key };
    }
    const ties = C.IDS.filter((id) => a.probabilities[id] === score);
    return {
      recordId: record.id,
      status: score < 0.3 ? "blank" : "ready",
      type: ties[0],
      ties,
      score,
      stage: score < 0.3 ? 0 : score < 0.6 ? 1 : score < 0.9 ? 2 : 3,
    };
  }
  function collection(records) {
    return C.IDS.flatMap((type) =>
      [1, 2, 3].map((stage) => ({
        type,
        stage,
        records: records
          .filter((r) => {
            const c = resolve(r);
            return c.status === "ready" && c.type === type && c.stage === stage;
          })
          .map((r) => r.id),
      })),
    );
  }
  // Catalog slots ("type:stage") that currently have at least one analyzed card.
  function unlockedKeys(records) {
    return collection(Array.isArray(records) ? records : [])
      .filter((s) => s.records.length)
      .map((s) => s.type + ":" + s.stage);
  }
  // Slots open now but not before, in catalog order; drives the one-time "new card" celebration.
  function newlyUnlocked(before, after) {
    const seen = new Set(before || []);
    return (after || []).filter((k) => !seen.has(k));
  }
  // Visual grade of a resolved card ("stage-1~3", "blank", "error", "pending"); drives every grade effect.
  const GRADES = ["pending", "error", "blank", "stage-1", "stage-2", "stage-3"];
  function grade(card) {
    if (!card || typeof card !== "object") return "pending";
    if (card.status === "ready")
      return [1, 2, 3].includes(card.stage) ? "stage-" + card.stage : "pending";
    return ["blank", "error"].includes(card.status) ? card.status : "pending";
  }
  return { resolve, collection, unlockedKeys, newlyUnlocked, grade, GRADES };
});
