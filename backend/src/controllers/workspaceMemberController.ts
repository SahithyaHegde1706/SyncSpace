import type { RequestHandler } from 'express'
import mongoose, { Types } from 'mongoose'
import User from '../models/User.js'
import { type WorkspaceMemberRole, type WorkspaceMembership } from '../models/Workspace.js'
import {
  canRemoveWorkspaceMember,
  getWorkspaceAccess,
} from '../services/workspaceAccess.js'
import { publishWorkspaceEvent, revokeWorkspaceSocketAccess } from '../realtime/socketServer.js'
import { recordActivity } from '../services/activityService.js'

const publicUserFields = 'name email avatar bio'
const assignableRoles = new Set<WorkspaceMemberRole>(['admin', 'member'])

interface PublicUser {
  _id: Types.ObjectId
  name: string
  email: string
  avatar?: string
  bio?: string
}

type PopulatedMembership = Omit<WorkspaceMembership, 'user'> & {
  user: PublicUser | null
}

type WorkspaceMemberResponse = {
  id: string
  name: string
  email: string
  avatar: string | null
  bio: string | null
}

function fail(response: Parameters<RequestHandler>[1], status: number, message: string): void {
  response.status(status).json({ success: false, message })
}

function routeId(value: string | string[] | undefined): string | null {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value)
    ? new Types.ObjectId(value).toString()
    : null
}

function publicUser(user: PublicUser | null): WorkspaceMemberResponse | null {
  if (!user) return null
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    avatar: user.avatar ?? null,
    bio: user.bio ?? null,
  }
}

export const updateWorkspaceMemberRole: RequestHandler = async (request, response) => {
  const actorId = request.auth?.userId
  const workspaceId = routeId(request.params.workspaceId)
  const memberId = routeId(request.params.memberId)
  if (!actorId) return fail(response, 401, 'Authentication is required.')
  if (!workspaceId || !memberId) return fail(response, 400, 'Workspace or member ID is invalid.')

  const body: unknown = request.body
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail(response, 400, 'A member role is required.')
  }
  const values = body as Record<string, unknown>
  if (Object.keys(values).some((key) => key !== 'role') || typeof values.role !== 'string' || !assignableRoles.has(values.role as WorkspaceMemberRole)) {
    return fail(response, 400, 'Role must be admin or member.')
  }

  try {
    const { workspace, role } = await getWorkspaceAccess(workspaceId, actorId)
    if (!workspace) return fail(response, 404, 'Workspace was not found.')
    if (role !== 'owner' || workspace.owner.toString() !== actorId) {
      return fail(response, 403, 'Only the workspace owner can change member roles.')
    }
    const target = workspace.members.find((member) => member.user.toString() === memberId)
    if (!target) return fail(response, 404, 'Workspace member was not found.')
    if (workspace.owner.toString() === memberId || target.role === 'owner') {
      return fail(response, 409, 'The workspace owner role cannot be changed.')
    }

    target.role = values.role as 'admin' | 'member'
    await workspace.save()
    publishWorkspaceEvent(workspace.id, 'workspace:roleChanged', { workspaceId: workspace.id, userId: memberId, role: target.role })
    await recordActivity({
      actorId,
      recipientIds: workspace.members.map((member) => member.user.toString()),
      workspaceId: workspace.id,
      type: 'workspace-role-changed',
      message: `Changed a workspace member's role to ${target.role}.`,
      sourceId: `${memberId}:${workspace.updatedAt.toISOString()}`,
    })
    return response.status(200).json({
      success: true,
      message: 'Workspace member role updated.',
      member: { user: memberId, role: target.role },
    })
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
      return fail(response, 400, 'Workspace member role is invalid.')
    }
    return fail(response, 500, 'Unable to update the workspace member role.')
  }
}

export const removeWorkspaceMember: RequestHandler = async (request, response) => {
  const actorId = request.auth?.userId
  const workspaceId = routeId(request.params.workspaceId)
  const memberId = routeId(request.params.memberId)
  if (!actorId) return fail(response, 401, 'Authentication is required.')
  if (!workspaceId || !memberId) return fail(response, 400, 'Workspace or member ID is invalid.')

  const session = await mongoose.startSession()
  const outcome: { value: 'removed' | 'missing-workspace' | 'not-member' | 'missing-target' | 'owner-protected' | 'forbidden' } = { value: 'missing-workspace' }
  try {
    await session.withTransaction(async () => {
      const { workspace, role } = await getWorkspaceAccess(workspaceId, actorId, session)
      if (!workspace) {
        outcome.value = 'missing-workspace'
        return
      }
      if (!role) {
        outcome.value = 'not-member'
        return
      }
      const targetIndex = workspace.members.findIndex((member) => member.user.toString() === memberId)
      if (targetIndex < 0) {
        outcome.value = 'missing-target'
        return
      }
      const target = workspace.members[targetIndex]!
      if (workspace.owner.toString() === memberId || target.role === 'owner') {
        outcome.value = 'owner-protected'
        return
      }
      if (!canRemoveWorkspaceMember(role, target.role)) {
        outcome.value = 'forbidden'
        return
      }
      workspace.members.splice(targetIndex, 1)
      await workspace.save({ session })
      outcome.value = 'removed'
    })
  } catch {
    return fail(response, 500, 'Unable to remove the workspace member.')
  } finally {
    await session.endSession()
  }

  if (outcome.value === 'removed') {
    publishWorkspaceEvent(workspaceId, 'workspace:memberRemoved', { workspaceId, userId: memberId })
    await revokeWorkspaceSocketAccess(workspaceId, memberId)
    return response.status(200).json({ success: true, message: 'Workspace member removed.' })
  }
  if (outcome.value === 'missing-workspace') return fail(response, 404, 'Workspace was not found.')
  if (outcome.value === 'missing-target') return fail(response, 404, 'Workspace member was not found.')
  if (outcome.value === 'not-member') return fail(response, 403, 'You are not a member of this workspace.')
  if (outcome.value === 'owner-protected') return fail(response, 409, 'The workspace owner cannot be removed.')
  return fail(response, 403, 'You are not allowed to remove this workspace member.')
}

