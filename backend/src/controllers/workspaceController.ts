import type { RequestHandler } from 'express'
import type { ParamsDictionary } from 'express-serve-static-core'
import { createHash, randomBytes } from 'node:crypto'
import mongoose, { Types } from 'mongoose'
import User from '../models/User.js'
import WorkspaceInvitation from '../models/WorkspaceInvitation.js'
import Workspace, {
  type WorkspaceMembership,
  type WorkspaceVisibility,
} from '../models/Workspace.js'
import { canManageWorkspace, getWorkspaceAccess } from '../services/workspaceAccess.js'
import { publishWorkspaceCreatedToUser, publishWorkspaceEvent, publishWorkspaceEventToUser, revokeWorkspaceSocketAccess } from '../realtime/socketServer.js'
import { recordActivity } from '../services/activityService.js'

interface WorkspaceCreateBody {
  name?: unknown
  description?: unknown
  visibility?: unknown
}

interface WorkspaceResponse {
  id: string
  name: string
  description: string | null
  owner: string
  members: Array<{
    user: string
    role: 'owner' | 'admin' | 'member'
    joinedAt: Date
  }>
  visibility: WorkspaceVisibility
  createdAt: Date
  updatedAt: Date
}

interface SuccessResponse {
  success: true
  message: string
  workspace: WorkspaceResponse
}

interface ErrorResponse {
  success: false
  message: string
}

interface PublicUserSummary {
  _id: Types.ObjectId
  name: string
  email: string
  avatar?: string
  bio?: string
}

type PopulatedMembership = Omit<WorkspaceMembership, 'user'> & {
  user: PublicUserSummary | null
}

interface PopulatedWorkspace {
  id: string
  name: string
  description?: string
  owner: PublicUserSummary | null
  members: PopulatedMembership[]
  visibility: WorkspaceVisibility
  createdAt: Date
  updatedAt: Date
}

interface WorkspaceSummary {
  id: string
  name: string
  description: string | null
  owner: PublicUserSummaryResponse | null
  members: Array<{
    user: PublicUserSummaryResponse | null
    role: WorkspaceMembership['role']
    joinedAt: Date
  }>
  visibility: WorkspaceVisibility
  createdAt: Date
  updatedAt: Date
}

interface PublicUserSummaryResponse {
  id: string
  name: string
  email: string
  avatar: string | null
  bio: string | null
}

interface WorkspaceListResponse {
  success: true
  workspaces: WorkspaceSummary[]
}

interface WorkspaceDetailResponse {
  success: true
  workspace: WorkspaceSummary
}

interface InvitationCreateBody {
  email?: unknown
}

interface InvitationAcceptBody {
  token?: unknown
}

interface InvitationResponse {
  success: true
  message: string
  invitation: {
    id: string
    workspaceId: string
    email: string
    status: 'pending'
    expiresAt: Date
  }
  token?: string
}

interface ActionResponse {
  success: true
  message: string
}

type InvitationActionResponse = ActionResponse | ErrorResponse

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const invitationLifetimeMilliseconds = 7 * 24 * 60 * 60 * 1000

const allowedFields = new Set(['name', 'description', 'visibility'])
const validVisibilities = new Set<WorkspaceVisibility>(['private', 'public'])
const publicUserFields = 'name email avatar bio'

function invitationTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  )
}

