"use server";

/**
 * Every server action, run as the signed-in person: withUser() checks the session and opens
 * only that person's database for the whole action (and any background run it starts).
 * Generated from lib/actions-impl.ts (keep the names in step when adding an action).
 */
import * as tailoring from "@/lib/tailor-actions";
import * as impl from "@/lib/actions-impl";
import * as ai from "@/lib/ai-settings";
import * as companies from "@/lib/companies/actions";
import { withUser } from "@/lib/session";
import * as ws from "@/lib/workspace-actions";
import * as freelance from "@/lib/freelance/actions";

export async function refreshStartupsAction(...args: Parameters<typeof impl.refreshStartupsAction>) {
  return withUser(() => impl.refreshStartupsAction(...args));
}

export async function findEmailsAction(...args: Parameters<typeof impl.findEmailsAction>) {
  return withUser(() => impl.findEmailsAction(...args));
}

export async function aiScoreAction(...args: Parameters<typeof impl.aiScoreAction>) {
  return withUser(() => impl.aiScoreAction(...args));
}

export async function draftAction(...args: Parameters<typeof impl.draftAction>) {
  return withUser(() => impl.draftAction(...args));
}

export async function draftTopAction(...args: Parameters<typeof impl.draftTopAction>) {
  return withUser(() => impl.draftTopAction(...args));
}

export async function analyzeProfileAction(...args: Parameters<typeof impl.analyzeProfileAction>) {
  return withUser(() => impl.analyzeProfileAction(...args));
}

export async function startSendingAction(...args: Parameters<typeof impl.startSendingAction>) {
  return withUser(() => impl.startSendingAction(...args));
}

export async function setAutomationAction(...args: Parameters<typeof impl.setAutomationAction>) {
  return withUser(() => impl.setAutomationAction(...args));
}

export async function enableAutopilotAction(...args: Parameters<typeof impl.enableAutopilotAction>) {
  return withUser(() => impl.enableAutopilotAction(...args));
}

export async function checkDeliveryAction(...args: Parameters<typeof impl.checkDeliveryAction>) {
  return withUser(() => impl.checkDeliveryAction(...args));
}

export async function connectGmailAction(page: number, ...args: Parameters<typeof impl.connectGmailAction>) {
  return withUser(() => impl.connectGmailAction(...args), { workspace: "any", page: page ?? null }); // saved in that workspace's own database
}

export async function gasScriptAction(...args: Parameters<typeof impl.gasScriptAction>) {
  return withUser(() => impl.gasScriptAction(...args));
}

export async function connectGasAction(...args: Parameters<typeof impl.connectGasAction>) {
  return withUser(() => impl.connectGasAction(...args));
}

export async function disconnectGasAction(...args: Parameters<typeof impl.disconnectGasAction>) {
  return withUser(() => impl.disconnectGasAction(...args));
}

export async function syncGasAction(...args: Parameters<typeof impl.syncGasAction>) {
  return withUser(() => impl.syncGasAction(...args));
}

export async function disconnectGmailAction(...args: Parameters<typeof impl.disconnectGmailAction>) {
  return withUser(() => impl.disconnectGmailAction(...args));
}

export async function checkRepliesAction(...args: Parameters<typeof impl.checkRepliesAction>) {
  return withUser(() => impl.checkRepliesAction(...args));
}

export async function cancelScheduledAction(...args: Parameters<typeof impl.cancelScheduledAction>) {
  return withUser(() => impl.cancelScheduledAction(...args));
}

export async function stopSendingAction(...args: Parameters<typeof impl.stopSendingAction>) {
  return withUser(() => impl.stopSendingAction(...args));
}

export async function rescoreAction(...args: Parameters<typeof impl.rescoreAction>) {
  return withUser(() => impl.rescoreAction(...args));
}

export async function setCompanyStatusAction(...args: Parameters<typeof impl.setCompanyStatusAction>) {
  return withUser(() => impl.setCompanyStatusAction(...args));
}

export async function setPersonEmailAction(...args: Parameters<typeof impl.setPersonEmailAction>) {
  return withUser(() => impl.setPersonEmailAction(...args));
}

export async function updateDraftAction(...args: Parameters<typeof impl.updateDraftAction>) {
  return withUser(() => impl.updateDraftAction(...args));
}

