import { AIServiceError } from './aiErrors.js'
import type { AIGenerationParameters, AIResponseFormat, TextGenerationInput, TextGenerationRequestSchema } from './aiTypes.js'

const defaultMaxInputCharacters = 44_000
const maxSystemInstructionLength = 4_000
const maxSchemaLength = 16_000
const maxHistoryTurns = 42
const maxHistoryTurnLength = 16_000
const maxHistoryTextLength = 32_000

function invalidRequest(): never {
  throw new AIServiceError('AI_INVALID_REQUEST', 400, 'The AI request is invalid.')
}

function configuredLimit(key: string, fallback: number, minimum: number, maximum: number): number {
  const value = Number(process.env[key])
  return Number.isInteger(value) && value >= minimum && value <= maximum ? value : fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key))
}

function parseGeneration(value: unknown): AIGenerationParameters | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value) || !isOnlyKeys(value, ['temperature', 'topP', 'maxOutputTokens'])) invalidRequest()

  const generation: AIGenerationParameters = {}
  if (value.temperature !== undefined) {
    if (typeof value.temperature !== 'number' || !Number.isFinite(value.temperature) || value.temperature < 0 || value.temperature > 2) invalidRequest()
    generation.temperature = value.temperature
  }
  if (value.topP !== undefined) {
    if (typeof value.topP !== 'number' || !Number.isFinite(value.topP) || value.topP < 0 || value.topP > 1) invalidRequest()
    generation.topP = value.topP
  }
  if (value.maxOutputTokens !== undefined) {
    const maxOutputTokens = configuredLimit('AI_MAX_OUTPUT_TOKENS', 4_096, 1, 8_192)
    if (!Number.isInteger(value.maxOutputTokens) || (value.maxOutputTokens as number) < 1 || (value.maxOutputTokens as number) > maxOutputTokens) invalidRequest()
    generation.maxOutputTokens = value.maxOutputTokens as number
  }
  return generation
}

function parseResponseFormat(value: unknown): AIResponseFormat | undefined {
  if (value === undefined) return undefined
  if (value !== 'text' && value !== 'json') invalidRequest()
  return value
}

function validateResponseSchema(value: unknown): void {
  if (!isRecord(value)) invalidRequest()
  try {
    const serialized = JSON.stringify(value)
    if (!serialized || serialized.length > maxSchemaLength) invalidRequest()
  } catch {
    invalidRequest()
  }
}

export const textGenerationRequestSchema: TextGenerationRequestSchema = {
  parse(value: unknown): TextGenerationInput {
    if (!isRecord(value) || !isOnlyKeys(value, ['prompt', 'history', 'systemInstruction', 'generation', 'responseFormat', 'responseSchema'])) invalidRequest()
    if (typeof value.prompt !== 'string') invalidRequest()
    const prompt = value.prompt.trim()
    if (!prompt) invalidRequest()

    let history: TextGenerationInput['history']
    if (value.history !== undefined) {
      if (!Array.isArray(value.history) || value.history.length > maxHistoryTurns) invalidRequest()
      history = []
      let totalLength = 0
      for (const turn of value.history) {
        if (!isRecord(turn) || !isOnlyKeys(turn, ['role', 'text'])
          || (turn.role !== 'user' && turn.role !== 'model')
          || typeof turn.text !== 'string' || !turn.text.trim() || turn.text.length > maxHistoryTurnLength) invalidRequest()
        totalLength += turn.text.length
        if (totalLength > maxHistoryTextLength) invalidRequest()
        history.push({ role: turn.role, text: turn.text.trim() })
      }
    }

    let systemInstruction: string | undefined
    if (value.systemInstruction !== undefined) {
      if (typeof value.systemInstruction !== 'string') invalidRequest()
      systemInstruction = value.systemInstruction.trim()
      if (!systemInstruction || systemInstruction.length > maxSystemInstructionLength) invalidRequest()
    }

    const generation = parseGeneration(value.generation)
    const responseFormat = parseResponseFormat(value.responseFormat)
    if (value.responseSchema !== undefined) {
      if (responseFormat !== 'json') invalidRequest()
      validateResponseSchema(value.responseSchema)
    }

    const totalCharacters = prompt.length + (systemInstruction?.length ?? 0) + (history?.reduce((total, turn) => total + turn.text.length, 0) ?? 0)
    const maxInputCharacters = configuredLimit('AI_MAX_INPUT_CHARACTERS', defaultMaxInputCharacters, 1_000, 100_000)
    if (totalCharacters > maxInputCharacters) invalidRequest()

    return {
      prompt,
      ...(history ? { history } : {}),
      ...(systemInstruction ? { systemInstruction } : {}),
      ...(generation ? { generation } : {}),
      ...(responseFormat ? { responseFormat } : {}),
      ...(value.responseSchema !== undefined ? { responseSchema: value.responseSchema } : {}),
    }
  },
}
