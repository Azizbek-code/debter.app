import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'child_process';
import { logger } from '../../utils/logger';
import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env';

const MODEL = 'gemini-3.8-flash';


const genAI = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

const ULTRA_FAST_DEBT_PROMPT = `You are a deterministic debt ledger parser.
Return ONLY valid JSON.
No markdown, no comments, no explanation, no extra text.

Output schema:
{
  "debtor": "string | null",
  "amount": number | null,
  "currency": "UZS",
  "description": "string | null"
}

Rules:
1) debtor = name of the debtor/person mentioned in the text. If no clear name, set null.
2) amount = numeric value only. Remove commas, spaces, currency symbols, words like "ming", "so'm", "som", "sum", "uzs", "rubl", "usd", etc.
3) currency = "UZS" unless another explicit currency is clearly stated.
4) description = the product/item/note text after removing debtor name and amount.
5) Keep it short and factual.
6) Handle Central Asian names and phonetic debt logs.
7) If uncertain, prefer null over guessing.
8) Output MUST be valid JSON only.`;

const ULTRA_FAST_DEBT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    debtor: { type: 'STRING', nullable: true },
    amount: { type: 'INTEGER', nullable: true },
    currency: { type: 'STRING', enum: ['UZS'] },
    description: { type: 'STRING', nullable: true },
  },
  required: ['debtor', 'amount', 'currency', 'description'],
};

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label}: ${ms / 1000}s timeout`)), ms)
    ),
  ]);
}

// Rate-limit / transient-failure retry policy (exponential backoff + jitter).
// The GenAI SDK applies this per HTTP request: retries 408/429/5xx up to 4
// attempts with 1s → 2s → 4s backoff, ±50% jitter to avoid thundering herd.
const RETRY_OPTIONS = {
  attempts: 4,
  initialDelay: 1,
  maxDelay: 20,
  expBase: 2,
  jitter: 0.5,
  httpStatusCodes: [408, 429, 500, 502, 503, 504],
};

const HTTP_OPTIONS = {
  timeout: 45000,
  retryOptions: RETRY_OPTIONS,
};

const MIME_MAP: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.webm': 'audio/webm',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

function mimeFor(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

function extractJson(text: string): any {
  const cleaned = text.replace(/```(?:json)?\s*/g, '').replace(/```\s*$/g, '').trim();
  if (!cleaned) throw new Error('Bo\'sh javob');

  try {
    return JSON.parse(cleaned);
  } catch {
    // Tolerant fallback: grab the outermost {...} (or [...]) block and retry.
    const startIdx = cleaned.search(/[[{]/);
    if (startIdx === -1) throw new Error('JSON topilmadi');
    const closeChar = cleaned[startIdx] === '{' ? '}' : ']';
    const endIdx = cleaned.lastIndexOf(closeChar);
    if (endIdx <= startIdx) throw new Error('JSON yopilmagan');
    const block = cleaned.slice(startIdx, endIdx + 1);

    try {
      return JSON.parse(block);
    } catch {
      // Repair common model mistakes: trailing commas, smart quotes.
      const repaired = block
        .replace(/[“”]/g, '"')
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/,\s*$/g, '');
      return JSON.parse(repaired);
    }
  }
}

export interface UltraFastDebtRecord {
  debtor: string | null;
  amount: number | null;
  currency: 'UZS';
  description: string | null;
}

export async function parseDebtFromTranscript(rawTranscribedText: string): Promise<UltraFastDebtRecord> {
  const text = (rawTranscribedText || '').trim();
  if (!text) {
    return { debtor: null, amount: null, currency: 'UZS', description: null };
  }

  const response = await withTimeout(
    genAI.models.generateContent({
      model: MODEL,
      contents: text,
      config: {
        systemInstruction: ULTRA_FAST_DEBT_PROMPT,
        temperature: 0,
        topP: 0.1,
        candidateCount: 1,
        maxOutputTokens: 64,
        responseMimeType: 'application/json',
        responseSchema: ULTRA_FAST_DEBT_SCHEMA,
        httpOptions: HTTP_OPTIONS,
      },
    }),
    1500,
    'Fast debt parse'
  );

  try {
    const parsed = extractJson(response.text || '{}');
    return {
      debtor: typeof parsed?.debtor === 'string' && parsed.debtor.trim() ? parsed.debtor.trim() : null,
      amount: typeof parsed?.amount === 'number' ? parsed.amount : null,
      currency: parsed?.currency === 'UZS' ? 'UZS' : 'UZS',
      description: typeof parsed?.description === 'string' && parsed.description.trim() ? parsed.description.trim() : null,
    };
  } catch {
    return { debtor: null, amount: null, currency: 'UZS', description: null };
  }
}

export interface VoiceTransactionEntry {
  mijoz: string | null;
  summa: number | null;
  turi: 'qarz' | "to'lov" | null;
  matn: string | null;
}

export interface VoiceTransaction {
  entries: VoiceTransactionEntry[];
}

function currencyLabel(currency: string): string {
  if (currency === 'KGS') return "Qirg'iz somi (KGS)";
  if (currency === 'USD') return 'dollar (USD)';
  return "O'zbek so'mi (UZS)";
}

const VOICE_SYSTEM_PROMPT = (currency: string = 'UZS') =>
  `Siz Debter AI yordamchisiz. Audiodan yoki rasm (OCR)dan mijoz ismi, qarz/to'lov summasi va turini aniqlaysiz. Lahjalarni (masalan: 'illi min' = 50000, 'kar ziyos' = qarz) to'g'ri o'zbekchaga ta'vil qiling va quyidagi JSON formatda qaytaring:
{
  "entries": [
    {
      "mijoz": string | null,
      "summa": number | null,
      "turi": "qarz" | "to'lov",
      "matn": string | null
    }
  ]
}

Foydalanuvchi valyutasi: ${currencyLabel(currency)}.

MUHIM — "summa" maydoni:
- Summani AYNAN aytilganidek raqam sifatida yozing. Hech qachon o'zingiz ko'paytirmang, konvertatsiya qilmang va "ming" yoki nol qo'shmang.
- Misollar: "50 som" → 50, "50 ming" → 50000, "3 ming so'm" → 3000, "bir yuz" → 100, "yuz ming" → 100000, "250000" → 250000.
- "som" yoki "so'm" birlik sifatida 1 ga teng. Faqat "ming" aytilgan bo'lsa 1000 ga ko'paytiriladi.

MUHIM — "entries" maydoni:
- Agar buyruqda BIR NECHTA mijoz qayd etilgan bo'lsa (masalan "Azbekka 50 ming, Botirga 30 ming qarz yoz"), har bir mijozni ALOHIDA entry sifatida yozing.
- Har bir entryda o'sha mijozga tegishli summa va turi bo'lsin.
- Agar bitta mijoz bo'lsa, entries da bitta element bo'lsin.

Qo'shimcha talab: audioni "matn" maydonida AYNAN eshitilganicha, harfma-harf (fonetik tarzda) transkripsiya qiling. O'zingizdan mantiqan to'g'rilamang, grammatik xatolarni tuzatmang, so'zlarni almashtirmang va harflarni tushirib qoldirmang. Dialekt va so'zlashuv iboralari qanday talaffuz qilingan bo'lsa, xuddi shunday harfma-harf yozilsin.`;

const VOICE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    entries: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          mijoz: { type: 'STRING' },
          summa: { type: 'INTEGER' },
          turi: { type: 'STRING', enum: ['qarz', "to'lov"] },
          matn: { type: 'STRING' },
        },
        required: ['mijoz', 'summa', 'turi', 'matn'],
      },
    },
  },
  required: ['entries'],
};

