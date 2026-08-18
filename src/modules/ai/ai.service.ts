import fs from 'fs';
import { query } from '../../config/database';
import { chatCompletion, chatCompletionStream } from './groq.client';
import { extractVoiceTransaction, analyzeImage } from './gemini.client';
import { fuzzySearchCustomers, findBestMatch } from '../../utils/fuzzyMatch';
import { logger } from '../../utils/logger';
import { getOutstandingBalance, assertPaymentWithinBalance } from '../../utils/debtBalance';
import { DashboardService } from '../dashboard/dashboard.service';

function extractJson(text: string): any {
  const cleaned = text.replace(/```(?:json)?\s*/g, '').replace(/```\s*$/g, '').trim();
  return JSON.parse(cleaned);
}

// Two-step confirmation protocol for destructive debt operations.
// A clear/delete request is never executed directly — the assistant asks for
// confirmation, persists the request as a pending action, and executes it only
// when the next user message is a confirmation.

export function stripPendingActionTags(text: string): string {
  return text.replace(/\s*<pending_action[^>]*\/>\s*/g, '').trim();
}

const DELETE_VERB_RE = /\b(o'chir|ochir|oʻchir|delete|tozalash|tozala)\b/i;
const CLOSE_VERB_RE = /\b(yopish|yopib|yopmoq|yopgan|yop|close|clear)\b/i;

export function detectClearIntent(message: string): 'close_debt' | 'delete_debt' | null {
  const text = message.toLowerCase();
  const isDelete = DELETE_VERB_RE.test(text);
  const isClose = CLOSE_VERB_RE.test(text);
  if (isDelete && !isClose) return 'delete_debt';
  if (isClose) return 'close_debt';
  return isDelete ? 'delete_debt' : null;
}

// Report/stats requests (how much debt, what's left, totals...) are answered
// deterministically from the database. LLMs must never do financial arithmetic —
// they hallucinate sums and always report "everything paid" (see the bug where
// the bot said total debt = 0 while the dashboard showed 28M+).
const REPORT_INTENT_RE =
  /\b(holat(?:i|im|ing|lar)?|hisobot(?:im|ing|ni|imni)?|statistik(?:a|asi)?|jami|qancha(?:ga|si)?|hisobim|hisobing|ko'rsat(?:ing|ay)?|kursat(?:ing|ay)?|umumiy|necha(?:y|ta)?)\b/i;

export function detectReportIntent(message: string): boolean {
  return REPORT_INTENT_RE.test(message);
}

export function formatFinancialSummary(summary: {
  total_debt: number;
  total_paid: number;
  outstanding: number;
  customer_count: number;
}): string {
  const money = (v: number) => `${v.toLocaleString('uz-UZ')} UZS`;
  return [
    '📊 Qarz holati',
    `💰 Jami qarz: ${money(summary.total_debt)}`,
    `✅ To'langan: ${money(summary.total_paid)}`,
    `📍 Qoldiq: ${money(summary.outstanding)}`,
    `👥 Mijozlar: ${summary.customer_count}`,
  ].join('\n');
}

const CONFIRM_WORDS = new Set([
  'ha', 'xa', 'xu', 'mayli', 'maya', 'ok', 'oke', 'okey', 'okay', 'yes',
  'yop', 'yopish', 'ochir', "o'chir", 'delete', 'clear',
  'tasdiq', 'tasdiqlash', 'tasdiqlayman', 'albatta', 'rozi', 'yaxshi', "bo'ldi", 'hazir',
]);
const CONFIRM_EMOJI_RE = /👍|✅|👌|🙌|✔/;

export function isConfirmation(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return false;
  if (CONFIRM_EMOJI_RE.test(trimmed)) return true;

  const normalized = trimmed
    .toLowerCase()
    .replace(/[.,!?;:'"`()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = normalized.split(' ').filter(Boolean);
  if (words.length === 0 || words.length > 3) return false;
  return words.every((word) => CONFIRM_WORDS.has(word));
}

let pendingTableEnsured = false;

async function ensurePendingActionsTable() {
  if (pendingTableEnsured) return;
  await query(
    `CREATE TABLE IF NOT EXISTS pending_ai_actions (
       owner_id TEXT PRIMARY KEY,
       action_type TEXT NOT NULL,
       customer_id TEXT NOT NULL,
       debtor_name TEXT NOT NULL,
       amount BIGINT NOT NULL,
       debt_id TEXT,
       created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );
  pendingTableEnsured = true;
}

const dashboardService = new DashboardService();

let aiActionLogsEnsured = false;

// Every AI-driven write is recorded in ai_action_logs so we can audit "who did
// what, when, with which command" whenever numbers look wrong. A failed audit
// write must never break the main operation, hence best-effort try/catch.
async function ensureAiActionLogsTable() {
  if (aiActionLogsEnsured) return;
  await query(
    `CREATE TABLE IF NOT EXISTS ai_action_logs (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       owner_id TEXT NOT NULL,
       action_type TEXT NOT NULL,
       source TEXT NOT NULL,
       request_text TEXT,
       payload JSONB NOT NULL,
       success BOOLEAN NOT NULL DEFAULT TRUE,
       created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );
  aiActionLogsEnsured = true;
}

async function logAiAction(
  ownerId: string,
  actionType: string,
  source: 'voice' | 'chat' | 'scan',
  requestText: string,
  payload: Record<string, unknown>,
  success = true
) {
  try {
    await ensureAiActionLogsTable();
    await query(
      `INSERT INTO ai_action_logs (owner_id, action_type, source, request_text, payload, success)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [ownerId, actionType, source, requestText, JSON.stringify(payload), success]
    );
  } catch (err) {
    logger.warn('logAiAction failed', err);
  }
}

export class AIService {
  async processVoiceCommand(ownerId: string, audioFilePath: string) {
    try {
      // Send the audio directly to the Gemini model — transcription and
      // transaction extraction happen in a single JSON round-trip. The user's
      // currency is passed along so "50 som" is read as 50 KGS, not 50,000 UZS.
      const currency = await this.getUserCurrency(ownerId);
      const parsed = await extractVoiceTransaction(audioFilePath, currency);

      await this.logUsage(ownerId, 'voice_command');

      const entries = [];
      for (const entry of parsed.entries) {
        const resolved = await this.resolveFromParsed(ownerId, {
          customer_name: entry.mijoz,
          amount: entry.summa,
          type: entry.turi === "to'lov" ? 'payment' : entry.turi === 'qarz' ? 'debt' : null,
        });
        entries.push({ ...resolved, matn: entry.matn });
      }

      const transcription = entries
        .map((e) => e.matn)
        .filter((t) => t)
        .join(' ')
        .trim();

      // Keep bot compatibility: promote first entry's fields to the top level
      // (the bot only ever handles a single transaction card), while the TMA
      // frontend consumes the full `entries` array for multi-customer flows.
      const first = entries[0] || {};
      const extracted = {
        entries,
        customer_name: first.customer_name ?? null,
        amount: first.amount ?? null,
        type: first.type ?? null,
        resolution: first.resolution ?? 'not_found',
        matched_customer: first.matched_customer ?? null,
        candidates: first.candidates ?? [],
        match_confidence: first.match_confidence ?? 0,
      };

      return { transcription, extracted };
    } finally {
      fs.unlink(audioFilePath, () => {});
    }
  }

  private async getUserCurrency(ownerId: string): Promise<string> {
    const res = await query('SELECT currency FROM profiles WHERE id = $1', [ownerId]);
    return res.rows[0]?.currency || 'UZS';
  }

  /**
   * Extract transaction data from an already-transcribed voice text (bot path,
   * where the audio was transcribed separately). No re-transcription.
   */
  async extractVoiceText(ownerId: string, transcription: string) {
    const extracted = await this.extractFromTranscription(ownerId, transcription);
    return { transcription, extracted };
  }

  private async extractFromTranscription(ownerId: string, transcription: string) {
    const extractionPrompt = `Sen qarz-daftar ilovasi uchun yordamchi AI'san. Foydalanuvchi ovozli buyruq berdi. Matni:
"${transcription}"

Quyidagi ma'lumotlarni JSON formatida ajratib ber:
- customer_name: mijoz ismi (agar aytilgan bo'lsa)
- amount: summa (son, agar aytilgan bo'lsa)
- type: "debt" (qarz yozish), "payment" (to'lov/qaytarish/berdi)
- confidence: ishonch darajasi (0-1)

MUHIM: Agar "berdi", "qaytardi", "to'ladi", "uzdi" kabi so'zlar ishlatilsa, type = "payment" bo'lsin.
Agar "qarz", "oldi", "yozib qo'y" kabi so'zlar ishlatilsa, type = "debt" bo'lsin.

Faqat JSON qaytar, boshqa hech narsa yozma. Agar biror ma'lumot topilmasa, null qo'y.`;

    const extraction = await chatCompletion([{ role: 'user', content: extractionPrompt }], { temperature: 0.1 });

    let parsed;
    try {
      parsed = extractJson(extraction);
    } catch {
      parsed = { customer_name: null, amount: null, type: null, confidence: 0 };
    }

    return this.resolveFromParsed(ownerId, {
      customer_name: parsed.customer_name,
      amount: parsed.amount,
      type: parsed.type,
    });
  }

  /** Resolve a parsed transaction against the user's existing customers. */
  private async resolveFromParsed(ownerId: string, parsed: {
    customer_name: string | null;
    amount: number | null;
    type: 'debt' | 'payment' | null;
  }): Promise<any> {
    const resolution = parsed.customer_name
      ? await this.resolveCustomerFromName(ownerId, parsed.customer_name)
      : {};

    return { ...parsed, ...resolution };
  }

  private async resolveCustomerFromName(ownerId: string, customerName: string) {
    const customers = await query(
      'SELECT id, name, phone FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
      [ownerId]
    );

    const allMatches = fuzzySearchCustomers(customers.rows, customerName);

    if (allMatches.length === 1) {
      return {
        matched_customer: allMatches[0],
        match_confidence: 1,
        resolution: 'exact',
        candidates: [],
      };
    } else if (allMatches.length > 1) {
      return {
        matched_customer: allMatches[0],
        match_confidence: 0.7,
        candidates: allMatches.slice(0, 5),
        resolution: 'multiple',
      };
    } else {
      const bestMatch = findBestMatch(customers.rows, customerName);
      if (bestMatch.match && bestMatch.confidence > 0.5) {
        return {
          matched_customer: bestMatch.match,
          match_confidence: bestMatch.confidence,
          candidates: [],
          resolution: 'fuzzy',
        };
      }
      // Nothing matched confidently — still surface the closest fuzzy matches
      // so the UI can offer "o'xshash: Azizbek, Azimbek" suggestions.
      const fuzzyCandidates = fuzzySearchCustomers(customers.rows, customerName, 0.4).slice(0, 5);
      return {
        matched_customer: null,
        match_confidence: 0,
        candidates: fuzzyCandidates,
        resolution: 'not_found',
      };
    }
  }

  async identifyCustomer(ownerId: string, name: string) {
    const customers = await query(
      'SELECT id, name, phone FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
      [ownerId]
    );

    const results = fuzzySearchCustomers(customers.rows, name);
    return results.slice(0, 5);
  }

  async scanReceipt(ownerId: string, imageFilePath: string) {
    const imageBuffer = fs.readFileSync(imageFilePath);
    const imageBase64 = imageBuffer.toString('base64');

    const prompt = `Bu chek yoki hisob-faktura rasmi. Quyidagi ma'lumotlarni JSON formatida ajratib ber:
- shop_name: do'kon nomi
- total_amount: umumiy summa (faqat son)
- items: mahsulotlar ro'yxati (har birida name va price)
- date: sana (agar ko'rinsa)

Faqat JSON qaytar. Agar biror narsa aniq ko'rinmasa, null qo'y.`;

    const result = await analyzeImage(imageBase64, prompt);
    await this.logUsage(ownerId, 'receipt_scan');
    await this.logScan(ownerId, 'receipt_scan', { file: imageFilePath });

    try {
      return extractJson(result);
    } catch {
      return { raw_text: result };
    } finally {
      fs.unlink(imageFilePath, () => {});
    }
  }

  async scanLedger(ownerId: string, imageFilePath: string) {
    // Check monthly limit (5 free scans)
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const usageCount = await query(
      `SELECT COUNT(*) FROM ai_scan_logs
       WHERE user_id = $1 AND service = 'ledger_migration' AND scanned_at >= $2`,
      [ownerId, monthStart]
    );

    if (parseInt(usageCount.rows[0].count) >= 5) {
      throw Object.assign(new Error('Oylik bepul skanerlash limiti tugadi (5/5)'), { statusCode: 429 });
    }

    const imageBuffer = fs.readFileSync(imageFilePath);
    const imageBase64 = imageBuffer.toString('base64');

    const prompt = `Bu qo'lda yozilgan qarz daftari sahifasi. Har bir qatorni o'qib, quyidagi formatda JSON array qaytar:
[
  {"customer_name": "...", "amount": number, "type": "debt" yoki "payment", "description": "..."}
]

Har bir qatorni alohida entry sifatida yoz. Agar yozuv noaniq bo'lsa, eng yaqin taxminni ber.
Faqat JSON array qaytar, boshqa narsa yozma.`;

    const result = await analyzeImage(imageBase64, prompt);
    await this.logUsage(ownerId, 'ledger_migration');
    await this.logScan(ownerId, 'ledger_migration', { file: imageFilePath });

    try {
      const entries = extractJson(result);

      // Try to match each customer
      const customers = await query(
        'SELECT id, name FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
        [ownerId]
      );

      const enriched = entries.map((entry: any) => {
        const match = findBestMatch(customers.rows, entry.customer_name);
        return {
          ...entry,
          matched_customer: match.match,
          match_confidence: match.confidence,
        };
      });

      return { entries: enriched, remaining_scans: 5 - parseInt(usageCount.rows[0].count) - 1 };
    } catch {
      return { raw_text: result, remaining_scans: 5 - parseInt(usageCount.rows[0].count) - 1 };
    } finally {
      fs.unlink(imageFilePath, () => {});
    }
  }

  async confirmBatchEntries(ownerId: string, entries: Array<{
    customer_id?: string;
    customer_name: string;
    amount: number;
    type: 'debt' | 'payment';
    description?: string;
  }>) {
    const results = [];
    // Running outstanding per customer so a payment never exceeds the debt,
    // counting debts added earlier in this same batch.
    const balances = new Map<string, number>();

    for (const entry of entries) {
      let customerId = entry.customer_id || '';

      if (!customerId) {
        // Create customer if not matched
        const newCustomer = await query(
          'INSERT INTO customers (owner_id, name) VALUES ($1, $2) RETURNING id',
          [ownerId, entry.customer_name]
        );
        customerId = newCustomer.rows[0].id;
      }

      if (!balances.has(customerId)) {
        balances.set(customerId, await getOutstandingBalance(ownerId, customerId));
      }
      const currentBalance = balances.get(customerId)!;

      if (entry.type === 'payment') {
        assertPaymentWithinBalance(entry.amount, currentBalance);
        balances.set(customerId, currentBalance - entry.amount);
      } else {
        balances.set(customerId, currentBalance + entry.amount);
      }

      const tx = await query(
        `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
         VALUES ($1, $2, $3, $4, $5, 'scan')
         RETURNING *`,
        [ownerId, customerId, entry.amount, entry.type, entry.description || null]
      );

      results.push(tx.rows[0]);
    }

    await logAiAction(
      ownerId,
      'batch_insert',
      'scan',
      `${entries.length} ta yozuv tasdiqlandi`,
      { count: entries.length, entries: entries.map((e) => ({ customer: e.customer_name, amount: e.amount, type: e.type })) }
    );

    return results;
  }

  async chat(ownerId: string, message: string) {
    await this.logUsage(ownerId, 'chat');

    // STEP 2 — check for a pending confirmation
    const pending = await this.getPendingAction(ownerId);

    if (pending) {
      if (isConfirmation(message)) {
        await this.deletePendingAction(ownerId);
        const reply = await this.executePendingAction(ownerId, pending);
        return this.singleChunkStream(reply);
      }
      // User switched topic instead of confirming — cancel the pending action
      // and treat the message as a new request.
      await this.deletePendingAction(ownerId);
    }

    // STEP 1 — detect a clear/delete debt request and ask for confirmation
    const intent = detectClearIntent(message);
    if (intent) {
      const resolution = await this.resolveDebtor(ownerId, message);
      if (resolution) {
        const summary = await this.getDebtSummary(ownerId, resolution.customer.id);
        if (summary.balance > 0) {
          await this.storePendingAction(ownerId, {
            action_type: intent,
            customer_id: resolution.customer.id,
            debtor_name: resolution.customer.name,
            amount: summary.balance,
            debt_id: summary.debtId,
          });

          const amountText = summary.balance.toLocaleString('uz-UZ');
          const verb = intent === 'delete_debt' ? 'o\'chirmoqchimisiz' : 'yopmoqchimisiz';
          const confirmText =
            `${resolution.customer.name}ning ${amountText} so'mlik qarzini butunlay ${verb}? ` +
            `Tasdiqlash uchun "ha" deb yozing.`;
          const tag =
            `<pending_action type="${intent}" debtor="${resolution.customer.name}" ` +
            `amount="${summary.balance}" debt_id="${summary.debtId || ''}"/>`;

          return this.singleChunkStream(`${confirmText}\n${tag}`, {
            type: intent,
            customer_name: resolution.customer.name,
            amount: summary.balance,
          });
        }
      }
    }

    // Report/stats requests are answered deterministically from the database.
    // Letting the LLM compute totals produces hallucinated numbers (e.g. the
    // bot once reported "total debt = 0, everyone paid").
    if (detectReportIntent(message)) {
      const summary = await dashboardService.getFinancialSummary(ownerId);
      return this.singleChunkStream(formatFinancialSummary(summary));
    }

    // Get user's transaction context
    const recentTx = await query(
      `SELECT t.amount, t.type, t.description, t.created_at, COALESCE(c.name, 'Noma''lum') as customer_name
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.owner_id = $1
       ORDER BY t.created_at DESC LIMIT 20`,
      [ownerId]
    );

    const stats = await dashboardService.getFinancialSummary(ownerId);

    const context = `Foydalanuvchi statistikasi:
- Jami qarz: ${stats.total_debt} UZS
- Jami to'langan: ${stats.total_paid} UZS
- Qoldiq qarz: ${stats.outstanding} UZS
- Mijozlar soni: ${stats.customer_count}

So'nggi tranzaksiyalar:
${recentTx.rows.map((t: any) => `- ${t.customer_name}: ${t.type === 'debt' ? 'qarz' : 'to\'lov'} ${t.amount} UZS (${t.created_at})`).join('\n')}`;

    const systemPrompt = `Sen "Debter AI" — kichik do'kon va bozor sotuvchilari uchun moliyaviy yordamchi AI'san.
Foydalanuvchiga o'zbek tilida javob ber. Qisqa va foydali javob ber.
Foydalanuvchining tranzaksiya ma'lumotlari:

${context}

MUHIM: Qarz yopish yoki o'chirish so'rovlarini O'ZING bajarma. Bunday amallar tizim tomonidan maxsus tasdiqlash jarayoni orqali bajariladi. Hech qachon tranzaksiya yozma, o'chirma yoki o'zgartirma. Agar foydalanuvchi qarzni yopish/o'chirishni so'rasa, tizim buni hal qiladi — sen faqat umumiy savollarga javob ber.

MUHIM: Hech qachon arifmetika hisoblama. Jami summalarni qo'shma, ayirma, o'zgartirma va "hammasi to'landi" kabi xulosalar chiqarma. Statistikadagi raqamlar aniq va to'g'ri — ularni aynan ko'chirib ishlat. Agar foydalanuvchi qarz holati yoki umumiy summa so'rasa, statistikadagi qiymatlarni keltir.`;

    return chatCompletionStream(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: message },
      ],
      { temperature: 0.7 }
    );
  }

  private async *singleChunkStream(
    text: string,
    action?: { type: 'close_debt' | 'delete_debt'; customer_name: string; amount: number }
  ) {
    yield { choices: [{ delta: { content: text } }], action } as any;
  }

  private async resolveDebtor(ownerId: string, message: string) {
    const customers = await query(
      'SELECT id, name, phone FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
      [ownerId]
    );

    if (customers.rows.length === 0) return null;

    // Resolve the debtor without an LLM round-trip:
    // 1) Token overlap — customer name tokens present verbatim in the message.
    const words = new Set(
      message.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2)
    );

    let best: any = null;
    let bestScore = 0;
    let bestHitTokens = 0;

    for (const c of customers.rows) {
      const tokens = String(c.name).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      if (tokens.length === 0) continue;
      const hitTokens = tokens.filter((t: string) => words.has(t)).length;
      const score = hitTokens / tokens.length;
      if (
        score > bestScore ||
        (score === bestScore && score > 0 && hitTokens > bestHitTokens)
      ) {
        best = c;
        bestScore = score;
        bestHitTokens = hitTokens;
      }
    }

    if (best && bestScore >= 0.5) {
      return { customer: best, confidence: 0.5 + bestScore / 2 };
    }

    // 2) Per-word fuzzy fallback — catches partial or typo'd names
    //    (e.g. "Qodir" -> "Qodirov").
    let fuzzyBest: { match: any; confidence: number } | null = null;
    for (const word of words) {
      if (word.length < 3) continue;
      const res = findBestMatch(customers.rows, word);
      if (res.match && res.confidence > (fuzzyBest?.confidence ?? 0)) {
        fuzzyBest = { match: res.match, confidence: res.confidence };
      }
    }

    if (fuzzyBest && fuzzyBest.confidence > 0.6) {
      return { customer: fuzzyBest.match, confidence: fuzzyBest.confidence };
    }

    return null;
  }

  private async getDebtSummary(ownerId: string, customerId: string) {
    const balanceRes = await query(
      `SELECT COALESCE(
         SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END) -
         SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as balance
       FROM transactions WHERE owner_id = $1 AND customer_id = $2`,
      [ownerId, customerId]
    );

    const balance = parseInt(balanceRes.rows[0]?.balance || 0, 10);
    if (balance <= 0) return { balance: 0, debtId: null };

    const debtRes = await query(
      `SELECT id FROM transactions
       WHERE owner_id = $1 AND customer_id = $2 AND type = 'debt'
       ORDER BY created_at DESC LIMIT 1`,
      [ownerId, customerId]
    );

    return { balance, debtId: debtRes.rows[0]?.id || null };
  }

  private async getPendingAction(ownerId: string) {
    await ensurePendingActionsTable();
    const res = await query(
      'SELECT * FROM pending_ai_actions WHERE owner_id = $1',
      [ownerId]
    );
    return res.rows[0] || null;
  }

  private async storePendingAction(ownerId: string, action: {
    action_type: string;
    customer_id: string;
    debtor_name: string;
    amount: number;
    debt_id: string | null;
  }) {
    await ensurePendingActionsTable();
    await query(
      `INSERT INTO pending_ai_actions (owner_id, action_type, customer_id, debtor_name, amount, debt_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (owner_id) DO UPDATE SET
         action_type = EXCLUDED.action_type,
         customer_id = EXCLUDED.customer_id,
         debtor_name = EXCLUDED.debtor_name,
         amount = EXCLUDED.amount,
         debt_id = EXCLUDED.debt_id,
         created_at = NOW()`,
      [ownerId, action.action_type, action.customer_id, action.debtor_name, action.amount, action.debt_id]
    );
  }

  private async deletePendingAction(ownerId: string) {
    await ensurePendingActionsTable();
    await query('DELETE FROM pending_ai_actions WHERE owner_id = $1', [ownerId]);
  }

  private async executePendingAction(ownerId: string, action: any) {
    const customerId = action.customer_id;
    const debtorName = action.debtor_name;

    if (action.action_type === 'delete_debt') {
      await query(
        `DELETE FROM transactions WHERE owner_id = $1 AND customer_id = $2 AND type = 'debt'`,
        [ownerId, customerId]
      );
      await logAiAction(
        ownerId,
        'delete_debt',
        'chat',
        `Qarzni o'chirish: ${debtorName}`,
        { customer_id: customerId, debtor_name: debtorName, amount: action.amount }
      );
      return `${debtorName}ning qarzi butunlay o'chirildi.`;
    }

    // close_debt — settle the full outstanding balance
    const balanceRes = await query(
      `SELECT COALESCE(
         SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END) -
         SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as balance
       FROM transactions WHERE owner_id = $1 AND customer_id = $2`,
      [ownerId, customerId]
    );
    const balance = parseInt(balanceRes.rows[0]?.balance || 0, 10);

    if (balance <= 0) {
      return `${debtorName}ning qarzi allaqachon yopilgan.`;
    }

    await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source, ai_processed)
       VALUES ($1, $2, $3, 'payment', $4, 'ai', true)`,
      [ownerId, customerId, balance, 'AI buyrug\'i bilan qarz yopildi']
    );
    await logAiAction(
      ownerId,
      'close_debt',
      'chat',
      `Qarzni yopish: ${debtorName}`,
      { customer_id: customerId, debtor_name: debtorName, amount: balance }
    );

    return `${debtorName}ning ${balance.toLocaleString('uz-UZ')} so'mlik qarzi butunlay yopildi.`;
  }

  async generateReminderText(data: { customer_name: string; amount: number; tone: string; language: string }) {
    const toneMap: Record<string, string> = {
      formal: 'rasmiy, hurmatli ohangda',
      friendly: 'do\'stona, samimiy ohangda',
      urgent: 'qat\'iy, jiddiy ohangda',
    };

    const prompt = `Qarz eslatmasi matnini yoz.
Mijoz: ${data.customer_name}
Summa: ${data.amount} UZS
Ohang: ${toneMap[data.tone] || 'rasmiy ohangda'}
Til: ${data.language === 'uz' ? 'o\'zbek' : 'rus'}

Qisqa, 2-3 jumla. Faqat xabar matnini yoz, boshqa narsa qo'shma.`;

    const text = await chatCompletion([{ role: 'user', content: prompt }], { temperature: 0.8 });
    return text.trim();
  }

  async generateFinancialInsight(ownerId: string) {
    const stats = await query(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid,
        COUNT(DISTINCT customer_id) as customer_count,
        COUNT(*) as tx_count
       FROM transactions WHERE owner_id = $1`,
      [ownerId]
    );

    const topDebtors = await query(
      `SELECT c.name,
        SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END) -
        SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END) as balance
       FROM transactions t
       JOIN customers c ON c.id = t.customer_id
       WHERE t.owner_id = $1
       GROUP BY c.id, c.name
       HAVING SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END) -
              SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END) > 0
       ORDER BY balance DESC LIMIT 5`,
      [ownerId]
    );

    const prompt = `Sen moliyaviy tahlilchi AI'san. Quyidagi ma'lumotlar asosida qisqa tavsiya ber (o'zbek tilida, 3-4 jumla):

Umumiy qarz: ${stats.rows[0].total_debt} UZS
Umumiy to'langan: ${stats.rows[0].total_paid} UZS
Qoldiq: ${stats.rows[0].total_debt - stats.rows[0].total_paid} UZS
Mijozlar: ${stats.rows[0].customer_count}
Tranzaksiyalar: ${stats.rows[0].tx_count}

Eng ko'p qarzdorlar:
${topDebtors.rows.map((d: any) => `- ${d.name}: ${d.balance} UZS`).join('\n')}

Qisqa va aniq tavsiya ber: qaysi mijozlardan to'lov olish kerak, umumiy holat qanday.`;

    const insight = await chatCompletion([{ role: 'user', content: prompt }], { temperature: 0.7 });
    await this.logUsage(ownerId, 'chat');

    return insight;
  }

  async getCustomerInsights(ownerId: string) {
    const customers = await query(
      `SELECT c.id, c.name, c.phone, c.created_at,
        COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) as total_paid,
        COUNT(t.id) as tx_count,
        MAX(CASE WHEN t.type = 'payment' THEN t.created_at END) as last_payment_date,
        MIN(t.created_at) as first_tx_date
       FROM customers c
       LEFT JOIN transactions t ON t.customer_id = c.id AND t.owner_id = $1
       WHERE c.owner_id = $1 AND c.deleted_at IS NULL
       GROUP BY c.id, c.name, c.phone, c.created_at
       HAVING COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) > 0`,
      [ownerId]
    );

    const insights = customers.rows.map((c: any) => {
      const totalDebt = parseFloat(c.total_debt);
      const totalPaid = parseFloat(c.total_paid);
      const balance = totalDebt - totalPaid;
      const repaymentRatio = totalDebt > 0 ? (totalPaid / totalDebt) * 100 : 0;

      const daysSinceLastPayment = c.last_payment_date
        ? Math.floor((Date.now() - new Date(c.last_payment_date).getTime()) / (1000 * 60 * 60 * 24))
        : null;

      const daysSinceFirstTx = c.first_tx_date
        ? Math.floor((Date.now() - new Date(c.first_tx_date).getTime()) / (1000 * 60 * 60 * 24))
        : 0;

      let riskLevel: 'low' | 'medium' | 'high' | 'critical';
      let repaymentProbability: number;

      if (repaymentRatio >= 80) {
        riskLevel = 'low';
        repaymentProbability = Math.min(95, repaymentRatio);
      } else if (repaymentRatio >= 50) {
        riskLevel = 'medium';
        repaymentProbability = repaymentRatio + 10;
      } else if (repaymentRatio >= 20) {
        riskLevel = 'high';
        repaymentProbability = repaymentRatio + 5;
      } else {
        riskLevel = 'critical';
        repaymentProbability = Math.max(5, repaymentRatio);
      }

      if (daysSinceLastPayment !== null && daysSinceLastPayment > 60) {
        repaymentProbability = Math.max(5, repaymentProbability - 20);
        if (riskLevel === 'low') riskLevel = 'medium';
        else if (riskLevel === 'medium') riskLevel = 'high';
        else if (riskLevel === 'high') riskLevel = 'critical';
      }

      return {
        customer_id: c.id,
        customer_name: c.name,
        phone: c.phone,
        total_debt: totalDebt,
        total_paid: totalPaid,
        balance,
        risk_level: riskLevel,
        repayment_probability: Math.round(repaymentProbability * 100) / 100,
        days_since_last_payment: daysSinceLastPayment,
        avg_repayment_days: daysSinceFirstTx > 0 && parseInt(c.tx_count) > 1
          ? Math.round(daysSinceFirstTx / parseInt(c.tx_count))
          : null,
      };
    });

    // Save insights to DB
    for (const insight of insights) {
      await query(
        `INSERT INTO customer_insights (owner_id, customer_id, risk_level, repayment_probability, avg_repayment_days, total_debt_amount, total_paid_amount, last_payment_date, calculated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (owner_id, customer_id) DO UPDATE SET
           risk_level = EXCLUDED.risk_level,
           repayment_probability = EXCLUDED.repayment_probability,
           avg_repayment_days = EXCLUDED.avg_repayment_days,
           total_debt_amount = EXCLUDED.total_debt_amount,
           total_paid_amount = EXCLUDED.total_paid_amount,
           last_payment_date = EXCLUDED.last_payment_date,
           calculated_at = NOW()`,
        [ownerId, insight.customer_id, insight.risk_level, insight.repayment_probability, insight.avg_repayment_days, insight.total_debt, insight.total_paid, insight.days_since_last_payment !== null ? new Date(Date.now() - insight.days_since_last_payment * 86400000) : null]
      );
    }

    const riskSummary = {
      critical: insights.filter(i => i.risk_level === 'critical').length,
      high: insights.filter(i => i.risk_level === 'high').length,
      medium: insights.filter(i => i.risk_level === 'medium').length,
      low: insights.filter(i => i.risk_level === 'low').length,
    };

    return {
      summary: riskSummary,
      total_outstanding: insights.reduce((sum, i) => sum + i.balance, 0),
      customers: insights.sort((a, b) => a.repayment_probability - b.repayment_probability),
    };
  }

  /**
   * Save a voice entry that the user reviewed/edited on the client.
   * No re-transcription: uses the already-extracted values + user overrides.
   */
  async confirmVoiceEntry(ownerId: string, data: {
    transcription?: string;
    customer_id?: string;
    new_customer_name?: string;
    amount: number;
    type: 'debt' | 'payment';
  }) {
    let customerId = data.customer_id;

    if (!customerId && data.new_customer_name) {
      const newCustomer = await query(
        'INSERT INTO customers (owner_id, name) VALUES ($1, $2) RETURNING id',
        [ownerId, data.new_customer_name.trim()]
      );
      customerId = newCustomer.rows[0].id;
    }

    if (!customerId) {
      throw Object.assign(new Error('Mijoz tanlanmadi'), { statusCode: 400 });
    }

    // A voice payment can never exceed the customer's outstanding balance.
    if (data.type === 'payment') {
      const balance = await getOutstandingBalance(ownerId, customerId);
      assertPaymentWithinBalance(data.amount, balance);
    }

    const tx = await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source, ai_processed)
       VALUES ($1, $2, $3, $4, $5, 'voice', true)
       RETURNING *`,
      [
        ownerId,
        customerId,
        data.amount,
        data.type,
        data.transcription ? `Ovozli buyruq: "${data.transcription}"` : null,
      ]
    );
    await logAiAction(
      ownerId,
      'voice_insert',
      'voice',
      data.transcription || '',
      { customer_id: customerId, amount: data.amount, type: data.type, new_customer_name: data.new_customer_name }
    );

    return { transaction: tx.rows[0], action_taken: true };
  }

  private async logUsage(ownerId: string, service: string) {
    await query(
      'INSERT INTO api_usage_tracker (owner_id, service) VALUES ($1, $2)',
      [ownerId, service]
    );
  }

  private async logScan(userId: string, service: string, metadata: any) {
    await query(
      'INSERT INTO ai_scan_logs (user_id, service, metadata) VALUES ($1, $2, $3)',
      [userId, service, JSON.stringify(metadata)]
    );
  }
}
