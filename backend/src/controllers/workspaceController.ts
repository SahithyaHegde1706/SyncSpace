import type { RequestHandler } from 'express'
import type { ParamsDictionary } from 'express-serve-static-core'
import mongoose, { Types } from 'mongoose'
import User from '../models/User.js'
import Workspace, {
  type WorkspaceMembership,
  type WorkspaceVisibility,
} from '../models/Workspace.js'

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

const allowedFields = new Set(['name', 'description', 'visibility'])
const validVisibilities = new Set<WorkspaceVisibility>(['private', 'public'])
const publicUserFields = 'name email avatar bio'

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
