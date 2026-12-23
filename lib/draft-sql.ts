/**
 * What the Outbox's tabs hold, as SQL over the drafts table, in one place so its tabs, the menu's
 * number, Matches, the Dashboard and the Health page can't disagree. `alias`: the table's name in the query.
 */
export function draftSql(alias = "") {
  const c = (name: string) => `${alias ? `${alias}.` : ""}${name}`;
  /** handed over, but no answer came back: it may have gone out (lib/send-state.ts) */
  const unsure = `(${c("status")} = 'sending' AND COALESCE(${c("outcome")}, '') = 'unknown')`;
  return {
    unsure,
    toReview: `(${c("status")} IN ('draft','failed') OR ${unsure})`,
    approved: `(${c("status")} = 'approved' OR (${c("status")} = 'sending' AND COALESCE(${c("outcome")}, '') != 'unknown'))`,
    /** has its time, and nobody has said yet that it went out */
    planned: `${c("status")} = 'scheduled'`,
    /** it went out */
    went: `${c("status")} IN ('sent','replied','interview','closed')`,
    /** a person answered it, not a machine: found in the mailbox, or said by hand on the email */
    answered: `((${c("reply_at")} IS NOT NULL OR ${c("status")} IN ('replied','interview')) AND COALESCE(${c("reply_note")}, '') = '' AND COALESCE(${c("reply_kind")}, 'other') NOT IN ('auto','ooo'))`,
    /** it led to an interview: said on the email, or what the answer was sorted as */
    interview: `(${c("status")} = 'interview' OR COALESCE(${c("reply_kind")}, '') = 'interview')`,
  };
}

/** Companies there's an interview with, as a number in a question over drafts: through an email, or marked on one of their jobs. */
export const INTERVIEWS = `(COUNT(DISTINCT CASE WHEN ${draftSql().interview} THEN company_id END)
  + (SELECT COUNT(DISTINCT j.company_id) FROM job_marks m JOIN jobs j ON j.id = m.job_id
      WHERE m.status IN ('interview','offer') AND NOT EXISTS (SELECT 1 FROM drafts t WHERE t.company_id = j.company_id AND ${draftSql("t").interview})))`;
