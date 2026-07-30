# Debter AI — Modullar hujjati

> **Loyiha:** Debter AI — AI yordamida qarz kuzatish tizimi
> **Stack:** Node.js + TypeScript + Express + PostgreSQL

---

## 📂 Loyiha tuzilishi

```
src/
├── app.ts                          # Express ilova sozlamalari, route ulash
├── server.ts                       # Serverni ishga tushirish, DB, Telegram bot, scheduler
├── config/                         # Sozlamalar (env, DB, CORS, Swagger, Sentry)
├── middleware/                      # 9 ta middleware (auth, rate-limit, validation, upload)
├── modules/                        # 18 ta modul
├── utils/                          # 8 ta utility (JWT, email, SMS, OTP, logger, hash)
├── types/                          # TypeScript type declarations
├── db/                             # Migratsiyalar (7 ta) + seed skriptlari
├── docs/                           # Swagger doklar
└── __tests__/                      # Testlar
```

---

## 🧩 Modullar ro'yxati

| # | Modul | Route | Sxema | Auto | Maqsad |
|---|---|---|---|---|---|
| 1 | **Auth** | `/api/auth` | 9 | Ha | Autentifikatsiya, ro'yxatdan o'tish, profil |
| 2 | **Customers** | `/api/customers` | 3 | Ha | Mijozlarni boshqarish |
| 3 | **Debts** | `/api/debts` | 3 | Ha | Qarz va to'lovlar |
| 4 | **AI** | `/api/ai` | 3 | Ha | Ovoz, scan, chat, insights |
| 5 | **Dashboard** | `/api/dashboard` | - | Ha | Statistika va KPIlar |
| 6 | **Reminders** | `/api/reminders` | 2 | Ha | Eslatmalar CRUD |
| 7 | **Settings** | `/api/settings` | 1 | Ha | Foydalanuvchi sozlamalari |
| 8 | **Admin** | `/api/admin` | 2 | Ha | Admin panel API |
| 9 | **Subscription** | `/api/subscription` | 2 | Ha | Tarif rejalari, obuna |
| 10 | **Debtor Portal** | `/api/debtor` | 5 | Ha | Qarzdorlar portali |
| 11 | **Export** | `/api/export` | - | Ha | CSV/Excel eksport |
| 12 | **Import** | `/api/import` | - | Ha | CSV import |
| 13 | **TMA** | `/api/tma` | 1 | Ha | Telegram Mini App |
| 14 | **Encryption** | `/api/encryption` | 3 | Ha | E2EE shifrlash |
| 15 | **Notifications** | `/api/notifications` | - | Ha | Push bildirishnomalar |
| 16 | **Installments** | `/api/installments` | 3 | Ha | Nasiya/Murobaha |
| 17 | **Telegram Bot** | `/api/telegram/webhook` | - | - | Telegram bot webhook |
| 18 | **Scheduler** | (cron) | - | - | Rejalashtirilgan vazifalar |

---

## 1️⃣ Auth moduli (`/api/auth`)

**Fayllar:** `auth.controller.ts`, `auth.service.ts`, `auth.routes.ts`, `auth.schema.ts`, `auth.types.ts`

Foydalanuvchi autentifikatsiyasi va profilingi.

### Schema'lar (9 ta Zod schema)

| Schema | Maydonlar |
|---|---|
| `registerSchema` | email, password (min 8), full_name, phone?, role?, language? |
| `loginSchema` | email, password |
| `refreshTokenSchema` | refresh_token |
| `otpRequestSchema` | email |
| `otpVerifySchema` | email, code (6 digits) |
| `updateProfileSchema` | full_name?, phone?, language?, business_name?, tax_number? |
| `changePasswordSchema` | current_password, new_password (min 8) |
| `resetPasswordRequestSchema` | email |
| `resetPasswordSchema` | token, new_password |
| `telegramLoginSchema` | id, first_name, last_name?, username?, photo_url?, auth_date, hash |

### Route'lar

