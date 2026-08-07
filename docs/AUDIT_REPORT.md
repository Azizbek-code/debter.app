# Debter AI — Professional Security & Code Audit Report (v2)

**Audit Date:** 2026-08-06
**Project:** Debter AI — AI-powered debt tracking for small shops
**Tech Stack:** Node.js/Express/TypeScript, PostgreSQL (Neon), Groq (Whisper STT + Llama), Google Gemini (Vision/OCR), Telegram Bot + Mini App
**Code Base:** 123 TS fayl, 13,688 qator (src), 1,740 qator test (10 suite, 71 test — hammasi ✅)
**Repolar:** `debter.app` (backend), `debter-tma` (TMA), `debter-mobile` (Flutter), `debter-admin` (Next.js)

> Ushbu hisobot **faqat real kod dalillariga** (`fayl:qator`) asoslanadi. Avvalgi v2'gacha bo'lgan versiyadagi noto'g'ri da'volar qayta tekshirilib, tuzatildi (pastda "To'g'rilangan da'volar" bo'limida).

---

## Executive Summary

Debter AI — kichik do'kon va bozor sotuvchilari uchun AI-asosli qarz kuzatish tizimi. Backend clean architecture (controller → service → SQL), 18+ modul, Zod validatsiya, to'liq parameterized SQL bilan qurilgan. **71 testning barchasi o'tadi** (10 suite). Reputation moduli 81% coverage bilan eng yaxshi testlangan qism.

**Eng katta afzalliklar:** Telegram auth (HMAC-SHA256 initData), bcrypt+JWT (refresh rotation bilan), rate limiting (8 ta limiter), SQL injection yo'q, server-side AES-256-GCM encryption, ikki bosqichli AI confirmation flow, TMA offline sync, R2'ga rasmlar.

**Eng muhim topilmalar:**
1. **OTP verify endpoint'larida rate-limit yo'q** — 6 xonali kod brute-force qilish mumkin (auth.routes.ts:31,40).
2. **To'lovlar aniq bir qarzga bog'lanmagan** — bitta mijozda 2+ qarz bo'lsa, `paid_amount` va `debt_status` noto'g'ri hisoblanadi (debts.service.ts:56-70, 276-281).
3. **"E2EE" da'vosi noto'g'ri** — bu server-side at-rest encryption; qolaversa `amount` va `name` plaintext kolonkalarda ham saqlanadi (debts.service.ts:198, customers.service.ts:138), TMA login esa encryption'ni majburan o'chiradi (auth.ts:103-105).
4. **WhatsApp eslatmalar stub** va **Payme/Click/Uzum to'lov integratsiyasi yo'q** (scheduler.ts:93-96, subscription.controller.ts:56).
5. **npm audit: 32 zaiflik (29 moderate, 3 high)** — production dependency'larda.

**Umumiy baho:** **Security 7/10**, **Code Quality 8/10**, **Feature Completeness 85%**, **Production Readiness 80%**. MVP/pilot uchun tayyor, lekin quyidagi P0/P1'larni tuzatish shart.

---

## 1. Kritik Xatolar (P0) — Hoziroq tuzatish shart

| # | Muammo | Dalil (fayl:qator) | Xavf | Tavsiya |
|---|--------|--------------------|------|---------|
| 1 | **OTP verify brute-force mumkin** | `auth.routes.ts:31` `/otp/verify` va `:40` `/phone/otp/verify` ga faqat `generalLimiter` (100/min/IP) qo'llanadi; `otp.ts:44-53` da urinishlar soni cheklanmagan, kod 5 daqiqa davomida yaroqli. 6 xonali = 1 000 000 kombinatsiya. | **HIGH** | `otpLimiter` (3/5min) yoki 5 tagacha urinish + account lockout qo'shish; OTP'ni 3 ta xato urinishdan keyin invalidate qilish. |
| 2 | **AI "o'chirish" buyrug'i barcha qarzlarni o'chiradi** | `ai.service.ts:535-541` `delete_debt` → mijozning **barcha** `type='debt'` tranzaksiyalari o'chadi, lekin to'lovlar qoladi → salbiy balans / bo'sh qolgan payment'lar. | **HIGH** | `debt_id` asosida faqat bitta qarzni o'chirish; payment'larni ham mos ravishda tuzatish yoki `debt_id` bilan bog'lash. |

