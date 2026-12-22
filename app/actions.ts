"use server";

/**
 * Every server action, run as the signed-in person: withUser() checks the session and opens
 * only that person's database for the whole action (and any background run it starts).
 * Generated from lib/actions-impl.ts (keep the names in step when adding an action).
 */
import * as impl from "@/lib/actions-impl";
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

export async function connectGmailAction(...args: Parameters<typeof impl.connectGmailAction>) {
  return withUser(() => impl.connectGmailAction(...args), { workspace: "any" }); // saved in the current workspace's own database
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

export async function saveProfileAction(...args: Parameters<typeof impl.saveProfileAction>) {
  return withUser(() => impl.saveProfileAction(...args));
}

export async function saveSettingsAction(...args: Parameters<typeof impl.saveSettingsAction>) {
  return withUser(() => impl.saveSettingsAction(...args));
}

export async function connectGeminiAction(...args: Parameters<typeof impl.connectGeminiAction>) {
  return withUser(() => impl.connectGeminiAction(...args), { workspace: "any" }); // saved in the current workspace's own database
}

export async function disconnectGeminiAction(...args: Parameters<typeof impl.disconnectGeminiAction>) {
  return withUser(() => impl.disconnectGeminiAction(...args));
}

export async function connectClaudeAction(...args: Parameters<typeof impl.connectClaudeAction>) {
  return withUser(() => impl.connectClaudeAction(...args), { workspace: "any" }); // saved in the current workspace's own database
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

export async function testGeminiAction() {
  return withUser(() => impl.testAiAction("gemini"));
}

export async function testClaudeAction() {
  return withUser(() => impl.testAiAction("claude"));
}

export async function disconnectClaudeAction(...args: Parameters<typeof impl.disconnectClaudeAction>) {
  return withUser(() => impl.disconnectClaudeAction(...args));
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

export async function updateSavedAnswerAction(...args: Parameters<typeof impl.updateSavedAnswerAction>) {
  return withUser(() => impl.updateSavedAnswerAction(...args));
}

export async function deleteSavedAnswerAction(...args: Parameters<typeof impl.deleteSavedAnswerAction>) {
  return withUser(() => impl.deleteSavedAnswerAction(...args));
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

export async function createExtensionKeyAction(...args: Parameters<typeof impl.createExtensionKeyAction>) {
  return withUser(() => impl.createExtensionKeyAction(...args));
}

export async function removeExtensionKeyAction(...args: Parameters<typeof impl.removeExtensionKeyAction>) {
  return withUser(() => impl.removeExtensionKeyAction(...args));
}

export async function setApplyPerDayAction(...args: Parameters<typeof impl.setApplyPerDayAction>) {
  return withUser(() => impl.setApplyPerDayAction(...args));
}

export async function addToApplyTodayAction(...args: Parameters<typeof impl.addToApplyTodayAction>) {
  return withUser(() => impl.addToApplyTodayAction(...args));
}

// ---------------------------------------------------------------- workspaces (lib/workspace-actions.ts)
// these check the person themselves: which workspaces they may open is decided in lib/workspaces.ts

export async function openWorkspaceAction(id: number) {
  return ws.openWorkspace(id);
}

export async function setWorkspaceAutoOpenAction(on: boolean) {
  return ws.setAutoOpen(on);
}

export async function createFreelanceWorkspaceAction(prev: string | null, form: FormData) {
  return ws.createFreelance(prev, form);
}

export async function renameWorkspaceAction(prev: string | null, form: FormData) {
  return ws.renameWorkspace(prev, form);
}

export async function archiveWorkspaceAction() {
  return ws.archiveCurrentWorkspace();
}

// ---------------------------------------------------------------- Freelance & Contractor (lib/freelance)
// only inside a Freelance & Contractor workspace: never on the job search's data

export async function saveBusinessProfileAction(...args: Parameters<typeof freelance.saveBusinessProfileAction>) {
  return withUser(() => freelance.saveBusinessProfileAction(...args), { workspace: "freelance" });
}

export async function setOpportunityStatusAction(...args: Parameters<typeof freelance.setOpportunityStatusAction>) {
  return withUser(() => freelance.setOpportunityStatusAction(...args), { workspace: "freelance" });
}

export async function writeProposalAction(...args: Parameters<typeof freelance.writeProposalAction>) {
  return withUser(() => freelance.writeProposalAction(...args), { workspace: "freelance" });
}

export async function rewriteProposalAction(...args: Parameters<typeof freelance.rewriteProposalAction>) {
  return withUser(() => freelance.rewriteProposalAction(...args), { workspace: "freelance" });
}

export async function saveProposalAction(...args: Parameters<typeof freelance.saveProposalAction>) {
  return withUser(() => freelance.saveProposalAction(...args), { workspace: "freelance" });
}

export async function markProposalSentAction(...args: Parameters<typeof freelance.markProposalSentAction>) {
  return withUser(() => freelance.markProposalSentAction(...args), { workspace: "freelance" });
}

export async function archiveProposalAction(...args: Parameters<typeof freelance.archiveProposalAction>) {
  return withUser(() => freelance.archiveProposalAction(...args), { workspace: "freelance" });
}

export async function createClientAction(...args: Parameters<typeof freelance.createClientAction>) {
  return withUser(() => freelance.createClientAction(...args), { workspace: "freelance" });
}

export async function updateClientAction(...args: Parameters<typeof freelance.updateClientAction>) {
  return withUser(() => freelance.updateClientAction(...args), { workspace: "freelance" });
}

export async function setClientStageAction(...args: Parameters<typeof freelance.setClientStageAction>) {
  return withUser(() => freelance.setClientStageAction(...args), { workspace: "freelance" });
}

export async function addClientNoteAction(...args: Parameters<typeof freelance.addClientNoteAction>) {
  return withUser(() => freelance.addClientNoteAction(...args), { workspace: "freelance" });
}

export async function sendProposalAction(...args: Parameters<typeof freelance.sendProposalAction>) {
  return withUser(() => freelance.sendProposalAction(...args), { workspace: "freelance" });
}

export async function setMailboxAction(...args: Parameters<typeof freelance.setMailboxAction>) {
  return withUser(() => freelance.setMailboxAction(...args), { workspace: "freelance" });
}

export async function connectJSearchAction(...args: Parameters<typeof freelance.connectJSearchAction>) {
  return withUser(() => freelance.connectJSearchAction(...args), { workspace: "freelance" }); // the key is this workspace's own
}

export async function searchJSearchNowAction() {
  return withUser(() => freelance.searchJSearchNowAction(), { workspace: "freelance" });
}

export async function removeJSearchKeyAction() {
  return withUser(() => freelance.removeJSearchKeyAction(), { workspace: "freelance" });
}
