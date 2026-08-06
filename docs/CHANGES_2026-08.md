# Debter — 2026-08-06 O'zgarishlar va Optimizatsiya

> **Loyiha:** Debter — qarz kuzatish tizimi (Backend: `debter.app`, Frontend: `debter-tma`)
> **Sana:** 2026-08-06

Ushbu hujjatda 2026-08-06 sessiyada qilingan barcha ishlar bayoni:

1. **Backend optimizatsiyasi** (server yuklamasini kamaytirish)
2. **Home sahifa qarz xatosi** (umumiy qarz kamaymayotgan bug)
3. **Yangi funksiya — "Mening majburiyatlarim"** (majburiy oylik qarzlar)
4. **Turli tozalashlar**

---

## 1. Backend optimizatsiyasi (server yuklamasini kamaytirish)

Maqsad: to'lanadigan/tezkor tashqi (LLM) va DB so'rovlarini kamaytirish, xatoliklarga chidamlilikni oshirish. Hech qanday funksiya regressiya qilmadi — barcha testlar yashil.

### 1.1. `resolveDebtor` — LLM chaqiruvsiz (ENG MUHIM)

- **Fayl:** `src/modules/ai/ai.service.ts` (L384+)
- **Nima edi:** Qarz yopish/o'chirish so'rovida mijoz ismini aniqlash uchun har safar **Groq LLM** chaqirilardi (qo'shimcha to'lov + kechikish).
- **Nima bo'ldi:** Ism aniqlash endi **deterministik token matchni** bilan bajariladi:
  1. Mijoz nomi tokenlari xabar ichida to'liq uchrasa → mos (skor ≥ 0.5).
  2. Aks holda xabardagi har bir so'z uchun `findBestMatch` (fuzzy) → ishonch > 0.6 bo'lsa qabul qilinadi (masalan "Qodir" → "Qodirov").
- **Natija:** Har bir "qarzni yop/o'chir" so'rovi uchun 1 ta pullik LLM chaqiruv tejaldi (qo'shimcha DB so'rovi ham yo'q).

### 1.2. Vaqtinchalik fayllarni tozalash (`try/finally`)

- **Fayllar:** `ai.service.ts` (voice/receipt/ledger), `telegram-bot/bot.ts` (voice), `import/import.controller.ts`
- **Nima edi:** Ovoz/rasm/CSV fayllar AI ishlovidan keyin `fs.unlink` bilan o'chirilardi, lekin AI xato bersa fayl serverda qolib ketardi (diskdagi chiqindi).
- **Nima bo'ldi:** Barcha tozalash `try/finally` ichiga olindi — xato bo'lsa ham fayl albatta o'chiriladi.

### 1.3. `chatCompletionStream` — timeout

- **Fayl:** `src/modules/ai/groq.client.ts`
- **Nima edi:** Streaming chat oqimi (stream) yaratishda timeout yo'q edi — Groq javob bermasa so'rov bitmas osilib qolardi.
- **Nima bo'ldi:** Stream yaratilishi 30s timeout bilan o'raldi (boshqa AI chaqiruvlar kabi).

### 1.4. Konsol debug loglarini olib tashlash