export async function bulkDraftAction(...args: Parameters<typeof impl.bulkDraftAction>) {
  return withUser(() => impl.bulkDraftAction(...args));
}

export async function settleSendAction(...args: Parameters<typeof impl.settleSendAction>) {
  return withUser(() => impl.settleSendAction(...args));
}

export async function lookForSentAction(...args: Parameters<typeof impl.lookForSentAction>) {
  return withUser(() => impl.lookForSentAction(...args));
}

export async function markSentAction(...args: Parameters<typeof impl.markSentAction>) {
  return withUser(() => impl.markSentAction(...args));
}

export async function setOutcomeAction(...args: Parameters<typeof impl.setOutcomeAction>) {
  return withUser(() => impl.setOutcomeAction(...args));
}

export async function tailorDraftAction(...args: Parameters<typeof impl.tailorDraftAction>) {
  return withUser(() => impl.tailorDraftAction(...args));
}

export async function rewriteDraftAction(...args: Parameters<typeof impl.rewriteDraftAction>) {
  return withUser(() => impl.rewriteDraftAction(...args));
}

export async function rewriteTemplateDraftsAction(...args: Parameters<typeof impl.rewriteTemplateDraftsAction>) {
  return withUser(() => impl.rewriteTemplateDraftsAction(...args));
}

export async function tailorAllAction(...args: Parameters<typeof impl.tailorAllAction>) {
  return withUser(() => impl.tailorAllAction(...args));
}

export async function followupAction(...args: Parameters<typeof impl.followupAction>) {
  return withUser(() => impl.followupAction(...args));
}

export async function saveWishesAction(...args: Parameters<typeof impl.saveWishesAction>) {
  return withUser(() => impl.saveWishesAction(...args));
}
export async function saveProfileAction(...args: Parameters<typeof impl.saveProfileAction>) {
  return withUser(() => impl.saveProfileAction(...args));
}

export async function saveSettingsAction(...args: Parameters<typeof impl.saveSettingsAction>) {
  return withUser(() => impl.saveSettingsAction(...args));
}

// The AI's key, plan and limits: each account and each workspace has its own, in its own database

export async function connectGeminiAction(page: number, ...args: Parameters<typeof ai.connectGeminiAction>) {
  return withUser(() => ai.connectGeminiAction(...args), { workspace: "any", page: page ?? null });
}

export async function saveGeminiAction(page: number, ...args: Parameters<typeof ai.saveGeminiAction>) {
  return withUser(() => ai.saveGeminiAction(...args), { workspace: "any", page: page ?? null });
}

export async function connectClaudeAction(page: number, ...args: Parameters<typeof ai.connectClaudeAction>) {
  return withUser(() => ai.connectClaudeAction(...args), { workspace: "any", page: page ?? null });
}

export async function saveTailoringAction(page: number, ...args: Parameters<typeof tailoring.saveTailoringAction>) {
  return withUser(() => tailoring.saveTailoringAction(...args), { workspace: "any", page: page ?? null });
}

export async function tailorListingAction(page: number, ...args: Parameters<typeof tailoring.tailorListingAction>) {
  return withUser(() => tailoring.tailorListingAction(...args), { workspace: "any", page: page ?? null });
}

export async function saveClaudeAction(page: number, ...args: Parameters<typeof ai.saveClaudeAction>) {
  return withUser(() => ai.saveClaudeAction(...args), { workspace: "any", page: page ?? null });
}

export async function testAiAction(page: number, provider: "gemini" | "claude") {
  return withUser(() => ai.testAiAction(provider), { workspace: "any", page: page ?? null });
}

export async function disconnectAiAction(page: number, provider: "gemini" | "claude") {
  return withUser(() => ai.disconnectAiAction(provider), { workspace: "any", page: page ?? null });
}

export async function markReplySeenAction(...args: Parameters<typeof impl.markReplySeenAction>) {
  return withUser(() => impl.markReplySeenAction(...args));
}

export async function markAllRepliesSeenAction() {
  return withUser(() => impl.markAllRepliesSeenAction());
}

export async function setReplyKindAction(...args: Parameters<typeof impl.setReplyKindAction>) {
  return withUser(() => impl.setReplyKindAction(...args));
}

