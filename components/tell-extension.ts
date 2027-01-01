"use client";

import { askExtension } from "./extension-bridge";

/**
 * You marked an application in ColdDoor (or took that back): the extension's list follows, and the page
 * it opened for it closes. Nothing happens without the extension, or for a page you opened yourself.
 */
export const tellApplied = (job: number, workspace: number, applied: boolean, who: string | null): void => void askExtension({ type: "colddoor-applied", job, workspace, applied, who });