- **Fayl:** `src/modules/customers/customers.service.ts` — `update()` ichida 4 ta `console.log` (SQL, values, to'liq mijoz qatori) olib tashlandi.
- **Fayl:** `src/modules/debtor-portal/debtor.controller.ts` — `sendPortalLink` ichidagi 6 ta debug log olib tashlandi. Ular **shaxsiy kirish tokeni (portalLink)** va **mijoz telefon raqamlarini** server loglariga yozardi (xavfsizlik xavfi).

### 1.5. Installments route xatosi (buzilgan funksiya)

- **Fayl:** `src/modules/installments/installments.routes.ts`
- **Nima edi:** `GET /:id` route `GET /templates/list` dan oldin ro'yxatdan o'tganligi sababli `templates/list` har doim 404 qaytarardi (route soyasi / shadowing).
- **Nima bo'ldi:** Template route'lar `/:id` dan oldinga ko'chirildi — `GET /templates/list` endi ishlaydi.

### 1.6. Dashboard `DATE()` filtrlari — indeksga mos

- **Fayl:** `src/modules/dashboard/dashboard.service.ts`
- **Nima edi:** `DATE(created_at) = CURRENT_DATE` — funksiya ustidagi filtr indeksni ishlatmaydi, butun skan bo'lardi.
- **Nima bo'ldi:** `created_at >= CURRENT_DATE AND created_at < CURRENT_DATE + INTERVAL '1 day'` oralig'iga almashtirildi — indeks ishlaydi.

### 1.7. Yangi kompozit indekslar — migratsiya `014_performance_indexes.sql`

Yuqori chastotali so'rovlar (dashboard agregatlari, qarzlar ro'yxati korrelyatsiyalangan subquery'lari, AI chat konteksti, eslatmalar soni) uchun indekslar:

| Indeks | Jadv |
|---|---|
| `idx_transactions_owner_type_created` | `transactions(owner_id, type, created_at)` |
| `idx_transactions_customer_owner_type_created` | `transactions(customer_id, owner_id, type, created_at)` |
| `idx_customers_owner_deleted` | `customers(owner_id, deleted_at)` |
| `idx_reminders_owner_status` | `reminders(owner_id, status)` |
| `idx_api_usage_owner_service` | `api_usage_tracker(owner_id, service)` |

### 1.8. Qilinmagan / kechiktirilgan (sabablari bilan)

| G'oya | Nega qilinmadi |
|---|---|
| Chat kontekstini kesh qilish | Qisqa vaqt ichida AI eski balansni aytib qolishi mumkin (stale ma'lumot) |
| `generateReminderText` → shablonga almashtirish | Testlar LLM kontraktini tekshiradi; chiqish matni xarakterini o'zgartiradi (mahsulot qarori) |
| Qarzlar ro'yxati / overdue subquery qayta yozish | Xuddi shu natijani indekslar bilan erishiladi; qayta yozish xavfliroq |

---

## 2. Home sahifa umumiy qarz xatosi (bug fix)

- **Fayl:** `debter-tma/src/pages/HomePage.tsx` (asosiy balans kartasi)
- **Nima edi:** "Umumiy qarz holati" kartasi `total_debt` (yalpi — barcha qarz tranzaksiyalar yig'indisi) ko'rsatardi. Bu qiymat **to'lov qilinganda ham kamaymaydi** — masalan 100 so'm qarz + 30 so'm to'lov = hali 100 so'm ko'rinardi.
- **Nima bo'ldi:** Endi **`outstanding_debt`** (sof qoldiq = qarz − to'lov) ko'rsatiladi. Backend bu qiymatni allaqachon qaytarardi, muammo frontendda edi.
- **Formul:** `outstanding_debt ?? total_debt - total_paid`

---

## 3. Yangi funksiya: "Mening majburiyatlarim" (o'z qarzlaringiz)

Foydalanuvchi o'z shaxsiy majburiy to'lovlarini (ijara, kommunal, obunalar, shaxsiy qarzlar) kuzata oladi. Mijoz qarzlaridan **alohida bo'lim**.

### 3.1. Foydalanuvchi qarori (so'ralgan)

- Alohida bo'lim (mijoz qarzlari bilan aralashmaydi)
- Har oy takrorlanadigan
- Oy bo'yicha "to'langan/to'lanmagan" kuzatuvi (har oy avtomatik yangilanadi)

### 3.2. DB migratsiya — `015_obligations.sql`

```sql
CREATE TABLE obligations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0),
  category TEXT,
  due_day SMALLINT NOT NULL DEFAULT 1 CHECK (due_day BETWEEN 1 AND 28),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE obligation_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  owner_id UUID NOT NULL,
  obligation_id UUID NOT NULL REFERENCES obligations(id) ON DELETE CASCADE,
  period TEXT NOT NULL,                -- "YYYY-MM" (Toshkent vaqti bo'yicha)
  amount BIGINT NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (obligation_id, period)       -- har oy uchun bitta to'lov
);
```

`period` oy kaliti (`2026-08`) — Toshkent vaqti (`Asia/Tashkent`) bo'yicha hisoblanadi. To'lov kiritilgach oy almashsa, status avtomatik "to'lanmagan"ga qaytadi.

### 3.3. Yangi modul: `/api/obligations`

- **Fayllar:** `src/modules/obligations/{obligations.service,controller,routes,schema}.ts`
- **Route** (barchasi `authenticate` bilan):

| Method | Route | Vazifa |
|---|---|---|
| GET | `/api/obligations` | Faol majburiyatlar + joriy oy to'lov statusi |
| GET | `/api/obligations/summary` | Oy xulosasi (umumiy / to'langan / qolgan) |
| POST | `/api/obligations` | Yangi majburiyat |
| PUT | `/api/obligations/:id` | Tahrirlash |
| POST | `/api/obligations/:id/toggle` | Faol/faolsiz |
| POST | `/api/obligations/:id/pay` | Joriy oyni "to'landi" qilish (idempotent) |
| POST | `/api/obligations/:id/unpay` | Joriy oy to'lovini bekor qilish |
| DELETE | `/api/obligations/:id` | O'chirish |

- **Kirish sxemasi:** `name` (string), `amount` (musbat son), `category` (ixtiyoriy), `due_day` (1–28, default 1).
- **Xavfsizlik:** barcha so'rovlar `owner_id` bilan cheklangan; `BIGINT` qiymatlar `parseInt` orqali string→son qilib qaytariladi (NUMERIC string bug'idan xoli).

### 3.4. Dashboard xulosasi

- **Fayl:** `src/modules/dashboard/dashboard.service.ts` (`getTmaDashboard`)
- Endi qo'shimcha qaytaradi: `obligation_month_total`, `obligation_month_paid`, `obligation_month_remaining`.
- Agar `obligations` jadvali hali yo'q bo'lsa (xavfsizlik uchun) `try/catch` — barchasi 0 qaytaradi.

### 3.5. Frontend

- **API klient:** `debter-tma/src/lib/api.ts` — `Obligation`, `ObligationSummary` tiplar + 8 ta method; `DashboardData` ga 3 ta yangi maydon.
- **Yangi sahifa:** `debter-tma/src/pages/ObligationsPage.tsx` — `/obligations`
  - Oy xulosasi kartasi (Umumiy / To'langan / Qolgan)
  - Qo'shish/tahrirlash formasi (nomi, oylik summa, kategoriya, to'lov kuni)
  - Har bir majburiyat uchun "To'landi / Bekor qilish", tahrirlash, faollashtirish, o'chirish
  - Bo'sh holatda "Birinchi majburiyat" yo'l-yo'riq ekrani
- **Routing:** `debter-tma/src/App.tsx` — `/obligations` route qo'shildi.
- **Menyu:** `NavigationDrawer.tsx` — "Majburiyatlarim" bo'limi qo'shildi.
- **Home sahifa:** "Joriy oy majburiyatlari" bloki (qolgan summa + to'langan) — bosilganda `/obligations` sahifasiga o'tadi. Faqat majburiyatlar mavjud bo'lsa ko'rsatiladi.
- **i18n:** uz/ru — 39+2+4 yangi kalit qo'shildi, **parity 411/411** saqlanadi.

---

## 4. Turli tozalashlar

- **`debter-tma/src/components/NavigationDrawer.tsx`** — burger menyudagi "Debter v2.1.0" versiya yozuvi olib tashlandi.

---

## 5. Deploy va tekshiruv

- **Backend:** `npm run build` (tsc) ✅, `npm test` — 10 suite, **71/71 test** ✅
- **Frontend:** `npm run build` (tsc + vite) ✅
- **Migrations:** deploy jarayoni (`deploy.sh` / Dockerfile) `npm run migrate` orqali avtomatik `014` va `015` ni qo'llaydi.
- **Eslatma:** Majburiyatlar uchun to'lov oyi Toshkent vaqti bo'yicha hisoblanadi — server soat zonasi UTC bo'lsa ham to'g'ri ishlaydi.
