import Groq from 'groq-sdk';
import fs from 'fs';
import { GoogleGenerativeAI } from '@google/generative-ai';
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

export async function transcribeAudio(filePath: string): Promise<string> {
  const path = await import('path');
  const ext = path.default.extname(filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.mp4': 'audio/mp4',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.webm': 'audio/webm',
    '.flac': 'audio/flac',
    '.aac': 'audio/aac',
  };
  const contentType = mimeMap[ext] || 'audio/mpeg';
  const fileBuffer = fs.readFileSync(filePath);
  const file = new File([fileBuffer], `audio${ext || '.mp3'}`, { type: contentType });

  const transcription = await withTimeout(
    groq.audio.transcriptions.create({
      file,
      model: 'whisper-large-v3',
      language: 'uz',
      temperature: 0,
      prompt:
        "Ushbu audiodagi har bir so'z, harf va ibora AYNAN eshitilganicha (fonetik tarzda) yozilishi shart. O'zingizdan mantiqan to'g'rilamang, grammatik xatolarni tuzatmang, so'zlarni almashtirmang va harflarni tushirib qoldirmang. Dialekt va so'zlashuv iboralari qanday talaffuz qilingan bo'lsa, xuddi shunday harfma-harf yozilsin.",
      response_format: 'text',
    }),
    30000,
    'Audio transkripsiya'
  );
  return (transcription as any).text ?? String(transcription);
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

export async function analyzeImage(
  imageBase64: string,
  prompt: string
): Promise<string> {
  const genAI = new GoogleGenerativeAI(env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: 'gemini-3-flash-preview' });

  const result = await withTimeout(
    model.generateContent([
      prompt,
      { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } },
    ]),
    45000,
    'Gemini Vision'
  );

  return result.response.text();
}