export const inviteWorkspaceMember: RequestHandler<
  { workspaceId: string },
  InvitationResponse | ErrorResponse,
  InvitationCreateBody
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { workspaceId } = request.params
  if (!mongoose.isObjectIdOrHexString(workspaceId)) {
    response.status(400).json({ success: false, message: 'Workspace ID is invalid.' })
    return
  }

  const body: unknown = request.body
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    response.status(400).json({ success: false, message: 'An invitation email is required.' })
    return
  }

  const values = body as Record<string, unknown>
  if (Object.keys(values).some((field) => field !== 'email')) {
    response.status(400).json({ success: false, message: 'Only an email address can be provided.' })
    return
  }
  if (typeof values.email !== 'string' || !values.email.trim()) {
    response.status(400).json({ success: false, message: 'A valid email address is required.' })
    return
  }

  const email = values.email.trim().toLowerCase()
  if (email.length > 254 || !emailPattern.test(email)) {
    response.status(400).json({ success: false, message: 'Enter a valid email address.' })
    return
  }

  try {
    const { workspace, role } = await getWorkspaceAccess(workspaceId, authenticatedUser.userId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Workspace was not found.' })
      return
    }
    if (!canManageWorkspace(role)) {
      response.status(403).json({ success: false, message: 'Only workspace owners and admins can invite members.' })
      return
    }

    const existingUser = await User.findOne({ email }).select('_id')
    if (
      existingUser &&
      workspace.members.some((member) => member.user.toString() === existingUser.id)
    ) {
      response.status(409).json({ success: false, message: 'This user is already a workspace member.' })
      return
    }

    const now = new Date()
    await WorkspaceInvitation.updateMany(
      { workspace: workspace._id, email, status: 'pending', expiresAt: { $lte: now } },
      { $set: { status: 'expired' } },
    )

    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(now.getTime() + invitationLifetimeMilliseconds)
    const invitation = new WorkspaceInvitation({
      workspace: workspace._id,
      email,
      invitedBy: authenticatedUser.userId,
      tokenHash: invitationTokenHash(token),
      expiresAt,
    })
    await invitation.save()
    const includeDevelopmentToken = process.env.NODE_ENV !== 'production'

    response.status(201).json({
      success: true,
      message: includeDevelopmentToken
        ? 'Invitation created. Email delivery is not configured; share the token securely.'
        : 'Invitation created. Email delivery is not configured.',
      invitation: {
        id: invitation.id,
        workspaceId: workspace.id,
        email: invitation.email,
        status: 'pending',
        expiresAt: invitation.expiresAt,
      },
      ...(includeDevelopmentToken ? { token } : {}),
    })
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      response.status(409).json({ success: false, message: 'A pending invitation already exists for this email.' })
      return
    }
    if (error instanceof mongoose.Error.ValidationError) {
      response.status(400).json({ success: false, message: 'Invitation data is invalid.' })
      return
    }

    console.error('Workspace invitation creation failed:', error)
    response.status(500).json({ success: false, message: 'Unable to create the invitation right now.' })
  }
}