export const transferWorkspaceOwnership: RequestHandler = async (request, response) => {
  const actorId = request.auth?.userId
  const workspaceId = routeId(request.params.workspaceId)
  if (!actorId) return fail(response, 401, 'Authentication is required.')
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')

  const body: unknown = request.body
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail(response, 400, 'A new owner ID is required.')
  }
  const values = body as Record<string, unknown>
  if (Object.keys(values).some((key) => key !== 'newOwnerId') || typeof values.newOwnerId !== 'string' || !mongoose.isObjectIdOrHexString(values.newOwnerId)) {
    return fail(response, 400, 'A valid newOwnerId is required.')
  }
  const newOwnerId = new Types.ObjectId(values.newOwnerId).toString()
  if (newOwnerId === actorId) return fail(response, 400, 'The new owner must be another workspace member.')

  const session = await mongoose.startSession()
  const outcome: { value: 'transferred' | 'missing-workspace' | 'forbidden' | 'missing-member' | 'user-missing' } = { value: 'missing-workspace' }
  try {
    await session.withTransaction(async () => {
      const { workspace, role } = await getWorkspaceAccess(workspaceId, actorId, session)
      if (!workspace) {
        outcome.value = 'missing-workspace'
        return
      }
      if (role !== 'owner' || workspace.owner.toString() !== actorId) {
        outcome.value = 'forbidden'
        return
      }
      const currentOwnerMembership = workspace.members.find((member) => member.user.toString() === actorId)
      const newOwnerMembership = workspace.members.find((member) => member.user.toString() === newOwnerId)
      if (!currentOwnerMembership || !newOwnerMembership) {
        outcome.value = 'missing-member'
        return
      }
      const userExists = await User.exists({ _id: newOwnerId }).session(session)
      if (!userExists) {
        outcome.value = 'user-missing'
        return
      }

      currentOwnerMembership.role = 'admin'
      newOwnerMembership.role = 'owner'
      workspace.owner = new Types.ObjectId(newOwnerId)
      await workspace.save({ session })
      outcome.value = 'transferred'
    })
  } catch {
    return fail(response, 500, 'Unable to transfer workspace ownership.')
  } finally {
    await session.endSession()
  }

  if (outcome.value === 'transferred') {
    publishWorkspaceEvent(workspaceId, 'workspace:ownershipTransferred', { workspaceId, previousOwnerId: actorId, newOwnerId })
    return response.status(200).json({ success: true, message: 'Workspace ownership transferred.' })
  }
  if (outcome.value === 'missing-workspace') return fail(response, 404, 'Workspace was not found.')
  if (outcome.value === 'forbidden') return fail(response, 403, 'Only the current workspace owner can transfer ownership.')
  if (outcome.value === 'user-missing') return fail(response, 404, 'The new owner account was not found.')
  return fail(response, 400, 'The new owner must already be a workspace member.')
}

export const listWorkspaceMembers: RequestHandler = async (request, response) => {
  const actorId = request.auth?.userId
  const workspaceId = routeId(request.params.workspaceId)
  if (!actorId) return fail(response, 401, 'Authentication is required.')
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')

  try {
    const { workspace, role } = await getWorkspaceAccess(workspaceId, actorId)
    if (!workspace) return fail(response, 404, 'Workspace was not found.')
    if (!role) return fail(response, 403, 'You are not a member of this workspace.')

    const populated = await workspace.populate<{ members: PopulatedMembership[] }>({
      path: 'members.user',
      select: publicUserFields,
    })
    return response.status(200).json({
      success: true,
      members: populated.members.map((member) => ({
        user: publicUser(member.user),
        role: member.role,
        joinedAt: member.joinedAt,
      })),
    })
  } catch {
    return fail(response, 500, 'Unable to retrieve workspace members.')
  }
}