> **Izoh:** Avvalgi hisobotdagi ".env commit qilingan" P0 da'vosi **tasdiqlanmadi** — `git log --all -- .env` bo'sh, faqat `.env.example` tracked (`.env.example` toza placeholder'lar).

---

## 2. Jiddiy Kamchiliklar (P1) — Tez orada tuzatish

| # | Muammo | Dalil (fayl:qator) | Pitch vs Haqiqat | Tavsiya |
|---|--------|--------------------|------------------|---------|
| 1 | **To'lovlar qarzga bog'lanmagan (data integrity)** | `debts.service.ts:56-70` `paid_amount` subquery mijozning **barcha** payment'larini qo'shadi (`created_at >= t.created_at`); `:125-130` getById ham boshqa qarzlarning payment'larini ko'rsatadi; `:276-281` addPayment faqat `customer_id` yozadi, `debt_id` yo'q. | Qarz statusi noto'g'ri | `transactions.debt_id` kolonkasi + `UNIQUE` cheklov; payment'larni aniq qarzga bog'lash. |
| 2 | **E2EE da'vosi noto'g'ri** | `utils/encryption.ts:17-22` user key = HMAC(master_key, userId) → server hamma narsani dekript qila oladi; `debts.service.ts:198` `amount` plaintext saqlanadi; `customers.service.ts:138` `name` plaintext saqlanadi; `encryption.service.ts:88-93` E2E blob `description`'da, `amount` esa plaintext. | "End-to-end" deyilgan, aslida server-side at-rest | Marketing'da "Server-side encryption" deb yozish; E2E qilinsa amount'ni ham shifrlab, plaintext kolonkalarni olib tashlash. |
| 3 | **TMA login encryption'ni majburan o'chiradi** | `middleware/auth.ts:103-105` har TMA so'rovda `encryption_enabled = false` qilib qo'yiladi | — | TMA client'da encryption qo'llab-quvvatlanmaguncha, foydalanuvchi xabardor qilinishi yoki admin tomonidan o'chirilmasligi. |
| 4 | **WhatsApp eslatmalar — stub** | `scheduler/scheduler.ts:93-96` `logger.warn('WhatsApp channel not yet integrated')` + markReminderFailed | Pitch'da "SMS/WhatsApp/Telegram" | Pitch'da "SMS/Telegram" yoki "WhatsApp — coming soon". |
| 5 | **To'lov provider yo'q** | `subscription.controller.ts:56` `// TODO: Integrate with actual payment providers`; `subscription.service.ts:171-184` `recordPayment` faqat admin/DB tomonidan | Pitch'da "Payme/Click/Uzum" | Pilot oldidan bitta provider (Click) integratsiyasi yoki "Manual payment verification". |
| 6 | **npm audit: 3 high zaiflik** | firebase-admin → @google-cloud/storage → teeny-request/retry-request zanjiri | — | `npm audit fix`; imkoni bo'lmasa firebase-admin'ni oxirgi versiyaga ko'chirish. |
| 7 | **Staff rollari faqat enum, RBAC yo'q** | `auth.schema.ts:8` `role: ['shop_owner','cashier','manager']`, lekin kodda faqat `adminOnly.ts` tekshiriladi; cashier/manager owner bilan bir xil huquq, staff CRUD API yo'q | "Staff roles" da'vosi qisman | Rollar bo'yicha permissiya matritsasi yoki da'voni olib tashlash. |
| 8 | **Swagger `/api/docs` ochiq** | `app.ts:55` hech qanday auth'siz | — | Production'da `NODE_ENV !== 'development'` bo'lsa yopish. |
| 9 | **OTP DB'da plaintext saqlanadi, tozalanmaydi** | `otp.ts:10-28` `otp_codes.code` plaintext; `used=true` bo'lgan yozuvlar cheksiz qoladi | — | Hash'lash yoki kamida kunlik cleanup cron. |

---

## 3. O'rtacha Muammolar (P2) — Kod sifati / texnik qarz

### 3.1 Test Coverage — haqiqiy holat

**Umumiy:** 71 test, 10 suite — **barchasi o'tadi**. Coverage: **27.89% stmts / 28.1% lines** (jest --coverage).

| Modul | Coverage | Holat |
|-------|----------|-------|
| reputation | **81.95%** | ✅ 22 test (15 service + 7 controller) — "22/22" da'vosi **tasdiqlandi** |
| tma | 82.75% | ✅ |
| encryption | 48.14% | ⚠️ |
| ai | 43.94% | ⚠️ |
| middleware | 42.23% | ⚠️ |
| settings | 33.33% | ⚠️ |
| gallery | 31.52% | ⚠️ |
| subscription | 29.23% | ❌ service layer deyarli testlanmagan |
| dashboard | 29.57% | ❌ |
| obligations | 22.8% | ❌ |
| debts | 18.99% | ❌ **moliyaviy yadro testlanmagan** |
| auth | 18.7% | ❌ |
| customers | 15.76% | ❌ |
| import/export | ~19% | ❌ |
| admin | 13.86% | ❌ |
| telegram-bot | 11.2% | ❌ bot.ts 4.56% |

> **Avvalgi hisobotdagi "60-70% coverage" da'vosi noto'g'ri edi.** Haqiqiy raqam: 28%.

### 3.2 Kod sifati

| # | Muammo | Dalil | Tavsiya |
|---|--------|-------|---------|
| 1 | Multi-step operatsiyalarda DB transaction yo'q | `debts.service.ts:157-174` quickCreate (customer+debt), `ai.service.ts:282-314` confirmBatchEntries — oraliq xatoda orphan row qoladi. `transaction` helper mavjud (database.ts:31), lekin deyarli ishlatilmaydi | Kritik flow'larni `BEGIN/COMMIT` ga o'rash |
| 2 | `paid_amount` correlated subquery — per row qayta hisoblanadi | `debts.service.ts:56-58` | LEFT JOIN+LATERAL yoki precomputed `paid_amount` kolonkasi |
| 3 | TMA offline sync `client_id` yubormaydi | `lib/offline.ts:146-160` (debter-tma) — response yo'qolsa duplicate tranzaksiya | Sync so'rovda `client_id` qo'shib, server'da dedup |
| 4 | `api_usage_tracker` / `ai_scan_logs` cheksiz o'sadi | `ai.service.ts:804-816` har chaqiruv INSERT | 90 kunlik retention cron |
| 5 | TMA auth 24h vs 1h farqi | `auth.ts:85` 86400s, `telegramWebApp.ts:65` 3600s | Yagona konstanta |
| 6 | Upload'da magic-bytes tekshiruvi yo'q | `upload.ts:40-50` faqat MIME+extension allowlist (bu yaxshi), lekin `file-type` bilan haqiqiy content tekshirilmaydi | `file-type` qo'shish |
| 7 | AI chat ma'lumotlarni uchinchi tomon LLM'ga yuboradi | `ai.service.ts:385-400` mijoz nomlari va summalar Groq/Gemini'ga jo'natiladi | DPIA/ro'yxatga olish; shifrlangan foydalanuvchilar uchun xabardorlik |

---

## 4. Kuchli Tomonlar — Real Ishlab Turgan Yaxshi Qurilgan Qismlar

✅ **Auth:** bcrypt + JWT (access 15m / refresh 7d), refresh rotation + DB'da saqlash va logout/parol o'zgarishida invalidatsiya (`auth.service.ts:70-94,303-317`). Telegram initData HMAC-SHA256 validatsiyasi ikki joyda ham to'g'ri (`auth.ts:45-132`, `telegramWebApp.ts:8-92`). Admin roll registratsiya/updatelardan himoyalangan (`auth.schema.ts:8` — `admin` enum'da yo'q).

✅ **Input validation & SQL xavfsizligi:** Barcha query'lar parameterized (`$1, $2...`); har joyda Zod schema + `validate` middleware. SQL injection topilmadi.

✅ **Rate limiting:** general(100/min), auth(10/15min), otp(3/5min), ai(60/h), migration(10/h), tma(30/min), tma-sync(5/min), tma-voice(10/min) — 8 ta limiter.

✅ **AI confirmation flow:** Destruktiv amallar (`clear/delete qarz`) ikki bosqichli tasdiqlash bilan (`ai.service.ts:316-409`, `pending_ai_actions`), `stripPendingActionTags` tag-parse himoyasi.

✅ **Encryption (at-rest):** AES-256-GCM, per-user derived key (HMAC-SHA256), 12-byte IV + 16-byte auth tag (`encryption.ts`). GCM integrity'dan foydalaniladi.

✅ **Reputation:** consent-based (`reputation.service.ts`), 2+ do'kon talabi, versiyalangan formula, dispute filtri — 81% coverage, 22/22 test ✅.

✅ **Error handling:** `errorHandler.ts` 500 → generic "Ichki server xatoligi", stack trace lekeydi yo'q; Sentry faqat 500'larga.

✅ **Monitoring:** Winston logger, slow query (>1s) warning (`database.ts:20-23`), graceful shutdown (SIGTERM/SIGINT).

✅ **Migrations & indexlar:** 15 migration, composite indexlar hot query'lar uchun (`014_performance_indexes.sql`).

✅ **File upload:** MIME + extension allowlist, 15MB limit, random filename (`upload.ts`).

✅ **Secrets hygiene:** `.env` gitda yo'q; `.env.example` placeholder (haqiqiy key yo'q); `env.ts` zod orqali required secret'lar validatsiyasi (JWT min 32, ENCRYPTION_MASTER_KEY 64-hex).