export const acceptWorkspaceInvitation: RequestHandler<
  ParamsDictionary,
  InvitationActionResponse,
  InvitationAcceptBody
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const body: unknown = request.body
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    response.status(400).json({ success: false, message: 'An invitation token is required.' })
    return
  }

  const values = body as Record<string, unknown>
  if (Object.keys(values).some((field) => field !== 'token')) {
    response.status(400).json({ success: false, message: 'Only an invitation token can be provided.' })
    return
  }
  if (typeof values.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(values.token)) {
    response.status(400).json({ success: false, message: 'A valid invitation token is required.' })
    return
  }

  const tokenHash = invitationTokenHash(values.token)
  const session = await mongoose.startSession()
  type AcceptOutcome =
    | 'accepted'
    | 'not_found'
    | 'processed'
    | 'expired'
    | 'wrong_email'
    | 'user_missing'
    | 'workspace_missing'
    | 'already_member'
  const outcome: { value: AcceptOutcome } = { value: 'not_found' }
  let acceptedWorkspaceId = ''
  let acceptedInvitationId = ''
  let acceptedMemberIds: string[] = []

  try {
    await session.withTransaction(async () => {
      const invitation = await WorkspaceInvitation.findOne({ tokenHash }).session(session)
      if (!invitation) {
        outcome.value = 'not_found'
        return
      }
      if (invitation.status !== 'pending') {
        outcome.value = 'processed'
        return
      }
      if (invitation.expiresAt.getTime() <= Date.now()) {
        invitation.status = 'expired'
        await invitation.save({ session })
        outcome.value = 'expired'
        return
      }

      const user = await User.findById(authenticatedUser.userId).select('email').session(session)
      if (!user) {
        outcome.value = 'user_missing'
        return
      }
      if (user.email !== invitation.email) {
        outcome.value = 'wrong_email'
        return
      }

      const workspace = await Workspace.findById(invitation.workspace).session(session)
      if (!workspace) {
        outcome.value = 'workspace_missing'
        return
      }
      if (workspace.members.some((member) => member.user.toString() === authenticatedUser.userId)) {
        outcome.value = 'already_member'
        return
      }

      workspace.members.push({
        user: new Types.ObjectId(authenticatedUser.userId),
        role: 'member',
        joinedAt: new Date(),
      })
      await workspace.save({ session })

      invitation.status = 'accepted'
      await invitation.save({ session })
      acceptedWorkspaceId = workspace.id
      acceptedInvitationId = invitation.id
      acceptedMemberIds = workspace.members.map((member) => member.user.toString())
      outcome.value = 'accepted'
    })
  } catch (error) {
    console.error('Workspace invitation acceptance failed:', error)
    response.status(500).json({ success: false, message: 'Unable to accept the invitation right now.' })
    return
  } finally {
    await session.endSession()
  }

  if (outcome.value === 'accepted') {
    publishWorkspaceEvent(acceptedWorkspaceId, 'workspace:memberAdded', { workspaceId: acceptedWorkspaceId, userId: authenticatedUser.userId, role: 'member' })
    publishWorkspaceEventToUser(authenticatedUser.userId, 'workspace:memberAdded', { workspaceId: acceptedWorkspaceId, userId: authenticatedUser.userId, role: 'member' })
    await recordActivity({
      actorId: authenticatedUser.userId,
      recipientIds: acceptedMemberIds,
      workspaceId: acceptedWorkspaceId,
      type: 'workspace-invitation-accepted',
      message: 'A teammate accepted your workspace invitation.',
      sourceId: acceptedInvitationId,
    })
    response.status(200).json({ success: true, message: 'Workspace invitation accepted.' })
  } else if (outcome.value === 'not_found') {
    response.status(404).json({ success: false, message: 'Invitation was not found.' })
  } else if (outcome.value === 'processed') {
    response.status(409).json({ success: false, message: 'Invitation is no longer pending.' })
  } else if (outcome.value === 'expired') {
    response.status(410).json({ success: false, message: 'Invitation has expired.' })
  } else if (outcome.value === 'wrong_email') {
    response.status(403).json({ success: false, message: 'Invitation email does not match the authenticated user.' })
  } else if (outcome.value === 'user_missing') {
    response.status(401).json({ success: false, message: 'Authenticated user was not found.' })
  } else if (outcome.value === 'workspace_missing') {
    response.status(404).json({ success: false, message: 'Workspace was not found.' })
  } else {
    response.status(409).json({ success: false, message: 'User is already a workspace member.' })
  }
}