| Method | Route | Auth | Limiter | Funksiya |
|---|---|---|---|---|
| POST | `/register` | - | authLimiter | Ro'yxatdan o'tish |
| POST | `/login` | - | authLimiter | Kirish (access + refresh token) |
| POST | `/refresh-token` | - | - | Refresh token |
| POST | `/otp/request` | - | otpLimiter | OTP yuborish |
| POST | `/otp/verify` | - | - | OTP tasdiqlash |
| POST | `/telegram-login` | - | - | Telegram login |
| POST | `/password-reset/request` | - | authLimiter | Parolni tiklash so'rovi |
| POST | `/password-reset/confirm` | - | - | Parolni tiklash |
| POST | `/logout` | authenticate | - | Chiqish |
| GET | `/profile` | authenticate | - | Profil ma'lumotlari |
| PUT | `/profile` | authenticate | - | Profilni yangilash |
| PUT | `/change-password` | authenticate | - | Parolni o'zgartirish |

### Muhim xususiyatlar

- **Parol:** bcryptjs bilan 12 round hash
- **JWT:** Access token (15 daqiqa) + Refresh token (7 kun) — HS256
- **OTP:** 6 xonali kod, 5 daqiqa amal qiladi, email orqali yuboriladi
- **Rollar:** `shop_owner`, `admin`, `cashier`, `manager`
- **Telegram login:** HMAC imzo tekshiruvi, avtomatik profil yaratish

### Profile tipi

```typescript
interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: 'shop_owner' | 'admin' | 'cashier' | 'manager';
  language: string;
  business_name: string | null;
  logo_url: string | null;
  tax_number: string | null;
  telegram_id: string | null;
  currency: string;
  theme: string;
  is_active: boolean;
}
```

---

## 2️⃣ Customers moduli (`/api/customers`)

**Fayllar:** `customers.controller.ts`, `customers.service.ts`, `customers.routes.ts`, `customers.schema.ts`

Mijozlar ro'yxati va ularni boshqarish. Har bir foydalanuvchi o'zining mijozlarini ko'radi.

### Schema'lar

| Schema | Maydonlar |
|---|---|
| `createCustomerSchema` | name (min 2), email?, phone?, business_info?, notes? |
| `updateCustomerSchema` | name?, email?, phone?, business_info?, notes? |
| `customerQuerySchema` | search?, page (1), limit (20) |

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/` | Mijozlar ro'yxati (qarz qoldig'i bilan) |
| GET | `/:id` | Bitta mijoz (tranzaksiyalar bilan) |
| POST | `/` | Yangi mijoz qo'shish (limit tekshiruvi) |
| PUT | `/:id` | Mijozni tahrirlash |
| DELETE | `/:id` | Mijozni o'chirish (soft delete) |

### Xususiyatlar

- Qidiruv (`search`) parametri orqali filtr
- Sahifalash (`page`, `limit`)
- Har bir mijoz uchun qarz qoldig'i hisoblanadi
- Mijoz yaratishda `customers_count` limiti tekshiriladi
- O'chirish soft delete (`deleted_at` ustuni)

---

## 3️⃣ Debts moduli (`/api/debts`)

**Fayllar:** `debts.controller.ts`, `debts.service.ts`, `debts.routes.ts`, `debts.schema.ts`

Qarz va to'lov tranzaksiyalarini boshqarish.

### Schema'lar

| Schema | Maydonlar |
|---|---|
| `createDebtSchema` | customer_id (uuid), amount (positive), description?, due_date?, source? |
| `addPaymentSchema` | amount (positive), description? |
| `debtQuerySchema` | customer_id?, status? (active/paid/all), page? (1), limit? (20) |

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/` | Tranzaksiyalar ro'yxati |
| GET | `/:id` | Tranzaksiya tafsilotlari |
| POST | `/` | Yangi qarz qo'shish (limit +) |
| POST | `/payment` | Mijozga to'lov qo'shish |
| POST | `/:id/payments` | Tranzaksiyaga to'lov |
| DELETE | `/:id` | Tranzaksiyani o'chirish |

### Xususiyatlar

- `source` maydoni: `manual`, `voice`, `scan`, `import`, `telegram`
- Har bir tranzaksiya `owner_id` bilan bog'langan
- To'lovlar limiti (`transactions_count`) tekshiriladi
- Qarz qoldig'i: `SUM(debt) - SUM(payment)`
- `due_date` orqali muddatni belgilash

---

## 4️⃣ AI moduli (`/api/ai`)

**Fayllar:** `ai.controller.ts`, `ai.service.ts`, `ai.routes.ts`, `ai.schema.ts`, `groq.client.ts`

