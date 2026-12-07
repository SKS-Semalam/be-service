# GO Saudagar — Back-End API Service (`be_services`)

Layanan Back-End untuk sistem bot WhatsApp ekstraksi barang & dasbor admin UMKM **GO Saudagar** (Tim A26-CS043, Capstone Asah 2026).

## Tech Stack
- **Runtime & Framework**: Node.js + Express.js v5
- **ORM & Database**: Prisma v6 (`@prisma/client@^6`) + PostgreSQL (Supabase)
- **Validasi Skema**: Zod (`B23`)
- **Keamanan**: `helmet`, `cors`, `express-rate-limit`, JWT (`jsonwebtoken`), `bcryptjs`, HMAC SHA-256 (`X-Hub-Signature-256`)
- **Ekspor Manifes**: `exceljs` (`.xlsx` & `.csv` UTF-8 BOM)
- **Dokumentasi API**: Swagger UI (`/api-docs`)
- **Pengujian**: Vitest + Supertest

## Struktur Folder
```text
src/
├── config/         # Konfigurasi env & singleton PrismaClient v6
├── docs/           # Spesifikasi OpenAPI 3.0 untuk Swagger UI
├── middlewares/    # Auth JWT, HMAC webhook, rate limiter, request_id, error handler
├── routes/         # Endpoint /api/v1/*, /api/*, dan /webhook/whatsapp
├── services/       # Logika bisnis (auth, items, export, ai.service, whatsapp.service)
├── utils/          # Typed AppError, normalisasi/masking nomor E.164, retry backoff
├── validators/     # Skema validasi Zod (strict mode)
├── app.js          # Express app factory
└── server.js       # Entry point HTTP server
prisma/
├── schema.prisma   # Skema Prisma v6 (Supabase PostgreSQL)
└── seed.js         # Seed admin awal (ADMIN_USERNAME & ADMIN_PASSWORD dari env)
tests/
├── unit/           # Unit test utilitas & mock AI
└── integration/    # Integration & contract test (API_CONTRACT.md)
```

## Setup & Menjalankan Secara Lokal

1. **Salin konfigurasi environment**:
   ```bash
   cp .env.example .env
   ```
   Isi `DATABASE_URL` (Supabase Transaction Pooler port `6543` dengan `?pgbouncer=true`) dan `DIRECT_URL` (Supabase Direct port `5432`), `JWT_SECRET`, `INTERNAL_API_KEY`, serta kredensial Meta WhatsApp Cloud API. Untuk pengembangan tanpa FastAPI aktif, set `AI_MOCK_MODE=true`.

2. **Install dependensi & generate Prisma Client**:
   ```bash
   npm install
   npm run prisma:generate
   ```

3. **Sinkronisasi skema ke Supabase & seed admin**:
   ```bash
   npm run prisma:push
   npm run prisma:seed
   ```

4. **Jalankan server**:
   ```bash
   npm run dev
   ```
   - API v1: `http://localhost:3000/api/v1` (alias `/api` juga tersedia sesuai `API_CONTRACT.md` v1.2)
   - Swagger UI: `http://localhost:3000/api-docs`
   - Webhook WhatsApp: `http://localhost:3000/webhook/whatsapp`

## Pengujian
```bash
npm test
```