export const revokeWorkspaceInvitation: RequestHandler<
  { workspaceId: string; invitationId: string },
  InvitationActionResponse
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { workspaceId, invitationId } = request.params
  if (!mongoose.isObjectIdOrHexString(workspaceId) || !mongoose.isObjectIdOrHexString(invitationId)) {
    response.status(400).json({ success: false, message: 'Workspace or invitation ID is invalid.' })
    return
  }

  try {
    const { workspace, role } = await getWorkspaceAccess(workspaceId, authenticatedUser.userId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Workspace was not found.' })
      return
    }
    if (!canManageWorkspace(role)) {
      response.status(403).json({ success: false, message: 'Only workspace owners and admins can revoke invitations.' })
      return
    }

    const invitation = await WorkspaceInvitation.findOne({ _id: invitationId, workspace: workspace._id })
    if (!invitation) {
      response.status(404).json({ success: false, message: 'Invitation was not found.' })
      return
    }
    if (invitation.status !== 'pending') {
      response.status(409).json({ success: false, message: 'Invitation is no longer pending.' })
      return
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
      invitation.status = 'expired'
      await invitation.save()
      response.status(410).json({ success: false, message: 'Invitation has expired.' })
      return
    }

    invitation.status = 'revoked'
    await invitation.save()
    response.status(200).json({ success: true, message: 'Invitation revoked.' })
  } catch (error) {
    console.error('Workspace invitation revocation failed:', error)
    response.status(500).json({ success: false, message: 'Unable to revoke the invitation right now.' })
  }
}

export const leaveWorkspace: RequestHandler<
  { workspaceId: string },
  InvitationActionResponse
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { workspaceId } = request.params
  if (!mongoose.isObjectIdOrHexString(workspaceId)) {
    response.status(400).json({ success: false, message: 'Workspace ID is invalid.' })
    return
  }

  try {
    const workspace = await Workspace.findById(workspaceId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Workspace was not found.' })
      return
    }

    const memberIndex = workspace.members.findIndex(
      (member) => member.user.toString() === authenticatedUser.userId,
    )
    if (memberIndex < 0) {
      response.status(403).json({ success: false, message: 'You are not a member of this workspace.' })
      return
    }
    if (workspace.owner.toString() === authenticatedUser.userId) {
      response.status(409).json({ success: false, message: 'Workspace owners cannot leave before transferring ownership.' })
      return
    }

    workspace.members.splice(memberIndex, 1)
    await workspace.save()
    publishWorkspaceEvent(workspace.id, 'workspace:memberRemoved', { workspaceId: workspace.id, userId: authenticatedUser.userId })
    await revokeWorkspaceSocketAccess(workspace.id, authenticatedUser.userId)
    response.status(200).json({ success: true, message: 'You left the workspace.' })
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      response.status(400).json({ success: false, message: 'Workspace membership is invalid.' })
      return
    }

    console.error('Leaving workspace failed:', error)
    response.status(500).json({ success: false, message: 'Unable to leave the workspace right now.' })
  }
}

function toPublicUser(user: PublicUserSummary | null): PublicUserSummaryResponse | null {
  if (!user) return null

  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    avatar: user.avatar ?? null,
    bio: user.bio ?? null,
  }
}

function toWorkspaceSummary(workspace: PopulatedWorkspace): WorkspaceSummary {
  return {
    id: workspace.id,
    name: workspace.name,
    description: workspace.description ?? null,
    owner: toPublicUser(workspace.owner),
    members: workspace.members.map((member) => ({
      user: toPublicUser(member.user),
      role: member.role,
      joinedAt: member.joinedAt,
    })),
    visibility: workspace.visibility,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  }
}

export const listWorkspaces: RequestHandler<
  ParamsDictionary,
  WorkspaceListResponse | ErrorResponse
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  try {
    const workspaces = await Workspace.find({ 'members.user': authenticatedUser.userId })
      .sort({ createdAt: -1 })
      .populate<{ owner: PublicUserSummary | null }>({ path: 'owner', select: publicUserFields })
      .populate<{ members: PopulatedMembership[] }>({
        path: 'members.user',
        select: publicUserFields,
      })

    response.status(200).json({
      success: true,
      workspaces: workspaces.map((workspace) => toWorkspaceSummary(workspace)),
    })
  } catch (error) {
    console.error('Workspace listing failed:', error)
    response.status(500).json({ success: false, message: 'Unable to retrieve workspaces right now.' })
  }
}

