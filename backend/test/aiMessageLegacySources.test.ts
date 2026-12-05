import assert from 'node:assert/strict'
import test from 'node:test'
import { Types } from 'mongoose'
import AIMessage from '../src/models/AIMessage.js'
import { buildAssistantHistory, publicMessage } from '../src/controllers/workspaceAIController.js'

test('assistant history contains workspace context and conversation history without document context', () => {
  const history = buildAssistantHistory('{"workspace":"planning"}', [
    { role: 'user', content: 'Help plan the launch.' },
    { role: 'assistant', content: 'We can start with milestones.' },
  ])

  assert.equal(history.length, 3)
  assert.match(history[0]!.text, /workspace reference facts/)
  assert.deepEqual(history.slice(1), [
    { role: 'user', text: 'Help plan the launch.' },
    { role: 'model', text: 'We can start with milestones.' },
  ])
  assert.ok(history.every((turn) => !turn.text.toLowerCase().includes('document')))
})

test('legacy document source metadata does not block AI message loading or API serialization', async () => {
  const message = AIMessage.hydrate({
    _id: new Types.ObjectId(),
    conversation: new Types.ObjectId(),
    workspace: new Types.ObjectId(),
    role: 'assistant',
    content: 'A saved assistant response.',
    sources: [{ obsoleteDocument: { nested: true }, oldCitationShape: ['legacy'] }],
    createdAt: new Date(),
  })

  await assert.doesNotReject(message.validate())
  const response = publicMessage(message)
  assert.equal(response.content, 'A saved assistant response.')
  assert.equal('sources' in response, false)
})
