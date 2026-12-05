import { Router } from 'express'
import {
  createWorkspace,
  acceptWorkspaceInvitation,
  getWorkspace,
  inviteWorkspaceMember,
  leaveWorkspace,
  listWorkspaces,
  revokeWorkspaceInvitation,
} from '../controllers/workspaceController.js'
import {
  listWorkspaceMembers,
  removeWorkspaceMember,
  transferWorkspaceOwnership,
  updateWorkspaceMemberRole,
} from '../controllers/workspaceMemberController.js'
import {
  createProject,
  listWorkspaceProjects,
} from '../controllers/projectController.js'
import { listWorkspaceMessages, sendWorkspaceMessage } from '../controllers/messageController.js'
import { getWorkspaceConversationReaders, markWorkspaceMessagesRead } from '../controllers/conversationReadController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'
import {
  createAIConversation,
  deleteAIConversation,
  getAIConversation,
  listAIConversations,
  sendAIConversationMessage,
  summarizeAIConversation,
} from '../controllers/workspaceAIController.js'
import { suggestWorkspaceConversationTasks } from '../controllers/workspaceAITaskSuggestionController.js'
import { generateProjectAIReport, listProjectAIReports } from '../controllers/projectAIReportController.js'
import {
  createMeetingNote,
  deleteMeetingNote,
  generateMeetingNotes,
  getMeetingNote,
  linkMeetingNoteTask,
  listMeetingNotes,
  updateMeetingNote,
} from '../controllers/meetingNoteController.js'
import { searchWorkspaceContent } from '../controllers/workspaceSearchController.js'

const workspaceRoutes = Router()

workspaceRoutes.post('/', authMiddleware, createWorkspace)
workspaceRoutes.post('/invitations/accept', authMiddleware, acceptWorkspaceInvitation)
workspaceRoutes.post('/:workspaceId/invitations', authMiddleware, inviteWorkspaceMember)
workspaceRoutes.delete('/:workspaceId/invitations/:invitationId', authMiddleware, revokeWorkspaceInvitation)
workspaceRoutes.get('/:workspaceId/members', authMiddleware, listWorkspaceMembers)
workspaceRoutes.patch('/:workspaceId/members/:memberId/role', authMiddleware, updateWorkspaceMemberRole)
workspaceRoutes.delete('/:workspaceId/members/me', authMiddleware, leaveWorkspace)
workspaceRoutes.delete('/:workspaceId/members/:memberId', authMiddleware, removeWorkspaceMember)
workspaceRoutes.patch('/:workspaceId/transfer-ownership', authMiddleware, transferWorkspaceOwnership)
workspaceRoutes.post('/:workspaceId/ai/conversations', authMiddleware, createAIConversation)
workspaceRoutes.get('/:workspaceId/ai/conversations', authMiddleware, listAIConversations)
workspaceRoutes.get('/:workspaceId/ai/conversations/:conversationId', authMiddleware, getAIConversation)
workspaceRoutes.post('/:workspaceId/ai/conversations/:conversationId/messages', authMiddleware, sendAIConversationMessage)
workspaceRoutes.post('/:workspaceId/ai/conversations/:conversationId/summarize', authMiddleware, summarizeAIConversation)
workspaceRoutes.post('/:workspaceId/ai/task-suggestions', authMiddleware, suggestWorkspaceConversationTasks)
workspaceRoutes.post('/:workspaceId/ai/search', authMiddleware, searchWorkspaceContent)
workspaceRoutes.post('/:workspaceId/ai/meeting-notes/generate', authMiddleware, generateMeetingNotes)
workspaceRoutes.post('/:workspaceId/ai/meeting-notes', authMiddleware, createMeetingNote)
workspaceRoutes.get('/:workspaceId/ai/meeting-notes', authMiddleware, listMeetingNotes)
workspaceRoutes.get('/:workspaceId/ai/meeting-notes/:noteId', authMiddleware, getMeetingNote)
workspaceRoutes.patch('/:workspaceId/ai/meeting-notes/:noteId', authMiddleware, updateMeetingNote)
workspaceRoutes.delete('/:workspaceId/ai/meeting-notes/:noteId', authMiddleware, deleteMeetingNote)
workspaceRoutes.post('/:workspaceId/ai/meeting-notes/:noteId/action-items/:actionItemId/task', authMiddleware, linkMeetingNoteTask)
workspaceRoutes.get('/:workspaceId/projects/:projectId/ai/progress-reports', authMiddleware, listProjectAIReports)
workspaceRoutes.post('/:workspaceId/projects/:projectId/ai/progress-report', authMiddleware, generateProjectAIReport)
workspaceRoutes.delete('/:workspaceId/ai/conversations/:conversationId', authMiddleware, deleteAIConversation)
workspaceRoutes.post('/:workspaceId/projects', authMiddleware, createProject)
workspaceRoutes.get('/:workspaceId/projects', authMiddleware, listWorkspaceProjects)
workspaceRoutes.post('/:workspaceId/messages', authMiddleware, sendWorkspaceMessage)
workspaceRoutes.get('/:workspaceId/messages', authMiddleware, listWorkspaceMessages)
workspaceRoutes.post('/:workspaceId/messages/read', authMiddleware, markWorkspaceMessagesRead)
workspaceRoutes.get('/:workspaceId/messages/readers', authMiddleware, getWorkspaceConversationReaders)
workspaceRoutes.get('/', authMiddleware, listWorkspaces)
workspaceRoutes.get('/:workspaceId', authMiddleware, getWorkspace)

export default workspaceRoutes
