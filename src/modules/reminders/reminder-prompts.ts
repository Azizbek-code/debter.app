type Tone = 'formal' | 'friendly' | 'urgent';
type Language = 'uz' | 'ru';

interface ReminderPromptParams {
  customer_name: string;
  amount: number;
  tone: Tone;
  language: Language;
  days_overdue?: number;
  currency?: string;
}

/**
 * Generate reminder text with configurable tone for Uzbek market context.
 * Auto-escalates tone if days_overdue > 30.
 */
export function generateReminderPrompt(params: ReminderPromptParams): string {
  const { customer_name, amount, language, currency = 'UZS', days_overdue } = params;
  let { tone } = params;

  // Auto-escalation logic
  if (days_overdue !== undefined && days_overdue > 30) {
    tone = 'urgent';
  } else if (days_overdue !== undefined && days_overdue > 14 && tone === 'friendly') {
    tone = 'formal';
  }

  const formattedAmount = formatAmount(amount, currency);

  if (language === 'uz') {
    return generateUzbekPrompt(customer_name, formattedAmount, tone, days_overdue);
  }

  return generateRussianPrompt(customer_name, formattedAmount, tone, days_overdue);
}

function formatAmount(amount: number, currency: string): string {
  if (currency === 'USD') {
    return '$' + amount.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  const unit = currency === 'KGS' ? 'som' : "so'm";
  const n = Math.round(amount).toLocaleString('ru-RU').replace(/[\u00A0\u202F]/g, ' ');
  return `${n} ${unit}`;
}

function generateUzbekPrompt(name: string, amount: string, tone: Tone, daysOverdue?: number): string {
  switch (tone) {
    case 'friendly':
      return [
        `Assalomu alaykum, ${name}!`,
        ``,
        `Sizga eslatib o'tmoqchimizki, ${amount} miqdordagi qarz hali to'lanmagan.`,
        `Imkoniyatingiz bo'lganda to'lovni amalga oshirishingizni so'rab qolamiz.`,
        ``,
        `Savollaringiz bo'lsa, bemalol murojaat qiling.`,
        `Hurmat bilan.`,
      ].join('\n');

    case 'formal':
      return [
        `Hurmatli ${name},`,
        ``,
        `Sizning ${amount} miqdoridagi qarzingiz to'lov muddati o'tganligini ma'lum qilamiz.`,
        daysOverdue ? `Qarz ${daysOverdue} kundan buyon to'lanmagan.` : '',
        `Iltimos, imkon qadar tezroq to'lovni amalga oshiring.`,
        ``,
        `To'lov bo'yicha muammo bo'lsa, biz bilan bog'laning.`,
        `Hurmat bilan.`,
      ].filter(Boolean).join('\n');

    case 'urgent':
      return [
        `Hurmatli ${name},`,
        ``,
        `Sizning ${amount} miqdoridagi qarzingiz bo'yicha bir necha bor eslatma yuborilgan.`,
        daysOverdue ? `Qarz ${daysOverdue} kundan buyon to'lanmayapti.` : '',
        `Bu oxirgi eslatma. Iltimos, 3 kun ichida to'lovni amalga oshiring.`,
        `Aks holda, biz qonuniy choralar ko'rishga majbur bo'lamiz.`,
        ``,
        `To'lov rejasini muhokama qilish uchun bugun biz bilan bog'laning.`,
      ].filter(Boolean).join('\n');
  }
}

function generateRussianPrompt(name: string, amount: string, tone: Tone, daysOverdue?: number): string {
  switch (tone) {
    case 'friendly':
      return [
        `Здравствуйте, ${name}!`,
        ``,
        `Напоминаем, что за вами числится задолженность в размере ${amount}.`,
        `Будем признательны, если вы сможете произвести оплату при возможности.`,
        ``,
        `Если есть вопросы, обращайтесь.`,
        `С уважением.`,
      ].join('\n');

    case 'formal':
      return [
        `Уважаемый(ая) ${name},`,
        ``,
        `Информируем вас, что срок оплаты задолженности в размере ${amount} истёк.`,
        daysOverdue ? `Задолженность не погашена уже ${daysOverdue} дней.` : '',
        `Просим произвести оплату в ближайшее время.`,
        ``,
        `При возникновении затруднений свяжитесь с нами.`,
        `С уважением.`,
      ].filter(Boolean).join('\n');

    case 'urgent':
      return [
        `Уважаемый(ая) ${name},`,
        ``,
        `По вашей задолженности в размере ${amount} было отправлено несколько напоминаний.`,
        daysOverdue ? `Долг не погашен уже ${daysOverdue} дней.` : '',
        `Это последнее напоминание. Просим произвести оплату в течение 3 дней.`,
        `В противном случае мы будем вынуждены принять меры в соответствии с законодательством.`,
        ``,
        `Для обсуждения графика платежей свяжитесь с нами сегодня.`,
      ].filter(Boolean).join('\n');
  }
}

/**
 * Get recommended tone based on days overdue
 */
export function getRecommendedTone(daysOverdue: number): Tone {
  if (daysOverdue <= 7) return 'friendly';
  if (daysOverdue <= 30) return 'formal';
  return 'urgent';
}

/**
 * Generate escalation summary for the shop owner
 */
export function generateEscalationNote(params: {
  customer_name: string;
  amount: number;
  days_overdue: number;
  language: Language;
  currency?: string;
}): string {
  const { customer_name, amount, days_overdue, language, currency = 'UZS' } = params;
  const formattedAmount = formatAmount(amount, currency);

  if (language === 'uz') {
    return `⚠️ ${customer_name} - ${formattedAmount} qarz ${days_overdue} kundan oshdi. Avtomatik eslatma "jiddiy" darajaga o'tkazildi.`;
  }

  return `⚠️ ${customer_name} - задолженность ${formattedAmount} просрочена ${days_overdue} дней. Напоминание автоматически переведено на уровень "срочное".`;
}
