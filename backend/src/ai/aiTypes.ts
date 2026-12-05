import type { SchemaUnion } from '@google/genai'

export type AIResponseFormat = 'text' | 'json'

export interface AIGenerationParameters {
  temperature?: number
  topP?: number
  maxOutputTokens?: number
}

export interface TextGenerationInput {
  prompt: string
  history?: Array<{ role: 'user' | 'model'; text: string }>
  systemInstruction?: string
  generation?: AIGenerationParameters
  responseFormat?: AIResponseFormat
  /** A trusted server-side JSON schema; only used with JSON response format. */
  responseSchema?: SchemaUnion
}

export interface TextGenerationResult {
  text: string
  model: string
  finishReason?: string
  usage?: {
    promptTokens?: number
    responseTokens?: number
    totalTokens?: number
  }
}

export interface AIProvider {
  generateText(input: TextGenerationInput): Promise<TextGenerationResult>
}

export interface TextGenerationRequestSchema {
  parse(value: unknown): TextGenerationInput
}
