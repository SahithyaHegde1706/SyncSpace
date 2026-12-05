import assert from 'node:assert/strict'
import test from 'node:test'
import { Types } from 'mongoose'
import { deleteMessage, editMessage, parseCreateBody, sendWorkspaceMessage } from '../src/controllers/messageController.js'
import Message, { type MessageDocument } from '../src/models/Message.js'
import Workspace from '../src/models/Workspace.js'

const userId = '507f1f77bcf86cd799439011'
const workspaceId = '507f1f77bcf86cd799439012'
const parentId = '507f1f77bcf86cd799439013'
const messageId = '507f1f77bcf86cd799439014'

function responseRecorder() {
  return {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) { this.statusCode = code; return this },
    json(body: unknown) { this.body = body; return this },
  }
}

function request(params: Record<string, string>, body: unknown) {
  return { params, body, auth: { userId } } as never
}

test('text message routes preserve create, reply, edit, delete and tolerate legacy attachment metadata', async () => {
  const existingMessages = new Map<string, MessageDocument>()
  const parent = {
    _id: new Types.ObjectId(parentId),
    workspace: new Types.ObjectId(workspaceId),
    project: undefined,
  }
  const workspace = {
    _id: new Types.ObjectId(workspaceId),
    id: workspaceId,
    name: 'Workspace',
    members: [{ user: new Types.ObjectId(userId), role: 'owner' }],
  }
  const originalFindById = Message.findById
  const originalWorkspaceFindById = Workspace.findById
  const originalSave = Message.prototype.save
  const originalPopulate = Message.prototype.populate

  Workspace.findById = (() => Promise.resolve(workspace)) as unknown as typeof Workspace.findById
  Message.findById = ((id: string) => {
    if (id === parentId) return { select: () => ({ lean: async () => parent }) }
    return Promise.resolve(existingMessages.get(id) ?? null)
  }) as unknown as typeof Message.findById
  Message.prototype.save = (async function (this: MessageDocument) {
    const now = new Date()
    this.createdAt ??= now
    this.updatedAt = now
    existingMessages.set(this._id.toString(), this)
    return this
  }) as typeof Message.prototype.save
  Message.prototype.populate = (async function (this: MessageDocument) { return this }) as typeof Message.prototype.populate

  try {
    const createdResponse = responseRecorder()
    await sendWorkspaceMessage(request({ workspaceId }, { content: '  Update the release plan  ', replyTo: parentId }), createdResponse as never, (() => undefined) as never)
    assert.equal(createdResponse.statusCode, 201)
    const created = (createdResponse.body as { message: { id: string; content: string; replyTo: string; attachments?: unknown } }).message
    assert.equal(created.content, 'Update the release plan')
    assert.equal(created.replyTo, parentId)
    assert.equal('attachments' in created, false)

    const legacy = new Message({
      _id: new Types.ObjectId(messageId),
      workspace: new Types.ObjectId(workspaceId),
      sender: new Types.ObjectId(userId),
      content: 'Legacy message',
      attachments: [{ url: 'invalid legacy URL', fileName: null }, null],
    })
    existingMessages.set(messageId, legacy)
    await assert.doesNotReject(() => legacy.validate())

    const editedResponse = responseRecorder()
    await editMessage(request({ messageId }, { content: '  Edited legacy message  ' }), editedResponse as never, (() => undefined) as never)
    assert.equal(editedResponse.statusCode, 200)
    assert.equal(legacy.content, 'Edited legacy message')
    assert.equal(legacy.attachments.length, 2)

    const deletedResponse = responseRecorder()
    await deleteMessage(request({ messageId }, {}), deletedResponse as never, (() => undefined) as never)
    assert.equal(deletedResponse.statusCode, 200)
    assert.ok(legacy.deletedAt instanceof Date)
    assert.equal(legacy.attachments.length, 2)

    const unsupportedResponse = responseRecorder()
    await sendWorkspaceMessage(request({ workspaceId }, { content: 'Text', attachmentIds: [parentId] }), unsupportedResponse as never, (() => undefined) as never)
    assert.equal(unsupportedResponse.statusCode, 400)
  } finally {
    Message.findById = originalFindById
    Workspace.findById = originalWorkspaceFindById
    Message.prototype.save = originalSave
    Message.prototype.populate = originalPopulate
  }
})

test('message creation accepts text and replies but rejects attachment fields and empty content', () => {
  assert.deepEqual(parseCreateBody({ content: 'Hello', replyTo: parentId }), {
    ok: true,
    content: 'Hello',
    replyTo: parentId,
  })
  assert.equal(parseCreateBody({ content: 'Hello', attachmentIds: [parentId] }).ok, false)
  assert.equal(parseCreateBody({ content: '   ' }).ok, false)
})