✅ **Infra:** R2 rasmlar uchun faol ishlatiladi (presigned URL + delete, `gallery.service.ts`). FCM push optional/conditional init (fail-safe).

✅ **TMA offline sync:** IndexedDB queue + online'ga qaytganda sync (`lib/offline.ts`).

✅ **`console.*`:** faqat 4 ta joyda (seed-admin, env, monitoring) — avvalgi "395 ta" da'vosi **noto'g'ri edi**.

---

## 5. Feature Status — Pitch Deck vs Haqiqat

| Feature | Pitch | Haqiqat | Status | Izoh (dalil) |
|---------|-------|---------|--------|--------------|
| Ovozli kiritish (Whisper STT) | ✅ | ✅ Ishlaydi | ✅ **To'liq** | `ai.service.ts:76-94`, Gemini 1.5 Flash |
| Chek skanerlash (OCR) | ✅ | ✅ Ishlaydi | ✅ **To'liq** | `ai.service.ts:200-223` |
| Daftar migratsiyasi (OCR) | ✅ | ✅ Ishlaydi | ⚠️ **5/oy limit** | `ai.service.ts:225-280` |
| AI Chat (streaming) | ✅ | ✅ Ishlaydi | ✅ **To'liq** | `ai.service.ts:316-409` |
| Telegram Bot | ✅ | ✅ Ishlaydi | ✅ **To'liq** | webhook + voice + inline |
| Telegram Mini App | ✅ | ✅ Ishlaydi | ✅ **To'liq** | HMAC auth, offline sync |
| SMS eslatmalar (Eskiz.uz) | ✅ | ✅ Ishlaydi | ✅ **To'liq** | `sms.ts` real fetch; `scheduler.ts:127-144` |
| **WhatsApp eslatmalar** | ⚠️ E'lon qilingan | ❌ Yo'q | ❌ **Stub** | `scheduler.ts:93-96` |
| **E2EE shifrlash** | ⚠️ "End-to-end" | ❌ Server-side | ❌ **Noto'g'ri da'vo** | `encryption.ts:17-22`; amount/name plaintext qoladi |
| **Payme/Click/Uzum to'lovlari** | ⚠️ E'lon qilingan | ❌ Yo'q | ❌ **TODO** | `subscription.controller.ts:56` |
| Cross-shop reputation | ✅ | ✅ Ishlaydi | ✅ **To'liq** | 22/22 test pass |
| Qarzdorlar portali | ✅ | ✅ Ishlaydi | ✅ **To'liq** | token auth, dispute, payment proof |
| Nasiya/installments | ✅ | ✅ Ishlaydi | ✅ **To'liq** | modul mavjud |
| CSV/Excel import/export | ✅ | ✅ Ishlaydi | ✅ **To'liq** | import/export modullari |
| **Multi-currency (UZS/USD)** | ⚠️ E'lon qilingan | ⚠️ Flag-only | ⚠️ **Qisman** | `settings.schema.ts:9` — faqat ko'rsatish, konvertatsiya yo'q |
| **Staff rollari** | ⚠️ E'lon qilingan | ⚠️ Enum-only | ⚠️ **Qisman** | RBAC yo'q, CRUD yo'q |
| Push notifications (FCM) | ✅ | ⚠️ Conditional | ⚠️ **Partial** | kredensial bo'lmasa silent o'chadi |
| R2 rasmlar/gallery | ✅ | ✅ Ishlaydi | ✅ **To'liq** | presigned upload URL |