export async function markInboxJobAction(...args: Parameters<typeof impl.markInboxJobAction>) {
  return withUser(() => impl.markInboxJobAction(...args));
}

export async function connectBrevoAction(...args: Parameters<typeof impl.connectBrevoAction>) {
  return withUser(() => impl.connectBrevoAction(...args));
}

export async function disconnectBrevoAction(...args: Parameters<typeof impl.disconnectBrevoAction>) {
  return withUser(() => impl.disconnectBrevoAction(...args));
}

export async function refreshBrevoAction(...args: Parameters<typeof impl.refreshBrevoAction>) {
  return withUser(() => impl.refreshBrevoAction(...args));
}

export async function addSenderAction(...args: Parameters<typeof impl.addSenderAction>) {
  return withUser(() => impl.addSenderAction(...args));
}

export async function verifySenderAction(...args: Parameters<typeof impl.verifySenderAction>) {
  return withUser(() => impl.verifySenderAction(...args));
}

export async function setDefaultSenderAction(...args: Parameters<typeof impl.setDefaultSenderAction>) {
  return withUser(() => impl.setDefaultSenderAction(...args));
}

export async function setDraftSenderAction(...args: Parameters<typeof impl.setDraftSenderAction>) {
  return withUser(() => impl.setDraftSenderAction(...args));
}

export async function uploadPdfAction(...args: Parameters<typeof impl.uploadPdfAction>) {
  return withUser(() => impl.uploadPdfAction(...args));
}

export async function saveResumeJsonAction(...args: Parameters<typeof impl.saveResumeJsonAction>) {
  return withUser(() => impl.saveResumeJsonAction(...args));
}

export async function previewTailoredAction(...args: Parameters<typeof impl.previewTailoredAction>) {
  return withUser(() => impl.previewTailoredAction(...args));
}

export async function rewriteLinkedInAction(...args: Parameters<typeof impl.rewriteLinkedInAction>) {
  return withUser(() => impl.rewriteLinkedInAction(...args));
}

export async function setScheduleAction(...args: Parameters<typeof impl.setScheduleAction>) {
  return withUser(() => impl.setScheduleAction(...args));
}

export async function setHourlyAction(...args: Parameters<typeof impl.setHourlyAction>) {
  return withUser(() => impl.setHourlyAction(...args));
}

export async function runScheduledNowAction(...args: Parameters<typeof impl.runScheduledNowAction>) {
  return withUser(() => impl.runScheduledNowAction(...args));
}

export async function setJobMarkAction(...args: Parameters<typeof impl.setJobMarkAction>) {
  return withUser(() => impl.setJobMarkAction(...args));
}

export async function applyKitAction(...args: Parameters<typeof impl.applyKitAction>) {
  return withUser(() => impl.applyKitAction(...args));
}

export async function interviewPrepAction(...args: Parameters<typeof impl.interviewPrepAction>) {
  return withUser(() => impl.interviewPrepAction(...args));
}

export async function setAutoApplyAction(...args: Parameters<typeof impl.setAutoApplyAction>) {
  return withUser(() => impl.setAutoApplyAction(...args));
}

// Skills, answers and what became of an application: each workspace has its own, in its own database

export async function updateSavedAnswerAction(page: number, ...args: Parameters<typeof impl.updateSavedAnswerAction>) {
  return withUser(() => impl.updateSavedAnswerAction(...args), { workspace: "any", page: page ?? null });
}

export async function deleteSavedAnswerAction(page: number, ...args: Parameters<typeof impl.deleteSavedAnswerAction>) {
  return withUser(() => impl.deleteSavedAnswerAction(...args), { workspace: "any", page: page ?? null });
}

export async function confirmSavedAnswerAction(page: number, ...args: Parameters<typeof impl.confirmSavedAnswerAction>) {
  return withUser(() => impl.confirmSavedAnswerAction(...args), { workspace: "any", page: page ?? null });
}

export async function saySkillAction(page: number, ...args: Parameters<typeof impl.saySkillAction>) {
  return withUser(() => impl.saySkillAction(...args), { workspace: "any", page: page ?? null });
}

export async function sayTotalAction(page: number, ...args: Parameters<typeof impl.sayTotalAction>) {
  return withUser(() => impl.sayTotalAction(...args), { workspace: "any", page: page ?? null });
}

