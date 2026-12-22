import type { Belongs } from "./kinds";

/** The client CRM's stages and card shape: browser-safe (no database code), shared by pages and lib/freelance/crm.ts. */

export const STAGES = [
  { id: "new", label: "New" },
  { id: "qualified", label: "Qualified" },
  { id: "proposal_drafted", label: "Proposal drafted" },
  { id: "awaiting_approval", label: "Awaiting approval" },
  { id: "submitted", label: "Submitted" },
  { id: "replied", label: "Client replied" },
  { id: "meeting", label: "Meeting scheduled" },
  { id: "negotiation", label: "Negotiation" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
  { id: "archived", label: "Archived" },
] as const;
export type Stage = (typeof STAGES)[number]["id"];
export const isStage = (x: unknown): x is Stage => STAGES.some((s) => s.id === x);
export const stageLabel = (s: Stage) => STAGES.find((x) => x.id === s)?.label ?? s;
/** Still being worked on: what an open quote counts towards. */
export const OPEN_STAGES: Stage[] = ["new", "qualified", "proposal_drafted", "awaiting_approval", "submitted", "replied", "meeting", "negotiation"];

export interface Client {
  id: number;
  name: string;
  contactName: string;
  contactEmail: string;
  stage: Stage;
  opportunityId: number | null;
  project: string;
  source: string;
  url: string;
  requirements: string;
  tags: string[];
  proposedValue: number | null;
  confirmedValue: number | null;
  currency: string;
  nextStep: string;
  remindOn: string | null;
  createdAt: string;
  updatedAt: string;
  stageAt: string;
  /** contractor or freelance work: what you said, else what its listing is */
  belongs: Belongs;
}