---

## 6. Keyingi 2 Haftalik Tavsiya

### Hafta 1 — Security & Data Integrity (5 kun)
1. **OTP verify'ga rate-limit + lockout** — `auth.routes.ts` — **0.5 kun**
2. **`debt_id` bilan payment bog'lash + migratsiya** — `debts` — **2 kun** (pitch'da moliyaviy yadro)
3. **AI delete_debt fix** — `ai.service.ts:535-541` — **0.5 kun**
4. **Pitch deck tuzatish:** E2EE → "server-side encryption", WhatsApp → "coming soon", Payme/Click → "manual verification" — **0.5 kun**
5. **npm audit 3 high zaiflik** — firebase-admin yangilash — **0.5 kun**
6. **Swagger `/api/docs` yopish** (production) — **0.5 kun**

### Hafta 2 — Test Coverage & Texnik qarz (5 kun)
1. **Debts + Customers unit testlar** (eng muhim — moliyaviy yadro, ~19% → 70%) — **2 kun**
2. **Subscription service layer testlar** (29% → 70%) — **1 kun**
3. **Telegram-bot critical flow testlar** (bot.ts 4.56%) — **1 kun**
4. **DB transaction wrapper** quickCreate / confirmBatchEntries — **0.5 kun**
5. **TMA offline sync `client_id` dedup** — **0.5 kun**

