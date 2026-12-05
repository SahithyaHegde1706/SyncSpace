import { GoogleGenAI } from '@google/genai'
import { AIServiceError, mapGeminiError } from './aiErrors.js'
import { textGenerationRequestSchema } from './requestSchemas.js'
import type { AIProvider, TextGenerationInput, TextGenerationResult } from './aiTypes.js'
import { withAIUsage, type AIUsageContext } from '../services/aiUsage.js'

interface GeminiConfiguration {
  apiKey: string
  model: string
  timeoutMs: number
}

function getGeminiConfiguration(): GeminiConfiguration {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  const model = process.env.GEMINI_MODEL?.trim()
  const timeoutValue = process.env.GEMINI_REQUEST_TIMEOUT_MS?.trim()
  const timeoutMs = timeoutValue ? Number(timeoutValue) : 30_000

  if (!apiKey || !model || !/^[a-zA-Z0-9._/-]{1,120}$/.test(model) || model.includes('..')
    || !Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 120_000) {
    throw new AIServiceError('AI_NOT_CONFIGURED', 503, 'The AI service is not configured.')
  }

  return { apiKey, model, timeoutMs }
}

export function isGeminiConfigured(): boolean {
  try {
    getGeminiConfiguration()
    return true
  } catch {
    return false
  }
}

export class GeminiProvider implements AIProvider {
  async generateText(input: TextGenerationInput): Promise<TextGenerationResult> {
    const request = textGenerationRequestSchema.parse(input)
    const configuration = getGeminiConfiguration()
    const client = new GoogleGenAI({
      apiKey: configuration.apiKey,
      httpOptions: {
        timeout: configuration.timeoutMs,
        retryOptions: { attempts: 2, initialDelay: 0.5, maxDelay: 2 },
      },
    })

    try {
      const response = await client.models.generateContent({
        model: configuration.model,
        contents: request.history?.length
          ? [...request.history.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })), { role: 'user', parts: [{ text: request.prompt }] }]
          : request.prompt,
        config: {
          ...(request.systemInstruction ? { systemInstruction: request.systemInstruction } : {}),
          ...(request.generation ?? {}),
          ...(request.responseFormat === 'json' ? { responseMimeType: 'application/json' } : {}),
          ...(request.responseSchema !== undefined ? { responseSchema: request.responseSchema } : {}),
        },
      })
      const text = response.text
      if (typeof text !== 'string' || !text.trim()) {
        throw new AIServiceError('AI_PROVIDER_ERROR', 502, 'The AI provider returned no text response.')
      }
      const maxResponseCharacters = Number.isInteger(Number(process.env.AI_MAX_OUTPUT_CHARACTERS))
        && Number(process.env.AI_MAX_OUTPUT_CHARACTERS) >= 1_000 && Number(process.env.AI_MAX_OUTPUT_CHARACTERS) <= 200_000
        ? Number(process.env.AI_MAX_OUTPUT_CHARACTERS) : 32_000
      if (text.length > maxResponseCharacters) throw new AIServiceError('AI_RESPONSE_TOO_LARGE', 502, 'The AI provider response exceeded the configured size limit.')
      const finishReason = response.candidates?.[0]?.finishReason
      const usageMetadata = response.usageMetadata
      return {
        text,
        model: configuration.model,
        ...(finishReason ? { finishReason: String(finishReason) } : {}),
        ...(usageMetadata ? {
          usage: {
            ...(typeof usageMetadata.promptTokenCount === 'number' ? { promptTokens: usageMetadata.promptTokenCount } : {}),
            ...(typeof usageMetadata.candidatesTokenCount === 'number' ? { responseTokens: usageMetadata.candidatesTokenCount } : {}),
            ...(typeof usageMetadata.totalTokenCount === 'number' ? { totalTokens: usageMetadata.totalTokenCount } : {}),
          },
        } : {}),
      }
    } catch (error) {
      if (error instanceof AIServiceError) throw error
      throw mapGeminiError(error)
    }
  }
}

export const geminiProvider = new GeminiProvider()

export async function generateText(input: TextGenerationInput, usageContext: AIUsageContext): Promise<TextGenerationResult> {
  const request = textGenerationRequestSchema.parse(input)
  const inputCharacters = request.prompt.length + (request.systemInstruction?.length ?? 0) + (request.history?.reduce((total, turn) => total + turn.text.length, 0) ?? 0)
  return withAIUsage(usageContext, inputCharacters, () => geminiProvider.generateText(request), (result) => ({
    outputCharacters: result.text.length,
    ...(result.usage?.promptTokens !== undefined ? { inputTokens: result.usage.promptTokens } : {}),
    ...(result.usage?.responseTokens !== undefined ? { outputTokens: result.usage.responseTokens } : {}),
  }))
}