/**
 * Send an audio file directly to the Gemini model and parse the transaction
 * JSON ({mijoz, summa, turi, matn}) in a single round-trip.
 *
 * The output shape is enforced via `responseSchema`, so the model returns a
 * structurally valid JSON object every time.
 */
export async function extractVoiceTransaction(filePath: string, currency: string = 'UZS'): Promise<VoiceTransaction> {
  // Preprocess audio to reduce size and normalize sample rate/channel.
  // This speeds up upload and model processing (mono, 16k WAV).
  let processedPath: string | null = null;
  try {
    processedPath = await preprocessAudio(filePath);
  } catch (err) {
    logger.warn('Audio preprocessing failed, falling back to original file', err);
    processedPath = null;
  }

  const targetPath = processedPath || filePath;
  const data = fs.readFileSync(targetPath).toString('base64');

  const response = await withTimeout(
    genAI.models.generateContent({
      model: MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'Berilgan audio buyruqni tahlil qiling va JSON qaytaring.' },
            { inlineData: { mimeType: processedPath ? 'audio/flac' : mimeFor(filePath), data } },
          ],
        },
      ],
      config: {
        systemInstruction: VOICE_SYSTEM_PROMPT(currency),
        responseMimeType: 'application/json',
        responseSchema: VOICE_SCHEMA,
        temperature: 0,
        httpOptions: HTTP_OPTIONS,
      },
    }),
    30000,
    'Audio tahlili'
  );

  const text = response.text || '';

  let parsed: any;
  try {
    parsed = extractJson(text);
  } catch {
    return { entries: [] };
  }

  const rawEntries = Array.isArray(parsed.entries) && parsed.entries.length > 0 ? parsed.entries : [parsed];

  const entries: VoiceTransactionEntry[] = rawEntries
    .map((raw: any) => ({
      mijoz: typeof raw?.mijoz === 'string' && raw.mijoz.trim() ? raw.mijoz : null,
      summa: typeof raw?.summa === 'number' && raw.summa > 0 ? raw.summa : null,
      turi:
        raw?.turi === "to'lov" || raw?.turi === 'tolov'
          ? "to'lov"
          : raw?.turi === 'qarz'
            ? 'qarz'
            : null,
      matn: typeof raw?.matn === 'string' ? raw.matn : null,
    }))
    .filter((e: VoiceTransactionEntry) => e.mijoz || e.summa);

  // Clean up temporary preprocessed file if we created one.
  try {
    return { entries };
  } finally {
    if (processedPath) {
      try {
        fs.unlinkSync(processedPath);
      } catch (err) {
        // best-effort cleanup
      }
    }
  }
}

