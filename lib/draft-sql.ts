/**
 * What the Outbox's tabs hold, as SQL over the drafts table, in one place so its tabs, the menu's
 * number, the Dashboard and the Health page can't disagree. `alias`: the table's name in the query.
 */
export function draftSql(alias = "") {
  const c = (name: string) => `${alias ? `${alias}.` : ""}${name}`;
  /** handed over, but no answer came back: it may have gone out (lib/send-state.ts) */
  const unsure = `(${c("status")} = 'sending' AND COALESCE(${c("outcome")}, '') = 'unknown')`;
  return {
    unsure,
    toReview: `(${c("status")} IN ('draft','failed') OR ${unsure})`,
    approved: `(${c("status")} = 'approved' OR (${c("status")} = 'sending' AND COALESCE(${c("outcome")}, '') != 'unknown'))`,
  };
}
