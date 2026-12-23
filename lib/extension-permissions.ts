/** What a connected browser may do, one tick each (shown in Settings; checked on the server for every call). */
export type Permission = "fill" | "files" | "ai" | "submit" | "save";

export const PERMISSIONS: Record<Permission, { label: string; about: string }> = {
  fill: { label: "Fill forms", about: "Reads your profile, the job's details and your saved answers. Always on: it's what the extension is for." },
  files: { label: "Attach your résumé", about: "Gets the PDF that fits the job and puts it in the form." },
  ai: { label: "Have answers written", about: "Uses your own AI key, which stays in ColdDoor, for cover letters and the form's own questions." },
  submit: { label: "Press Submit", about: "Only when you press it, or for your list if you switched that on. Off: you always submit yourself." },
  save: { label: "Remember", about: "Keeps the answers you type for next time, and marks jobs applied." },
};