---

## 7. Final Verdict

**✅ Ijobiy:**
- Loyiha toza arxitektura bilan, amaliyotda ishlaydigan AI + TMA + bot ekotizimi bilan qurilgan
- Auth/security asoslari mustahkam (SQL injection yo'q, JWT rotation, HMAC Telegram, rate limiting)
- Reputation (22 test) va TMA (82.75%) eng yaxshi testlangan
- Avvalgi hisobotdagi xato da'volar (`.env` commit, 395 console, 60-70% coverage, R2 ishlatilmagan, 22/22 yo'q) **kod bilan rad etildi**

**⚠️ Gap'lar (pilot oldidan):**
- OTP brute-force himoyasi
- Payment→debt bog'lanish (bitta mijoz, ko'p qarz holatida noto'g'ri status)
- Pitch'da noto'g'ri da'volar (E2EE, WhatsApp, to'lov provider)
- 3 ta high dependency zaiflik

**Final Rating:**
- **Security:** 7/10 (P0/P1 tuzatilgach 8.5/10)
- **Code Quality:** 8/10
- **Feature Completeness:** 85%
- **Production Readiness:** 80% (pilot uchun tayyor, 2 haftalik hotfix'dan keyin)

---

**Audit yakunlandi.** Barcha xulosalar `fayl:qator` dalillari bilan tasdiqlangan.
