---
name: project-debter-overview
description: Debter AI is a debt management system for Uzbek micro-entrepreneurs (bozor sotuvchilari) with voice AI, QR, Telegram integration
metadata:
  type: project
---

Debter AI — mikro-tadbirkorlar (bozor sotuvchilari) uchun qarz boshqaruvi tizimi.

Stack: Node.js/Express/TypeScript backend + PostgreSQL, Flutter mobile app, Next.js admin panel.
Adding: Telegram Mini App (TMA) frontend with React/Vite/Tailwind.

Key features: voice-to-ledger (Groq transcription + AI extraction), QR-based customer lookup, AI chat, receipt/ledger scanning, reminders (WhatsApp/Telegram/SMS), debtor portal.

**Why:** Targeting Uzbek market vendors who track debts in paper notebooks — moving them to digital with minimal friction (voice input, Telegram-native UX).

**How to apply:** UI must be maximally simple (Uzbek language, big buttons, voice-first). Security is critical for financial data — E2EE being added. Offline-first for unreliable connectivity in bazaars.
