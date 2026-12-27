# Zaeem Desk — WhatsApp AI Agent

A full-stack personal WhatsApp AI assistant built with React, Vite, Express, Drizzle ORM (PostgreSQL), Baileys (WhatsApp Web), and Google AI Studio (Gemini).

Zaeem Desk connects to WhatsApp via a genuine QR code, replies intelligently in natural English and Roman Urdu, and manages WhatsApp conversations and payment receipts from a clean owner console.

---

## Key Features

- **Genuine WhatsApp QR Connection (`@whiskeysockets/baileys`)**
  - Pair your WhatsApp account directly from the Dashboard or Settings page via live QR code.
  - Supports persistent session state, auto-reconnect, manual message sending, and toggleable AI auto-replies.
- **Google AI Studio (Gemini) Integration**
  - Configure, test, update, or remove your Gemini Studio API key securely from **Settings** (`/settings`) without exposing keys in logs or chat history.
  - Configurable Gemini model selection (default: `gemini-3-flash-preview`, with fallback options `gemini-flash-lite-latest` and `gemini-3.1-flash-lite`).
- **Two WhatsApp AI Behavior Modes**
  - **Full AI Assistant:** Natural conversational AI assistant in English and Roman Urdu with multi-turn conversation memory.
  - **Sales Agent:** Configurable multi-business sales flow, catalog/rules instructions (for any shop, clothing brand, dollar store, or service), plus payment receipt capture & tracking.
- **Website & Online Store Agent Sync**
  - Attach any Shopify, WooCommerce, or business website URL in **Settings** (or paste a `https://` URL in instructions). The scraper crawls pages, structured JSON-LD / catalog products, prices, and policies so the AI acts like that website's official WhatsApp agent.
- **Owner Console Pages**
  - `/` & `/dashboard`: Connection status (`Connected`, `AI Active`), live QR code, stats, and recent conversations.
  - `/conversations` & `/conversations/:id`: Full WhatsApp chat threads and manual reply composer.
  - `/payments`: Payment receipt capture & review.
  - `/settings`: WhatsApp linking, Gemini Studio API key & model settings, assistant mode, custom instructions, and access requests.

---

## Repository Structure

```text
.
├── artifacts/
│   ├── api-server/                 # Express 5 backend + Baileys WhatsApp bot + Gemini agent
│   │   ├── src/
│   │   │   ├── routes/             # API routes (/api/whatsapp/*, etc.)
│   │   │   ├── services/
│   │   │   │   └── whatsapp-bot.ts # Baileys WhatsApp client & Gemini AI reply handler
│   │   │   └── middlewares/        # Auth & owner access middleware
│   │   └── build.mjs               # esbuild bundle script
│   ├── whatsapp-agent/             # React + Vite + Tailwind + Clerk frontend
│   │   └── src/pages/              # Dashboard, Conversations, Payments, Settings
│   └── mockup-sandbox/             # UI sandbox utilities
├── lib/
│   ├── db/                         # PostgreSQL + Drizzle ORM schemas & client
│   ├── api-spec/                   # OpenAPI specification
│   ├── api-zod/                    # Generated Zod validation schemas
│   ├── api-client-react/           # Generated React Query hooks & TypeScript types
│   └── integrations-openai-ai-*    # Shared AI client/react utilities
├── scripts/                        # Workspace helper scripts
├── package.json                    # Monorepo root scripts
├── pnpm-workspace.yaml             # pnpm workspace configuration
└── tsconfig.base.json              # Shared TypeScript configuration
```

---

## Tech Stack

- **Monorepo:** pnpm workspaces, TypeScript 5.9, Node.js
- **Frontend:** React 19, Vite 7, Tailwind CSS, Radix UI, TanStack Query, Wouter, Clerk Auth
- **Backend:** Express 5, `@whiskeysockets/baileys`, `qrcode`, Pino, esbuild
- **Database:** PostgreSQL + Drizzle ORM + Zod (`drizzle-zod`)
- **AI Provider:** Google AI Studio (Gemini OpenAI-compatible endpoint)

---

## Prerequisites

- **Node.js** 20+ (24 recommended)
- **pnpm** 10 (`npm install -g pnpm@10` or `npx pnpm@10`)
- **PostgreSQL** database (`DATABASE_URL`)
- **Clerk** publishable/secret keys (for console authentication)
- **Google AI Studio API Key** (entered in the app UI under `/settings`)

---

## Setup & Local Development

1. **Install dependencies**

   ```bash
   pnpm install
   ```

2. **Configure environment variables**

   ```bash
   DATABASE_URL=postgresql://user:password@localhost:5432/zaeem_desk
   PORT=5000
   BASE_PATH=/
   VITE_CLERK_PUBLISHABLE_KEY=your_clerk_publishable_key
   ```

3. **Push database schema**

   ```bash
   pnpm --filter @workspace/db run push
   ```

4. **Typecheck & Build**

   ```bash
   pnpm run typecheck
   pnpm run build
   ```

5. **Run Backend & Frontend**

   ```bash
   pnpm --filter @workspace/api-server run dev
   PORT=5173 BASE_PATH=/ pnpm --filter @workspace/whatsapp-agent run dev
   ```

---

## Security Notes

- Never commit `.env`, API keys (`AIza...`), or WhatsApp session credentials (`whatsapp-auth/`) to Git.
