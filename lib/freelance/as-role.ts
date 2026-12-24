/** A skill or service as a job title Google for Jobs understands: "React" → "React developer". */
export function asRole(s: string): string {
  const v = s.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!v) return "";
  if (/\b(developers?|engineers?|designers?|writers?|consultants?|managers?|marketers?|analysts?|architects?|specialists?|editors?|copywriters?|administrators?|scientists?|testers?|experts?|freelancers?|programmers?)\b/i.test(v)) return v;
  if (/\b(development|builds?)$/i.test(v)) return v.replace(/(development|builds?)$/i, "developer");
  if (/\bdesign$/i.test(v)) return `${v}er`;
  if (/\bwriting$/i.test(v)) return v.replace(/writing$/i, "writer");
  if (/\bconsulting$/i.test(v)) return v.replace(/consulting$/i, "consultant");
  if (/\banalytics$/i.test(v)) return v.replace(/analytics$/i, "analyst");
  if (/\b(marketing|seo|sem|ppc)$/i.test(v)) return `${v} specialist`;
  if (/\b(testing|qa)$/i.test(v)) return `${v} engineer`;
  return `${v} developer`;
}