export async function forgetSkillAction(page: number, ...args: Parameters<typeof impl.forgetSkillAction>) {
  return withUser(() => impl.forgetSkillAction(...args), { workspace: "any", page: page ?? null });
}

export async function settleAttemptAction(page: number, ...args: Parameters<typeof impl.settleAttemptAction>) {
  return withUser(() => impl.settleAttemptAction(...args), { workspace: "any", page: page ?? null });
}

export async function savePersonalAction(...args: Parameters<typeof impl.savePersonalAction>) {
  return withUser(() => impl.savePersonalAction(...args));
}

export async function saveAnswersAction(...args: Parameters<typeof impl.saveAnswersAction>) {
  return withUser(() => impl.saveAnswersAction(...args));
}

export async function saveSourceKeysAction(...args: Parameters<typeof impl.saveSourceKeysAction>) {
  return withUser(() => impl.saveSourceKeysAction(...args));
}

export async function removeSourceKeyAction(...args: Parameters<typeof impl.removeSourceKeyAction>) {
  return withUser(() => impl.removeSourceKeyAction(...args));
}

export async function setDraftResumeAction(...args: Parameters<typeof impl.setDraftResumeAction>) {
  return withUser(() => impl.setDraftResumeAction(...args));
}

export async function removeResumeVersionAction(...args: Parameters<typeof impl.removeResumeVersionAction>) {
  return withUser(() => impl.removeResumeVersionAction(...args));
}
export async function setSeatLimitAction(...args: Parameters<typeof impl.setSeatLimitAction>) {
  return withUser(() => impl.setSeatLimitAction(...args), { workspace: "any" }); // the account, not a workspace
}

export async function stopReadsAction(...args: Parameters<typeof impl.stopReadsAction>) {
  return withUser(() => impl.stopReadsAction(...args), { workspace: "any" }); // every account
}
export async function stopForAllAction(...args: Parameters<typeof impl.stopForAllAction>) {
  return withUser(() => impl.stopForAllAction(...args), { workspace: "any" }); // every account
}

export async function setSignupsAction(...args: Parameters<typeof impl.setSignupsAction>) {
  return withUser(() => impl.setSignupsAction(...args), { workspace: "any" }); // the account, not a workspace
}

export async function resetPasswordAction(...args: Parameters<typeof impl.resetPasswordAction>) {
  return withUser(() => impl.resetPasswordAction(...args), { workspace: "any" }); // the account, not a workspace
}

export async function setUserStatusAction(...args: Parameters<typeof impl.setUserStatusAction>) {
  return withUser(() => impl.setUserStatusAction(...args), { workspace: "any" }); // the account, not a workspace
}

export async function setUserRoleAction(...args: Parameters<typeof impl.setUserRoleAction>) {
  return withUser(() => impl.setUserRoleAction(...args), { workspace: "any" }); // the account, not a workspace
}

export async function deleteUserAction(...args: Parameters<typeof impl.deleteUserAction>) {
  return withUser(() => impl.deleteUserAction(...args), { workspace: "any" }); // the account, not a workspace
}

export async function signOutOthersAction() {
  return withUser(() => impl.signOutOthersAction(), { workspace: "any" }); // the account, not a workspace
}

export async function changeMyPasswordAction(...args: Parameters<typeof impl.changeMyPasswordAction>) {
  return withUser(() => impl.changeMyPasswordAction(...args), { workspace: "any" }); // the account, not a workspace
}


export async function saveGoogleClientAction(...args: Parameters<typeof impl.saveGoogleClientAction>) {
  return withUser(() => impl.saveGoogleClientAction(...args));
}

export async function removeGoogleClientAction(...args: Parameters<typeof impl.removeGoogleClientAction>) {
  return withUser(() => impl.removeGoogleClientAction(...args));
}

export async function unlinkMyGoogleAction(...args: Parameters<typeof impl.unlinkMyGoogleAction>) {
  return withUser(() => impl.unlinkMyGoogleAction(...args), { workspace: "any" }); // the account, not a workspace
}

export async function savePipelineAction(...args: Parameters<typeof impl.savePipelineAction>) {
  return withUser(() => impl.savePipelineAction(...args));
}

