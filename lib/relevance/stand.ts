import { countryName, hoursApart } from "../places";
import { openFor } from "./open";
import type { Reading } from "./read";
import type { Seeker } from "./seeker";

/**
 * Where somebody stands with one listing, for whoever writes about it: which country they work from,
 * whether the post takes people there and in what words, how far apart the working days are, and on what
 * terms it takes people abroad. Worked out by rules from the post and the person's own settings, so a
 * letter says these things right or not at all. What isn't known is said to be unknown.
 */
export type Standing = "candidate" | "contractor" | "sender";

const utc = (n: number) => `UTC${n < 0 ? "-" : "+"}${Math.floor(Math.abs(n))}${n % 1 ? `:${String(Math.round((Math.abs(n) % 1) * 60)).padStart(2, "0")}` : ""}`;
const hours = (n: number) => `${Math.round(n * 10) / 10} ${Math.round(n * 10) / 10 === 1 ? "hour" : "hours"}`;

export interface Stands {
  /** what the AI is told */
  tell: string[];
  /** those that are facts about the person: a letter may say them, and the check after writing knows them */
  mine: string[];
}
export function standing(r: Reading, me: Seeker, as: Standing): Stands {
  const { open: o } = r;
  const who = as === "sender" ? "The sender" : `The ${as}`;
  const home = me.where.home.slice(0, 1).map(countryName)[0];
  const tell: string[] = [];
  const mine: string[] = [];
  const own = (line: string) => void (tell.push(line), mine.push(line));
  if (home) own(`${who} works from ${home}.`);
  const place = openFor(o, me.where);
  if (o.anywhere) tell.push(`The post is open to people anywhere (“${o.said.worldwide}”).`);
  else if (home && o.only.length && o.mode === "remote" && me.where.home.some((c) => o.only.includes(c))) tell.push(`The post takes people in ${home} (“${o.said.residents ?? o.said.countries ?? o.said.restricted ?? o.onlySaid}”).`);
  else if (place.code === "unsaid" && o.mode === "remote") tell.push(`The post doesn't say which countries it takes people from. Don't say it's open to ${home ?? "them"}; one short question about it is fine.`);
  if (o.permit) {
    const may = o.permitIn.filter((c) => me.where.allowed.includes(c) || me.where.home.includes(c));
    if (may.length) own(`${who} may work in ${may.map(countryName).join(", ")} without a new visa, by their own settings.`);
    else tell.push("The post asks for a right to work that isn't known here. Say nothing about it.");
  }
  if (o.zone) {
    if (me.where.offset === null) tell.push(`The post's hours are ${o.zone.name}. ${who}'s own hours aren't known here, so say nothing about overlap.`);
    else {
      const apart = hoursApart(me.where.offset, o.zone);
      const shared = Math.max(0, 9 - apart);
      own(`The post's hours are ${o.zone.name}; ${who.toLowerCase()} is at ${utc(me.where.offset)}, ${apart < 0.5 ? "the same hours" : `${hours(apart)} from it`}.${apart >= 0.5 && shared >= 1 ? ` Two usual nine-hour days share about ${hours(shared)}.` : ""} Promise no working hours beyond that.`);
    }
  }
  if (o.said.eor) tell.push(`They say they employ people abroad through an Employer of Record (“${o.said.eor}”).`);
  if (o.said.contractor) tell.push(`They say they work with contractors in other countries (“${o.said.contractor}”).`);
  if (as !== "candidate" && o.said.agency) tell.push(`They say they take agencies or outside teams (“${o.said.agency}”).`);
  if (as === "contractor") own(`${who} works as an independent contractor, not as an employee.`);
  return { tell, mine };
}

export const NO_STANDS: Stands = { tell: [], mine: [] };
/** The same as a block of a request to the AI; "" when nothing is known. */
export const standingBlock = ({ tell: lines }: Stands): string => (lines.length ? `<where_they_stand>\n${lines.map((l) => `- ${l.replace(/<(?=\/?[a-z_])/gi, "‹")}`).join("\n")}\n</where_they_stand>` : "");
