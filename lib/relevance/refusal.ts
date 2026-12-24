/**
 * A no, in a listing's words. Most of a refusal is spelled like the offer it refuses ("visa sponsorship
 * cannot be provided", "we can't hire in India"), so whatever is read in a listing as an offer, a place
 * or a demand is looked at for a no around it first.
 */

/** "not", "cannot", "aren't". For patterns, case left aside. */
export const NO = "(?:not|never|neither|nor|cannot|unable|(?:is|are|was|were|do|does|did|has|have|had|ca|wo|would|could|should|must)n(?:'|’)t)";
/** One that takes nothing back: "no matter where you live", "we don't mind", "not only". */
const ALL_THE_SAME = /\b(?:no matter|(?:do|does)(?: not|n(?:'|’)t) (?:care|matter|mind|just|only)|not (?:only|just)|whether or not|why not)\b/gi;
export const plainly = (words: string): string => words.replace(ALL_THE_SAME, " ");

const RIGHT_BEFORE = new RegExp(`\\b${NO}(?:\\s+(?!(?:and|but|so|or|if|because|as|you|we|they|candidates|applicants|who|that)\\b)[\\p{L}'’-]+){0,4}\\s*$`, "iu");
const ANYWHERE_IN = new RegExp(`\\b(?:no|${NO})\\b`, "i");
/** Is what comes right after these words denied by them? "You don't need to" be based there, "we aren't currently" hiring in. */
export const denied = (before: string): boolean => RIGHT_BEFORE.test(plainly(before.slice(-80)));
/** Do these words say no to what they name? */
export const refuses = (words: string): boolean => ANYWHERE_IN.test(plainly(words));

const NO_NEED = new RegExp(`\\b(?:no need|${NO} (?:need|have|require\\w*))\\b[^.;,\\n]{0,30}$`, "i");
const NEEDLESS = new RegExp(`^\\s*(?:(?:is|are|will be) )?${NO} (?:\\w+ )?(?:required|needed|necessary|asked|mandatory|a requirement)\\b|^\\s*:\\s*(?:no|none|n/a|not)\\b(?! (?:visa|sponsor))`, "i");
/** Is what's found there asked for? Not when you "don't need" it, nor when it "is not required". */
export function asked(text: string, at: number, length: number): boolean {
  const before = text.slice(Math.max(0, at - 45), at);
  const after = text.slice(at + length, at + length + 40);
  if (NO_NEED.test(before) || NEEDLESS.test(after)) return false;
  return !(/\bno (?:\w+ ){0,2}$/i.test(before) && /^\s*(?:is |are )?(?:required|needed|necessary|asked)\b/i.test(after));
}
