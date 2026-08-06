import Groq from 'groq-sdk';
import { env } from '../../config/env';

const groq = new Groq({
  apiKey: env.GROQ_API_KEY,
  timeout: 30000,
});

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label}: ${ms / 1000}s timeout`)), ms)
    ),
  ]);
}

export async function chatCompletion(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options?: { temperature?: number; max_tokens?: number }
): Promise<string> {
  const response = await withTimeout(
    groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages,
      temperature: options?.temperature ?? 0.7,
      max_tokens: options?.max_tokens ?? 1024,
    }),
    30000,
    'Chat completion'
  );
  return response.choices[0]?.message?.content || '';
}

export async function chatCompletionStream(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options?: { temperature?: number; max_tokens?: number }
) {
  const stream = await withTimeout(
    groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages,
      temperature: options?.temperature ?? 0.7,
      max_tokens: options?.max_tokens ?? 1024,
      stream: true,
    }),
    30000,
    'Chat stream'
  );
  return stream;
}
