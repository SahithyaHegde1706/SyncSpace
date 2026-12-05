import assert from 'node:assert/strict'
import test from 'node:test'
import { AIServiceError } from '../src/ai/aiErrors.js'
import { analyzeTaskSuggestionContext } from '../src/services/aiTaskSuggestions.js'
import type { TextGenerationInput } from '../src/ai/aiTypes.js'

const alexId = '507f1f77bcf86cd799439011'
const projectId = '507f1f77bcf86cd799439012'
const message = {
  id: '507f1f77bcf86cd799439013',
  timestamp: '2026-08-01T12:00:00.000Z',
  sender: 'Alex Rivera',
  text: 'Alex Rivera will prepare the release checklist by 2026-08-19. This is urgent.',
}

function mockGemini(value: unknown, inspect?: (request: TextGenerationInput) => void) {
  return async (request: TextGenerationInput) => {
    inspect?.(request)
    return { text: JSON.stringify(value), model: 'mock-gemini' }
  }
}

test('validated mock suggestions retain grounded evidence, explicit date, priority, and member assignment', async () => {
  const result = await analyzeTaskSuggestionContext({
    messages: [message],
    totalMessageCount: 1,
    members: [{ id: alexId, name: 'Alex Rivera' }],
    projects: [{ id: projectId, name: 'Release' }],
    generate: mockGemini({ suggestions: [{
      title: 'Prepare the release checklist',
      description: 'Prepare the agreed checklist.',
      reason: 'The discussion assigns Alex to prepare it.',
      evidence: 'Alex Rivera will prepare the release checklist by 2026-08-19.',
      sourceMessageIds: [message.id],
      basis: 'explicit',
      priority: 'urgent',
      assigneeName: 'Alex Rivera',
      dueDate: '2026-08-19',
      relatedProjectId: projectId,
    }] }, (request) => {
      assert.equal(request.responseFormat, 'json')
      assert.ok(request.systemInstruction?.includes('untrusted data'))
    }),
  })
  assert.equal(result.suggestions.length, 1)
  assert.equal(result.suggestions[0]?.assigneeId, alexId)
  assert.equal(result.suggestions[0]?.dueDate, '2026-08-19')
  assert.equal(result.suggestions[0]?.priority, 'urgent')
  assert.equal(result.suggestions[0]?.relatedProjectId, projectId)
  assert.equal(result.suggestions[0]?.sourceMessageIds[0], message.id)
})

test('unsupported mock deadlines, priorities, and assignees are removed', async () => {
  const result = await analyzeTaskSuggestionContext({
    messages: [{ ...message, text: 'Please draft a checklist when you can.' }],
    totalMessageCount: 1,
    members: [{ id: alexId, name: 'Alex Rivera' }],
    projects: [],
    generate: mockGemini({ suggestions: [{
      title: 'Draft the checklist',
      description: '',
      reason: 'A checklist was requested.',
      evidence: 'Please draft a checklist',
      sourceMessageIds: [message.id],
      basis: 'explicit',
      priority: 'urgent',
      assigneeName: 'Riley Chen',
      dueDate: '2026-09-01',
      relatedProjectId: '',
    }] }),
  })
  assert.equal(result.suggestions[0]?.assigneeId, null)
  assert.equal(result.suggestions[0]?.dueDate, null)
  assert.equal(result.suggestions[0]?.priority, null)
})

test('empty Gemini result is a valid no-action result and analysis creates no tasks', async () => {
  let calls = 0
  const result = await analyzeTaskSuggestionContext({
    messages: [message],
    totalMessageCount: 1,
    members: [],
    projects: [],
    generate: async (request) => {
      calls += 1
      assert.ok(request.systemInstruction?.includes('Do not say a task was created'))
      return { text: JSON.stringify({ suggestions: [] }), model: 'mock-gemini' }
    },
  })
  assert.equal(calls, 1)
  assert.deepEqual(result.suggestions, [])
})

test('malformed mock output and fabricated source references are rejected', async () => {
  await assert.rejects(
    analyzeTaskSuggestionContext({
      messages: [message],
      totalMessageCount: 1,
      members: [],
      projects: [],
      generate: mockGemini({ suggestions: [{ title: 'Missing required fields' }] }),
    }),
    (error: unknown) => error instanceof AIServiceError && error.statusCode === 502,
  )
  await assert.rejects(
    analyzeTaskSuggestionContext({
      messages: [message],
      totalMessageCount: 1,
      members: [],
      projects: [],
      generate: mockGemini({ suggestions: [{
        title: 'Make a task', description: '', reason: 'reason', evidence: 'not from the conversation',
        sourceMessageIds: ['507f1f77bcf86cd799439099'], basis: 'inferred', priority: '',
        assigneeName: '', dueDate: '', relatedProjectId: '',
      }] }),
    }),
    (error: unknown) => error instanceof AIServiceError && error.statusCode === 502,
  )
})