AI yordamida ovozli buyruqlar, skaner, chat, insights.

### Schema'lar

| Schema | Maydonlar |
|---|---|
| `chatMessageSchema` | message (min 1) |
| `reminderTextSchema` | customer_name, amount (positive), tone (formal/friendly/urgent), language (uz) |
| `batchConfirmSchema` | entries[] (customer_name, customer_id?, amount, type, description?) |

### Route'lar

| Method | Route | Limiter | Funksiya |
|---|---|---|---|
| POST | `/voice` | aiLimiter | Ovozli buyruq qayta ishlash |
| POST | `/voice-execute` | aiLimiter | Ovoz + avtomatik bajarish |
| GET | `/identify-customer` | - | Mijoz nomini aniqlash |
| POST | `/scan-receipt` | aiLimiter | Chek skanerlash |
| POST | `/scan-ledger` | migrationLimiter | Daftar skanerlash |
| POST | `/batch-confirm` | - | Batch tasdiqlash |
| POST | `/chat` | aiLimiter | AI chat (SSE stream) |
| POST | `/generate-reminder` | aiLimiter | Eslatma matni yaratish |
| GET | `/financial-insight` | aiLimiter | Moliyaviy tahlil |
| GET | `/customer-insights` | aiLimiter | Mijoz risk tahlili |

### groq.client.ts — Tashqi AI xizmatlar

| Funksiya | Model | Xizmat | Vaqt cheklovi |
|---|---|---|---|
| `transcribeAudio()` | `whisper-large-v3` | Groq | 30s |
| `chatCompletion()` | `llama-3.3-70b-versatile` | Groq | 30s |
| `chatCompletionStream()` | `llama-3.3-70b-versatile` | Groq | Streaming |
| `analyzeImage()` | `gemini-3-flash-preview` | Google Gemini | 45s |

### Ovozli buyruq pipeline'i

```
Ovoz (audio)
  → Groq Whisper transkripsiya
  → Llama 3.3 ekstraksiya (qarz/to'lov + mijoz + summa)
  → Fuse.js nom tekshiruvi
  → Transaction yaratish
```

### Chek skanerlash

```
Rasm
  → Gemini Vision tahlil
  → Mahsulotlar + narxlar + umumiy summa
  → Mijoz mosligi tekshiruvi
  → Transaction yaratish
```

---

## 5️⃣ Dashboard moduli (`/api/dashboard`)

**Fayllar:** `dashboard.controller.ts`, `dashboard.service.ts`, `dashboard.routes.ts`

Asosiy statistika va KPIlar.

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/stats` | Umumiy statistika (daromad, qarz, mijozlar) |
| GET | `/daily-payments` | Kunlik to'lovlar |
| GET | `/recent-activity` | Oxirgi harakatlar |
| GET | `/ai-insight` | AI moliyaviy tahlil |

### Qaytariladigan ma'lumotlar

```typescript
{
  total_revenue: number;      // Jami to'lovlar
  outstanding_debt: number;   // Qoldiq qarz
  customer_count: number;     // Mijozlar soni
  pending_reminders: number;  // Kutilayotgan eslatmalar
  active_subscription: string;// Faol obuna
}
```

---

## 6️⃣ Reminders moduli (`/api/reminders`)

**Fayllar:** `reminders.controller.ts`, `reminders.service.ts`, `reminders.routes.ts`, `reminders.schema.ts`, `reminder-prompts.ts`

Qarz eslatmalarini boshqarish.

### Schema'lar

| Schema | Maydonlar |
|---|---|
| `createReminderSchema` | debt_id?, customer_id (uuid), channel (whatsapp/telegram/sms), message, scheduled_time |
| `reminderQuerySchema` | status? (pending/sent/failed/cancelled/all), customer_id?, page? (1), limit? (20) |

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/` | Eslatmalar ro'yxati |
| POST | `/` | Yangi eslatma yaratish |
| POST | `/:id/send` | Eslatmani yuborish |
| POST | `/:id/cancel` | Eslatmani bekor qilish |
| DELETE | `/:id` | Eslatmani o'chirish |

### reminder-prompts.ts — Eslatma matni generatori