export async function saveLinkedInSearchesAction(...args: Parameters<typeof impl.saveLinkedInSearchesAction>) {
  return withUser(() => impl.saveLinkedInSearchesAction(...args));
}

export async function connectTelegramAction(...args: Parameters<typeof impl.connectTelegramAction>) {
  return withUser(() => impl.connectTelegramAction(...args));
}

export async function findTelegramChatAction(...args: Parameters<typeof impl.findTelegramChatAction>) {
  return withUser(() => impl.findTelegramChatAction(...args));
}

export async function testTelegramAction(...args: Parameters<typeof impl.testTelegramAction>) {
  return withUser(() => impl.testTelegramAction(...args));
}

export async function disconnectTelegramAction(...args: Parameters<typeof impl.disconnectTelegramAction>) {
  return withUser(() => impl.disconnectTelegramAction(...args));
}

export async function saveAlertPrefsAction(...args: Parameters<typeof impl.saveAlertPrefsAction>) {
  return withUser(() => impl.saveAlertPrefsAction(...args));
}

export async function addWatchAction(...args: Parameters<typeof impl.addWatchAction>) {
  return withUser(() => impl.addWatchAction(...args));
}

export async function removeWatchAction(...args: Parameters<typeof impl.removeWatchAction>) {
  return withUser(() => impl.removeWatchAction(...args));
}

export async function checkAlertsNowAction(...args: Parameters<typeof impl.checkAlertsNowAction>) {
  return withUser(() => impl.checkAlertsNowAction(...args));
}

// the extension is connected to your account, not to one workspace: these work from any of them
export async function connectExtensionAction(...args: Parameters<typeof impl.connectExtensionAction>) {
  return withUser(() => impl.connectExtensionAction(...args), { workspace: "any" });
}

export async function setBrowserGrantAction(...args: Parameters<typeof impl.setBrowserGrantAction>) {
  return withUser(() => impl.setBrowserGrantAction(...args), { workspace: "any" });
}

export async function disconnectBrowserAction(...args: Parameters<typeof impl.disconnectBrowserAction>) {
  return withUser(() => impl.disconnectBrowserAction(...args), { workspace: "any" });
}

export async function setApplyPerDayAction(...args: Parameters<typeof impl.setApplyPerDayAction>) {
  return withUser(() => impl.setApplyPerDayAction(...args));
}

export async function addToApplyTodayAction(...args: Parameters<typeof impl.addToApplyTodayAction>) {
  return withUser(() => impl.addToApplyTodayAction(...args));
}

// ---------------------------------------------------------------- workspaces (lib/workspace-actions.ts)
// these check the person themselves: which workspaces they may open or change is decided in lib/workspaces.ts

export async function openWorkspaceAction(...args: Parameters<typeof ws.openWorkspace>) {
  return ws.openWorkspace(...args);
}

export async function setWorkspaceAutoOpenAction(...args: Parameters<typeof ws.setAutoOpen>) {
  return ws.setAutoOpen(...args);
}

export async function createWorkspaceAction(...args: Parameters<typeof ws.createWorkspace>) {
  return ws.createWorkspace(...args);
}

export async function renameWorkspaceAction(...args: Parameters<typeof ws.renameWorkspace>) {
  return ws.renameWorkspace(...args);
}

export async function setWorkspaceModeAction(...args: Parameters<typeof ws.changeMode>) {
  return ws.changeMode(...args);
}

export async function archiveWorkspaceAction(...args: Parameters<typeof ws.archive>) {
  return ws.archive(...args);
}

// ---------------------------------------------------------------- contractor and freelance work (lib/freelance)

/**
 * A button on a page of client work. `page` is the workspace that page was drawn for
 * (components/workspace-here.tsx): in any other one, or in Regular Jobs, nothing runs.
 */
const onPage = <T>(page: number, run: () => Promise<T>) => withUser(run, { workspace: "freelance", page: page ?? null });

export async function saveBusinessProfileAction(page: number, ...args: Parameters<typeof freelance.saveBusinessProfileAction>) {
  return onPage(page, () => freelance.saveBusinessProfileAction(...args));
}

export async function fillProfileFromResumeAction(page: number) {
  return onPage(page, () => freelance.fillProfileFromResumeAction());
}