export const getWorkspace: RequestHandler<
  { workspaceId: string },
  WorkspaceDetailResponse | ErrorResponse
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { workspaceId } = request.params
  if (!mongoose.isObjectIdOrHexString(workspaceId)) {
    response.status(400).json({ success: false, message: 'Workspace ID is invalid.' })
    return
  }

  try {
    const workspace = await Workspace.findById(workspaceId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Workspace was not found.' })
      return
    }

    const isMember = workspace.members.some(
      (member) => member.user.toString() === authenticatedUser.userId,
    )
    if (!isMember) {
      response.status(403).json({ success: false, message: 'You are not a member of this workspace.' })
      return
    }

    const populatedWorkspace = await workspace.populate<{
      owner: PublicUserSummary | null
      members: PopulatedMembership[]
    }>([
      { path: 'owner', select: publicUserFields },
      { path: 'members.user', select: publicUserFields },
    ])

    response.status(200).json({
      success: true,
      workspace: toWorkspaceSummary(populatedWorkspace),
    })
  } catch (error) {
    console.error('Workspace retrieval failed:', error)
    response.status(500).json({ success: false, message: 'Unable to retrieve the workspace right now.' })
  }
}

export const createWorkspace: RequestHandler<
  ParamsDictionary,
  SuccessResponse | ErrorResponse,
  WorkspaceCreateBody
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const body: unknown = request.body
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    response.status(400).json({ success: false, message: 'A workspace object is required.' })
    return
  }

  const values = body as Record<string, unknown>
  if (Object.keys(values).some((field) => !allowedFields.has(field))) {
    response.status(400).json({
      success: false,
      message: 'Only name, description, and visibility can be provided.',
    })
    return
  }

  if (typeof values.name !== 'string') {
    response.status(400).json({ success: false, message: 'Workspace name is required.' })
    return
  }

  const name = values.name.trim()
  if (!name || name.length > 100) {
    response.status(400).json({
      success: false,
      message: 'Workspace name must be between 1 and 100 characters.',
    })
    return
  }

  let description: string | undefined
  if (values.description !== undefined) {
    if (typeof values.description !== 'string') {
      response.status(400).json({ success: false, message: 'Description must be a string.' })
      return
    }

    description = values.description.trim()
    if (description.length > 1000) {
      response.status(400).json({
        success: false,
        message: 'Description must be at most 1000 characters.',
      })
      return
    }
    if (!description) description = undefined
  }

  let visibility: WorkspaceVisibility = 'private'
  if (values.visibility !== undefined) {
    if (typeof values.visibility !== 'string' || !validVisibilities.has(values.visibility as WorkspaceVisibility)) {
      response.status(400).json({ success: false, message: 'Visibility must be private or public.' })
      return
    }
    visibility = values.visibility as WorkspaceVisibility
  }

  try {
    const userExists = await User.exists({ _id: authenticatedUser.userId })
    if (!userExists) {
      response.status(401).json({ success: false, message: 'Authenticated user was not found.' })
      return
    }

    const workspace = new Workspace({
      name,
      ...(description ? { description } : {}),
      owner: authenticatedUser.userId,
      visibility,
    })
    await workspace.save()
    publishWorkspaceCreatedToUser(authenticatedUser.userId, {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description ?? null,
      visibility: workspace.visibility,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
    })

    response.status(201).json({
      success: true,
      message: 'Workspace created successfully.',
      workspace: {
        id: workspace.id,
        name: workspace.name,
        description: workspace.description ?? null,
        owner: workspace.owner.toString(),
        members: workspace.members.map((member) => ({
          user: member.user.toString(),
          role: member.role,
          joinedAt: member.joinedAt,
        })),
        visibility: workspace.visibility,
        createdAt: workspace.createdAt,
        updatedAt: workspace.updatedAt,
      },
    })
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      response.status(400).json({ success: false, message: 'Workspace data is invalid.' })
      return
    }

    console.error('Workspace creation failed:', error)
    response.status(500).json({
      success: false,
      message: 'Unable to create the workspace right now.',
    })
  }
}