async function preprocessAudio(filePath: string): Promise<string> {
  const tmpDir = os.tmpdir();
  const outPath = path.join(tmpDir, `debter_preprocessed_${Date.now()}.flac`);

  // Use ffmpeg to remove leading/trailing silence, downmix to mono and
  // resample to 16kHz, and encode as FLAC to reduce upload size.
  // Example filter: silenceremove=start_periods=1:start_silence=0.4:start_threshold=-50dB:stop_periods=1:stop_silence=0.4:stop_threshold=-50dB
  try {
    const af = 'silenceremove=start_periods=1:start_silence=0.4:start_threshold=-50dB:stop_periods=1:stop_silence=0.4:stop_threshold=-50dB';
    const args = ['-y', '-i', filePath, '-af', af, '-ac', '1', '-ar', '16000', '-compression_level', '5', outPath];
    const res = spawnSync('ffmpeg', args, { timeout: 20000 });
    if (res.status !== 0) {
      const stderr = (res.stderr || '').toString();
      const detail = res.error?.message || stderr || `exit code ${res.status}`;
      throw new Error(`ffmpeg failed: ${detail}`);
    }

    try {
      const origStat = fs.statSync(filePath);
      const newStat = fs.statSync(outPath);
      logger.info(`Audio preprocessed: ${filePath} (${origStat.size} bytes) -> ${outPath} (${newStat.size} bytes)`);
    } catch {}

    return outPath;
  } catch (err) {
    // Ensure no stale temp file
    try {
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    } catch {}
    throw err;
  }
}

/**
 * Send an image to the Gemini model for OCR and return the JSON text.
 * The caller provides a prompt describing the expected JSON shape.
 */
export async function analyzeImage(imageBase64: string, prompt: string): Promise<string> {
  const response = await withTimeout(
    genAI.models.generateContent({
      model: MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        temperature: 0,
        httpOptions: HTTP_OPTIONS,
      },
    }),
    45000,
    'Rasm tahlili'
  );

  return response.text || '';
}