export async function saveWorkSearchAction(page: number, ...args: Parameters<typeof freelance.saveWorkSearchAction>) {
  return onPage(page, () => freelance.saveWorkSearchAction(...args));
}

export async function addListingAction(page: number, ...args: Parameters<typeof freelance.addListingAction>) {
  return onPage(page, () => freelance.addListingAction(...args));
}

export async function saveKindsAction(page: number, ...args: Parameters<typeof freelance.saveKindsAction>) {
  return onPage(page, () => freelance.saveKindsAction(...args));
}

export async function setOpportunityStatusAction(page: number, ...args: Parameters<typeof freelance.setOpportunityStatusAction>) {
  return onPage(page, () => freelance.setOpportunityStatusAction(...args));
}

export async function setOpportunityKindAction(page: number, ...args: Parameters<typeof freelance.setOpportunityKindAction>) {
  return onPage(page, () => freelance.setOpportunityKindAction(...args));
}

export async function setClientWorkAction(page: number, ...args: Parameters<typeof freelance.setClientWorkAction>) {
  return onPage(page, () => freelance.setClientWorkAction(...args));
}

export async function keepBothAction(page: number) {
  return onPage(page, () => freelance.keepBothAction());
}

export async function writeProposalAction(page: number, ...args: Parameters<typeof freelance.writeProposalAction>) {
  return onPage(page, () => freelance.writeProposalAction(...args));
}

export async function rewriteProposalAction(page: number, ...args: Parameters<typeof freelance.rewriteProposalAction>) {
  return onPage(page, () => freelance.rewriteProposalAction(...args));
}

export async function saveProposalAction(page: number, ...args: Parameters<typeof freelance.saveProposalAction>) {
  return onPage(page, () => freelance.saveProposalAction(...args));
}

export async function markProposalSentAction(page: number, ...args: Parameters<typeof freelance.markProposalSentAction>) {
  return onPage(page, () => freelance.markProposalSentAction(...args));
}

export async function archiveProposalAction(page: number, ...args: Parameters<typeof freelance.archiveProposalAction>) {
  return onPage(page, () => freelance.archiveProposalAction(...args));
}

export async function createClientAction(page: number, ...args: Parameters<typeof freelance.createClientAction>) {
  return onPage(page, () => freelance.createClientAction(...args));
}

export async function updateClientAction(page: number, ...args: Parameters<typeof freelance.updateClientAction>) {
  return onPage(page, () => freelance.updateClientAction(...args));
}

export async function setClientStageAction(page: number, ...args: Parameters<typeof freelance.setClientStageAction>) {
  return onPage(page, () => freelance.setClientStageAction(...args));
}

export async function addClientNoteAction(page: number, ...args: Parameters<typeof freelance.addClientNoteAction>) {
  return onPage(page, () => freelance.addClientNoteAction(...args));
}

export async function sendProposalAction(page: number, ...args: Parameters<typeof freelance.sendProposalAction>) {
  return onPage(page, () => freelance.sendProposalAction(...args));
}

export async function takeBackProposalAction(page: number, ...args: Parameters<typeof freelance.takeBackProposalAction>) {
  return onPage(page, () => freelance.takeBackProposalAction(...args));
}

export async function settleProposalAction(page: number, ...args: Parameters<typeof freelance.settleProposalAction>) {
  return onPage(page, () => freelance.settleProposalAction(...args));
}

export async function lookInSentAction(page: number) {
  return onPage(page, () => freelance.lookInSentAction());
}

export async function approveReadyAction(page: number) {
  return onPage(page, () => freelance.approveReadyAction());
}

export async function keepDraftAction(page: number, ...args: Parameters<typeof freelance.keepDraftAction>) {
  return onPage(page, () => freelance.keepDraftAction(...args));
}

export async function saveAutomationAction(page: number, ...args: Parameters<typeof freelance.saveAutomationAction>) {
  return onPage(page, () => freelance.saveAutomationAction(...args));
}

export async function stopWorkAction(page: number, ...args: Parameters<typeof freelance.stopWorkAction>) {
  return onPage(page, () => freelance.stopWorkAction(...args));
}

export async function workNowAction(page: number) {
  return onPage(page, () => freelance.workNowAction());
}