**Tonlar:** `friendly` (do'stona), `formal` (rasmiy), `urgent` (jiddiy)

**Tillarda:** Uzbek, Russian

**Avtomatik eskalatsiya:**
- 0-7 kun → `friendly`
- 8-30 kun → `formal`
- 30+ kun → `urgent`
- 14+ kunda friendly → formalga o'tadi
- 30+ kunda formal → urgentga o'tadi

---

## 7️⃣ Settings moduli (`/api/settings`)

**Fayllar:** `settings.controller.ts`, `settings.service.ts`, `settings.routes.ts`, `settings.schema.ts`

Foydalanuvchi sozlamalari.

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/profile` | Profil ma'lumotlari |
| PUT | `/preferences` | Sozlamalarni yangilash (til, valyuta, mavzu) |
| PUT | `/change-password` | Parolni o'zgartirish |
| POST | `/logo` | Logo yuklash (rasm) |

### Sozlama maydonlari

```typescript
{
  full_name?: string;
  phone?: string;
  business_name?: string;
  tax_number?: string;
  language?: string;
  currency?: string;
  theme?: 'light' | 'dark' | 'system';
}
```

---

## 8️⃣ Admin moduli (`/api/admin`)

**Fayllar:** `admin.controller.ts`, `admin.service.ts`, `admin.routes.ts`, `admin.schema.ts`

Platforma admini uchun boshqaruv paneli API.

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/stats` | Platforma statistikasi |
| GET | `/daily-stats` | Kunlik statistika |
| GET | `/recent-activity` | Oxirgi faollik |
| GET | `/users` | Foydalanuvchilar ro'yxati |
| GET | `/users/:id` | Foydalanuvchi tafsilotlari |
| PUT | `/users/:id/role` | Rol o'zgartirish |
| POST | `/users/:id/block` | Bloklash |
| POST | `/users/:id/unblock` | Blokdan chiqarish |
| GET | `/customers` | Barcha mijozlar |
| GET | `/transactions` | Barcha tranzaksiyalar |
| DELETE | `/transactions/:id` | Tranzaksiyani o'chirish |
| GET | `/ai-usage` | AI foydalanish statistikasi |
| GET | `/scan-logs` | Skaner loglari |
| GET | `/subscriptions` | Obunalar statistikasi |
| GET | `/payments` | Barcha to'lovlar |
| GET | `/debtor-portal` | Qarzdorlar portali statistikasi |
| GET | `/installments/stats` | Nasiya statistikasi |
| GET | `/installments` | Barcha nasiya shartnomalar |
| GET | `/ai-insights` | AI insights ma'lumotlari |
| GET | `/system-health` | Tizim sog'lig'i |

**Middleware:** `authenticate` + `adminOnly`

---

## 9️⃣ Subscription moduli (`/api/subscription`)

**Fayllar:** `subscription.controller.ts`, `subscription.service.ts`, `subscription.routes.ts`, `subscription.schema.ts`

Tarif rejalari va obuna boshqaruvi.

### Schema'lar

| Schema | Maydonlar |
|---|---|
| `subscribeSchema` | plan_id (uuid), billing_period (monthly/yearly) |
| `verifyPaymentSchema` | provider (payme/click/uzum), transaction_id, amount |

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/plans` | Tarif rejalar ro'yxati (public) |
| GET | `/me` | Joriy obuna ma'lumoti |
| GET | `/usage` | Foydalanish statistikasi |
| GET | `/payments` | To'lovlar tarixi |
| POST | `/subscribe` | Obuna bo'lish |
| POST | `/cancel` | Obunani bekor qilish |
| POST | `/verify-payment` | To'lovni tasdiqlash |

### Tarif rejalari

| Plan | Narx (oy) | Mijozlar | Tranzaksiyalar | AI chaqiriq | Features |
|---|---|---|---|---|---|
| Bepul | 0 UZS | 5 | 50 | 0 | Qo'lda kiritish, oddiy hisobotlar |
| Asosiy | 29,000 UZS | 50 | 500 | 50 | Ovozli kiritish, chek skaner, eslatmalar, eksport |
| Professional | 69,000 UZS | Cheksiz | Cheksiz | 200 | Daftar skaner, AI chat, tahlil, qarzdor portali |
| Biznes | 149,000 UZS | Cheksiz | Cheksiz | Cheksiz | Ko'p tarmoq, jamoa boshqaruvi, priortiet |

### Limitlar

- `customers_count` — maksimal mijozlar soni
- `transactions_count` — oylik tranzaksiyalar soni
- `ai_calls_count` — oylik AI chaqiriqlar soni
- `features` — ruxsat etilgan funksiyalar ro'yxati

---

## 🔟 Debtor Portal moduli (`/api/debtor`)

**Fayllar:** `debtor.controller.ts`, `debtor.service.ts`, `debtor.routes.ts`, `debtor.schema.ts`

Qarzdorlar uchun o'z-o'ziga xizmat ko'rsatish portali.

### Schema'lar

| Schema | Maydonlar |
|---|---|
| `generateTokenSchema` | customerId (params), phone? (body) |
| `paymentRequestSchema` | amount, proof_url?, note? (max 500) |
| `disputeSchema` | transaction_id?, reason (10-1000) |
| `reviewPaymentSchema` | requestId (params), action (approved/rejected) |
| `resolveDisputeSchema` | disputeId (params), action (resolved/rejected), resolution? |

### Route'lar

| Method | Route | Auth | Funksiya |
|---|---|---|---|
| **Public (token-based):** |
| GET | `/public/:token` | - | Qarzdor login |
| GET | `/public/:token/dashboard` | - | Qarzdor dashboard |
| POST | `/public/:token/payment-request` | - | To'lov so'rovi yuborish |
| POST | `/public/:token/dispute` | - | Nizo bildirish |
| **Private (JWT):** |
| GET | `/qr-link` | authenticate | QR deep link olish |
| GET | `/linked-debtors` | authenticate | Bog'langan qarzdorlar |
| PUT | `/link-customer/:linkId` | authenticate | Qarzdorni mijozga bog'lash |
| POST | `/tokens/:customerId` | authenticate | Token yaratish |
| GET | `/tokens/:customerId` | authenticate | Tokenlar ro'yxati |
| DELETE | `/tokens/:tokenId` | authenticate | Tokenni bekor qilish |
| GET | `/payment-requests` | authenticate | To'lov so'rovlari |
| PUT | `/payment-requests/:requestId` | authenticate | To'lovni tasdiqlash/rad etish |
| GET | `/disputes` | authenticate | Nizolar ro'yxati |
| PUT | `/disputes/:disputeId` | authenticate | Nizoni hal qilish |

### QR Deep Link

```
Format: /start shop_<owner_uuid>
Mijoz Telegramda skaner qiladi → avtomatik bog'lanadi
```

---

## 1️⃣1️⃣ Export moduli (`/api/export`)

**Fayllar:** `export.controller.ts`, `export.service.ts`, `export.routes.ts`

Ma'lumotlarni eksport qilish (CSV, XLSX).

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/transactions` | Tranzaksiyalarni eksport qilish |
| GET | `/customers` | Mijozlarni eksport qilish |

**Formatlar:** CSV (`csv-stringify`), XLSX (`ExcelJS`)

---

## 1️⃣2️⃣ Import moduli (`/api/import`)

**Fayllar:** `import.controller.ts`, `import.service.ts`, `import.routes.ts`

Ma'lumotlarni import qilish (CSV, XLSX).

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| POST | `/transactions` | Faylni yuklash va preview |
| POST | `/transactions/confirm` | Importni tasdiqlash |

**Import jarayoni:**
1. Fayl yuklanadi (`importUpload` multer middleware)
2. Fayl tahlil qilinadi (CSV/Excel parser)
3. Mijoz nomlari Fuse.js orqali moslashtiriladi
4. Preview natijasi qaytariladi
5. Foydalanuvchi tasdiqlaydi → batch insert

---

## 1️⃣3️⃣ TMA moduli (`/api/tma`)

**Fayllar:** `tma.controller.ts`, `tma.service.ts`, `tma.routes.ts`, `tma.schema.ts`

Telegram Mini App uchun API.

### Schema

| Schema | Maydonlar |
|---|---|
| `syncSchema` | transactions[] (client_id, action, payload) |

### Route'lar

| Method | Route | Limiter | Funksiya |
|---|---|---|---|
| POST | `/init` | tmaGeneralLimiter | Sesiyani boshlash (profile + stats) |
| POST | `/sync` | tmaSyncLimiter | Offline ma'lumotlarni sinxronlash |

### Autentifikatsiya

- **Middleware:** `authenticateTMA`
- **Header:** `x-telegram-init-data` yoki `Authorization: tma <initData>`
- **Tekshiruv:** HMAC-SHA256 imzo, 1 soat muddat, avtomatik user yaratish

### Offline sync

```typescript
{
  client_id: string;      // Unikal client ID
  action: 'create_debt' | 'create_payment' | 'create_customer';
  payload: Record<string, any>;
}
```

Deduplikatsiya `client_id` orqali amalga oshiriladi.

---

## 1️⃣4️⃣ Encryption moduli (`/api/encryption`)

**Fayllar:** `encryption.controller.ts`, `encryption.service.ts`, `encryption.routes.ts`, `encryption.schema.ts`

End-to-end shifrlash.

### Schema'lar

| Schema | Maydonlar |
|---|---|
| `storeKeysSchema` | public_key_jwk (JWK), encrypted_private_key, key_version? |
| `encryptedTransactionSchema` | customer_id, encrypted_blob, iv, type (debt/payment), amount, due_date? |

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| POST | `/keys` | Shifrlash kalitlarini saqlash |
| GET | `/keys` | Kalitlar ro'yxati |
| POST | `/keys/recover` | Kalitlarni tiklash |
| POST | `/transactions` | Shifrlangan tranzaksiya saqlash |
| GET | `/transactions` | Shifrlangan tranzaksiyalar |

### Arxitektura

- **Asymmetric:** JWK formatida public/private key pair (RSA/EC)
- **Symmetric:** AES-GCM (encrypted_blob + IV)
- **Versioned:** Har bir kalit versiyasi bilan saqlanadi
- **Client-side:** Shifrlash mijoz tomonida (TMA/Flutter), server faqat saqlaydi

---

## 1️⃣5️⃣ Notifications moduli (`/api/notifications`)

**Fayllar:** `notifications.controller.ts`, `notifications.service.ts`, `notifications.routes.ts`

Push bildirishnomalar (Firebase Cloud Messaging).

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| POST | `/register-device` | Qurilmani ro'yxatdan o'tkazish (FCM token) |
| DELETE | `/unregister-device` | Qurilmani o'chirish |
| POST | `/test` | Test bildirishnoma yuborish |

---

## 1️⃣6️⃣ Installments moduli (`/api/installments`)

**Fayllar:** `installments.controller.ts`, `installments.service.ts`, `installments.routes.ts`, `installments.schema.ts`

Nasiya va Murobaha shartnomalari.

### Schema'lar

| Schema | Maydonlar |
|---|---|
| `createContractSchema` | customer_id, type (nasiya/murobaha), product_name, product_description?, original_price, markup_percent?, down_payment?, installment_count (1-60), payment_day (1-28)?, start_date, contract_number?, notes?, guarantor_name?, guarantor_phone?, guarantor_id_number?, customer_passport?, customer_address? |
| `recordPaymentSchema` | amount, notes? |
| `createTemplateSchema` | name, type, default_installment_count?, default_markup_percent?, template_text? |

### Route'lar

| Method | Route | Funksiya |
|---|---|---|
| GET | `/dashboard` | Nasiya dashboardi |
| GET | `/overdue` | Muddati o'tgan to'lovlar |
| GET | `/` | Shartnomalar ro'yxati |
| POST | `/` | Yangi shartnoma yaratish |
| GET | `/:id` | Shartnoma tafsilotlari |
| GET | `/:id/contract-text` | Shartnoma matnini generatsiya qilish |
| DELETE | `/:id` | Shartnomani bekor qilish |
| POST | `/payments/:paymentId` | To'lovni qayd etish |
| GET | `/templates/list` | Shablonlar ro'yxati |
| POST | `/templates` | Shablon yaratish |
| DELETE | `/templates/:id` | Shablonni o'chirish |

### To'lov jadvali generatsiyasi

```
original_price = 1,000,000 UZS
markup_percent = 20%
down_payment = 200,000 UZS
installment_count = 6

total_price = 1,000,000 * 1.2 = 1,200,000 UZS
financed = 1,200,000 - 200,000 = 1,000,000 UZS
monthly = 1,000,000 / 6 = 166,667 UZS
```

---

## 1️⃣7️⃣ Telegram Bot moduli (`/api/telegram/webhook`)

**Fayllar:** `bot.ts` (686 lines), `bot.service.ts` (172 lines)

Telegram bot — asosiy foydalanuvchi interfeysi.

### Bot buyruqlari

| Buyruq | Funksiya |
|---|---|
| `/start` | Botni boshlash, hisobni bog'lash |
| `/start shop_<uuid>` | QR deep link — qarzdor bog'lash |
| `/qarz` | Umumiy qarz holati |
| `/mijozlar` | Eng ko'p qarzdorlar (Top 5) |
| `/mening_qarzim` | Qarzdor sifatida qarzlarni ko'rish |
| `/yordam` | Yordam xabari |

### Qo'llab-quvvatlanadigan xabarlar

| Xabar turi | Ishlov |
|---|---|
| **Matn** | AI chat (Llama 3.3 kontekst bilan) |
| **Ovozli xabar** | Whisper transkripsiya → AI chat |
| **Callback tugmalar** | "To'landi" / "Keyinroq" eslatma javoblari |

### Webhook sozlamasi

```
POST /api/telegram/webhook ← Telegram server
```

- Avtomatik webhook URL sozlanadi (`TELEGRAM_WEBHOOK_URL`)
- Har doim 200 qaytariladi (Telegram retry oldini olish)

### Xizmat funksiyalari (`bot.service.ts`)

| Funksiya | Vazifasi |
|---|---|
| `sendTelegramMessage()` | Matnli xabar yuborish (HTML format) |
| `sendTelegramReminder()` | Eslatma + inline tugmalar yuborish |
| `answerCallbackQuery()` | Tugma bosilganligini tasdiqlash |
| `downloadTelegramFile()` | Faylni yuklab olish (voice/photo) |
| `setWebhook()` | Webhook URL o'rnatish |

---

## 1️⃣8️⃣ Scheduler moduli (cron)

**Fayl:** `scheduler.ts` (219 lines)

Rejalashtirilgan vazifalar.

### Cron job'lar

| Vaqt | Vazifa |
|---|---|
| Har daqiqa `* * * * *` | Kutilayotgan eslatmalarni qayta ishlash |
| Har kuni soat 9:00 `0 9 * * *` | 7+ kun kechikkan qarzlar uchun AI eslatma yaratish |

### Eslatma kanallari

| Kanal | Holati |
|---|---|
| `telegram` | ✅ To'liq ishlaydi (inline tugmalar bilan) |
| `sms` | ✅ Eskiz.uz orqali ishlaydi |
| `whatsapp` | ⏳ Hali integratsiya qilinmagan |

### Auto-reminder logikasi

```
1. 7+ kun kechikkan qarzlarni top
2. Kutilayotgan eslatmasi yo'qligiga tekshir
3. 3 kun ichida eslatma yuborilmaganligiga tekshir
4. getRecommendedTone() → eslatma matni
5. INSERT reminders
```

---

## ⚙️ Middleware'lar

### Authentication

| Middleware | Fayl | Vazifasi |
|---|---|---|
| `authenticate` | `auth.ts` | JWT Bearer tokenni tekshirish, `req.user` o'rnatish |
| `adminOnly` | `adminOnly.ts` | Admin rolini tekshirish |
| `authenticateTMA` | `telegramWebApp.ts` | Telegram initData HMAC imzosini tekshirish, avtomatik user yaratish |

### Rate Limiting

| Limiter | Fayl | Yuqori chegara | Oyna |
|---|---|---|---|
| `generalLimiter` | `rateLimiter.ts` | 100 so'rov | 1 daqiqa |
| `otpLimiter` | `rateLimiter.ts` | 3 so'rov | 5 daqiqa |
| `authLimiter` | `rateLimiter.ts` | 10 so'rov | 15 daqiqa |
| `aiLimiter` | `rateLimiter.ts` | 60 so'rov | 1 soat |
| `migrationLimiter` | `rateLimiter.ts` | 10 so'rov | 1 soat |
| `tmaGeneralLimiter` | `tmaRateLimiter.ts` | 30 so'rov | 1 daqiqa |
| `tmaSyncLimiter` | `tmaRateLimiter.ts` | 5 so'rov | 1 daqiqa |
| `tmaVoiceLimiter` | `tmaRateLimiter.ts` | 10 so'rov | 1 daqiqa |

### Validatsiya

| Middleware | Fayl | Vazifasi |
|---|---|---|
| `validate(schema, source)` | `validate.ts` | Zod schema bo'yicha body/query/params tekshirish |

### Subscription tekshiruvi

| Middleware | Fayl | Vazifasi |
|---|---|---|
| `requireFeature(feature)` | `checkFeature.ts` | Obuna rejasida funksiya mavjudligini tekshirish |
| `requireLimit(field)` | `checkLimit.ts` | Foydalanish limitini tekshirish |

### File upload

| Middleware | Fayl | Vazifasi |
|---|---|---|
| `upload` | `upload.ts` | Rasm/audio yuklash (15MB limit, ruxsat etilgan formatlar) |
| `importUpload` | `upload.ts` | CSV/XLSX import yuklash (10MB limit) |

### Error handling

| Middleware | Fayl | Vazifasi |
|---|---|---|
| `errorHandler` | `errorHandler.ts` | Multer xatolar, SyntaxError, 500 xatolar + Sentry |

---

## ⚙️ Config'lar

| Fayl | Vazifasi |
|---|---|
| `env.ts` | Zod schema orqali muhit o'zgaruvchilarni validatsiya qilish |
| `database.ts` | PostgreSQL Pool (max 20), slow query log (>1s), transaction helper |
| `cors.ts` | CORS sozlamalari (production: FRONTEND_URL) |
| `swagger.ts` | Swagger OpenAPI 3.0 dokumentatsiya (9 tag) |
| `monitoring.ts` | Sentry integratsiyasi (401/403 lar tashlanadi) |

---

## 🛠 Utility'lar

| Fayl | Vazifasi |
|---|---|
| `apiResponse.ts` | Standart JSON javob formatlari: `success()`, `created()`, `error()`, `notFound()`, `unauthorized()`, `forbidden()`, `validationError()` |
| `jwt.ts` | JWT access/refresh token yaratish va tekshirish |
| `hash.ts` | bcryptjs (12 round) parol hashlash va solishtirish |
| `otp.ts` | OTP generatsiya (6 xonali), saqlash, tekshirish |
| `email.ts` | Nodemailer orqali OTP va parolni tiklash email'larini yuborish |
| `sms.ts` | Eskiz.uz SMS provayderi orqali SMS yuborish (bulk support) |
| `logger.ts` | Winston logger (console + file, rotating, 5MB max) |
| `fuzzyMatch.ts` | Fuse.js orqali mijoz nomlarini noaniq qidirish |

---

## 🔄 Xatolik formatlari

Barcha javoblar quyidagi formatda qaytariladi:

```typescript
// Muvaffaqiyatli
{ success: true, message: string, data: any, meta?: any }

// Xatolik
{ success: false, message: string, error?: any }

// Validatsiya xatoligi
{ success: false, message: 'Validatsiya xatoligi', errors: [{ field: string, message: string }] }
```

### HTTP status kodlari

| Kod | Ishlatilishi |
|---|---|
| 200 | Muvaffaqiyatli |
| 201 | Yaratildi |
| 400 | Xato so'rov |
| 401 | Avtorizatsiya talab qilinadi |
| 403 | Ruxsat yo'q |
| 404 | Topilmadi |
| 422 | Validatsiya xatoligi |
| 429 | Limit oshdi |
| 500 | Server xatoligi |

---

## 📦 Tashqi xizmatlar

| Xizmat | Modul | Maqsad |
|---|---|---|
| **Groq Cloud** | AI | Ovoz transkripsiyasi (Whisper), chat/ekstraksiya (Llama 3.3) |
| **Google Gemini** | AI | Rasm tahlili (chek/daftar skanerlash) |
| **Eskiz.uz** | Scheduler | SMS yuborish |
| **Gmail SMTP** | Auth | Email (OTP, parolni tiklash) |
| **Firebase Cloud Messaging** | Notifications | Push bildirishnomalar |
| **Sentry** | Monitoring | Xatolik kuzatish |
| **Payme/Click/Uzum** | Subscription | To'lov provayderlari |
