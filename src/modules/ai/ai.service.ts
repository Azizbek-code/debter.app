import fs from 'fs';
import { query } from '../../config/database';
import { transcribeAudio, chatCompletion, chatCompletionStream, analyzeImage } from './groq.client';
import { fuzzySearchCustomers, findBestMatch } from '../../utils/fuzzyMatch';
import { logger } from '../../utils/logger';

function extractJson(text: string): any {
  const cleaned = text.replace(/```(?:json)?\s*/g, '').replace(/```\s*$/g, '').trim();
  return JSON.parse(cleaned);
}

export class AIService {
  async processVoiceCommand(ownerId: string, audioFilePath: string) {
    const transcription = await transcribeAudio(audioFilePath);

    await this.logUsage(ownerId, 'voice_command');

    const extracted = await this.extractFromTranscription(ownerId, transcription);

    // Clean up audio file
    fs.unlink(audioFilePath, () => {});

    return { transcription, extracted };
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

    // Entity Resolution: check existing customers before creating new one
    if (parsed.customer_name) {
      const customers = await query(
        'SELECT id, name, phone FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
        [ownerId]
      );

      const allMatches = fuzzySearchCustomers(customers.rows, parsed.customer_name);

      if (allMatches.length === 1) {
        parsed.matched_customer = allMatches[0];
        parsed.match_confidence = 1;
        parsed.resolution = 'exact';
      } else if (allMatches.length > 1) {
        parsed.matched_customer = allMatches[0];
        parsed.match_confidence = 0.7;
        parsed.candidates = allMatches.slice(0, 5);
        parsed.resolution = 'multiple';
      } else {
        const bestMatch = findBestMatch(customers.rows, parsed.customer_name);
        if (bestMatch.match && bestMatch.confidence > 0.5) {
          parsed.matched_customer = bestMatch.match;
          parsed.match_confidence = bestMatch.confidence;
          parsed.resolution = 'fuzzy';
        } else {
          parsed.matched_customer = null;
          parsed.match_confidence = 0;
          parsed.resolution = 'not_found';
        }
      }
    }

    return parsed;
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

    fs.unlink(imageFilePath, () => {});

    try {
      return extractJson(result);
    } catch {
      return { raw_text: result };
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

    fs.unlink(imageFilePath, () => {});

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

    for (const entry of entries) {
      let customerId = entry.customer_id;

      if (!customerId) {
        // Create customer if not matched
        const newCustomer = await query(
          'INSERT INTO customers (owner_id, name) VALUES ($1, $2) RETURNING id',
          [ownerId, entry.customer_name]
        );
        customerId = newCustomer.rows[0].id;
      }

      const tx = await query(
        `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
         VALUES ($1, $2, $3, $4, $5, 'scan')
         RETURNING *`,
        [ownerId, customerId, entry.amount, entry.type, entry.description || null]
      );

      results.push(tx.rows[0]);
    }

    return results;
  }

  async chat(ownerId: string, message: string) {
    // Get user's transaction context
    const recentTx = await query(
      `SELECT t.amount, t.type, t.description, t.created_at, COALESCE(c.name, 'Noma''lum') as customer_name
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.owner_id = $1
       ORDER BY t.created_at DESC LIMIT 20`,
      [ownerId]
    );

    const stats = await query(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid,
        COUNT(DISTINCT customer_id) as customer_count
       FROM transactions WHERE owner_id = $1`,
      [ownerId]
    );

    const context = `Foydalanuvchi statistikasi:
- Jami qarz: ${stats.rows[0].total_debt} UZS
- Jami to'langan: ${stats.rows[0].total_paid} UZS
- Qoldiq qarz: ${stats.rows[0].total_debt - stats.rows[0].total_paid} UZS
- Mijozlar soni: ${stats.rows[0].customer_count}

So'nggi tranzaksiyalar:
${recentTx.rows.map((t: any) => `- ${t.customer_name}: ${t.type === 'debt' ? 'qarz' : 'to\'lov'} ${t.amount} UZS (${t.created_at})`).join('\n')}`;

    const systemPrompt = `Sen "Debter AI" — kichik do'kon va bozor sotuvchilari uchun moliyaviy yordamchi AI'san.
Foydalanuvchiga o'zbek tilida javob ber. Qisqa va foydali javob ber.
Foydalanuvchining tranzaksiya ma'lumotlari:

${context}`;

    await this.logUsage(ownerId, 'chat');

    return chatCompletionStream(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: message },
      ],
      { temperature: 0.7 }
    );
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

  async processVoiceAndExecute(ownerId: string, audioFilePath: string, selectedCustomerId?: string) {
    const voiceResult = await this.processVoiceCommand(ownerId, audioFilePath);
    const { extracted } = voiceResult;

    if (!extracted.amount || !extracted.type) {
      return { ...voiceResult, action_taken: false, reason: 'insufficient_data' };
    }

    let customerId = selectedCustomerId;

    if (!customerId && extracted.resolution === 'exact' && extracted.matched_customer) {
      customerId = extracted.matched_customer.id;
    }

    if (!customerId) {
      return { ...voiceResult, action_taken: false, reason: 'customer_selection_needed' };
    }

    const txType = extracted.type === 'payment' ? 'payment' : 'debt';
    const tx = await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source, ai_processed)
       VALUES ($1, $2, $3, $4, $5, 'voice', true)
       RETURNING *`,
      [ownerId, customerId, extracted.amount, txType, `Ovozli buyruq: "${voiceResult.transcription}"`]
    );

    return {
      ...voiceResult,
      action_taken: true,
      transaction: tx.rows[0],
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
