export type Status = "queued" | "opening" | "filling" | "needs" | "ready" | "page" | "submitting" | "unsure" | "submitted" | "blocked" | "failed" | "closed" | "retry" | "skipped";
export interface Item {
  job: number;
  status: Status;
  at?: number;
  [k: string]: unknown;
}
export interface Look {
  said?: string[];
  reference?: string | null;
  invalid?: string[];
  errors?: string[];
  captcha?: boolean;
  signIn?: boolean;
  thanks?: boolean;
  url?: string;
}
export interface Verdict {
  state: "submitted" | "errors" | "captcha" | "sign-in" | "unsure";
  proof?: string;
  reference?: string | null;
  errors?: string[];
  message?: string;
}
export const STATUSES: Status[];
export const WORKING: Set<Status>;
export function move<T extends Item>(item: T, patch: Partial<Item>): T;
export function canMove(from: Status, to: Status): boolean;
export function canStart(item?: { status: Status } | null): boolean;
export function slim(item: Item): Partial<Item>;
export function restored(batch: { order?: number[]; items?: Record<string, Item> } | null | undefined, now?: number): { order: number[]; items: Record<string, Item> };
export function afterFill(r: Record<string, unknown>): Partial<Item> & { status: Status; message: string | null };
export function verdict(before: Look | null | undefined, now: Look[], o?: { gone?: boolean; seconds?: number }): Verdict | null;
export function signsOf(before: Look | null | undefined, now: Look[], o?: { gone?: boolean }): string[];
export function resultOf(r: { state: string; pressed?: boolean }): "submitted" | "not-sent" | "unknown";