export async function saveIdentityAction(page: number, ...args: Parameters<typeof freelance.saveIdentityAction>) {
  return onPage(page, () => freelance.saveIdentityAction(...args));
}

export async function saveWorkFileAction(page: number, ...args: Parameters<typeof freelance.saveWorkFileAction>) {
  return onPage(page, () => freelance.saveWorkFileAction(...args));
}

export async function copyResumeAction(page: number) {
  return onPage(page, () => freelance.copyResumeAction());
}

export async function removeWorkFileAction(page: number) {
  return onPage(page, () => freelance.removeWorkFileAction());
}

export async function setMailboxAction(page: number, ...args: Parameters<typeof freelance.setMailboxAction>) {
  return onPage(page, () => freelance.setMailboxAction(...args));
}

export async function connectJSearchAction(page: number, ...args: Parameters<typeof freelance.connectJSearchAction>) {
  return onPage(page, () => freelance.connectJSearchAction(...args)); // the key is this workspace's own
}

export async function searchJSearchNowAction(page: number) {
  return onPage(page, () => freelance.searchJSearchNowAction());
}

export async function removeJSearchKeyAction(page: number) {
  return onPage(page, () => freelance.removeJSearchKeyAction());
}

export async function checkAnswersAction(page: number) {
  return onPage(page, () => freelance.checkAnswersAction());
}

export async function markAnswerSeenAction(page: number, ...args: Parameters<typeof freelance.markAnswerSeenAction>) {
  return onPage(page, () => freelance.markAnswerSeenAction(...args));
}

export async function markAnswersSeenAction(page: number) {
  return onPage(page, () => freelance.markAnswersSeenAction());
}

export async function answerDoneAction(page: number, ...args: Parameters<typeof freelance.answerDoneAction>) {
  return onPage(page, () => freelance.answerDoneAction(...args));
}

export async function setAnswerKindAction(page: number, ...args: Parameters<typeof freelance.setAnswerKindAction>) {
  return onPage(page, () => freelance.setAnswerKindAction(...args));
}

export async function assignAnswerAction(page: number, ...args: Parameters<typeof freelance.assignAnswerAction>) {
  return onPage(page, () => freelance.assignAnswerAction(...args));
}

export async function dropAnswerAction(page: number, ...args: Parameters<typeof freelance.dropAnswerAction>) {
  return onPage(page, () => freelance.dropAnswerAction(...args));
}

export async function addAnswerAction(page: number, ...args: Parameters<typeof freelance.addAnswerAction>) {
  return onPage(page, () => freelance.addAnswerAction(...args));
}

export async function allowReadingAction(page: number, ...args: Parameters<typeof freelance.allowReadingAction>) {
  return onPage(page, () => freelance.allowReadingAction(...args));
}

export async function stopReadingAction(page: number, ...args: Parameters<typeof freelance.stopReadingAction>) {
  return onPage(page, () => freelance.stopReadingAction(...args));
}

export async function saveAnswerSettingsAction(page: number, ...args: Parameters<typeof freelance.saveAnswerSettingsAction>) {
  return onPage(page, () => freelance.saveAnswerSettingsAction(...args));
}

export async function forgetPreviewsAction(page: number) {
  return onPage(page, () => freelance.forgetPreviewsAction());
}

// the company directory's buttons: in whichever workspace the page was drawn for

export async function watchCompanyAction(page: number, key: string) {
  return withUser(() => companies.watchCompanyAction(key), { workspace: "any", page: page ?? null });
}

export async function unwatchCompanyAction(page: number, key: string) {
  return withUser(() => companies.unwatchCompanyAction(key), { workspace: "any", page: page ?? null });
}

export async function addWatchListAction(page: number, ...args: Parameters<typeof companies.addWatchListAction>) {
  return withUser(() => companies.addWatchListAction(...args), { workspace: "any", page: page ?? null });
}

export async function removeWatchListAction(page: number, id: number) {
  return withUser(() => companies.removeWatchListAction(id), { workspace: "any", page: page ?? null });
}

export async function markCompanyNewsSeenAction(page: number) {
  return withUser(() => companies.markCompanyNewsSeenAction(), { workspace: "any", page: page ?? null });
}
