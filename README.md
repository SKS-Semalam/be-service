# GO Saudagar — Back-End API Service (`be_services`)

Layanan Back-End REST API untuk sistem ekstraksi barang kiriman berbasis WhatsApp + AI/ML, manajemen order & barang, dasbor admin UMKM, serta ekspor manifes kepabeanan Korea Selatan **GO Saudagar** (Tim A26-CS043, Capstone Asah 2026).

---

## Arsitektur & Alur Sistem

```text
User WhatsApp ──► Meta WhatsApp Cloud API ──► FastAPI AI/ML (session & filtering)
                                                     │
                                                     │ X-Internal-Key
                                                     ▼
Admin Dashboard (JWT Bearer) ──────────────► Express.js BE (`be_services`) ──► Supabase PostgreSQL (Prisma v6)
                                                     │
                                                     └──► GET /api/v1/export (.xlsx / .csv Manifes Bea Cukai)
```

1. **Integrasi FastAPI AI/ML (`X-Internal-Key`)**: FastAPI menyimpan sesi chat user dan melakukan filtering/ekstraksi pesan, lalu mengirimkan order beserta item secara atomik ke `POST /api/v1/orders` atau menambahkan item ke `POST /api/v1/orders/:id/items` dan `POST /api/v1/items`.
2. **Orkestrasi Webhook Langsung (`/webhook/whatsapp`)**: Tetap tersedia untuk verifikasi Meta (`GET`) dan penerimaan pesan idempoten berdasarkan `wamid` (`POST`).
3. **Dasbor Admin (`Bearer JWT`)**: Admin meninjau item `pending`, melakukan edit parsial (`PUT`/`PATCH`), menyetujui item (`POST /items/:id/approve` dengan konfirmasi eksplisit untuk item `high` risk), mengelola metadata order bea cukai, dan mengekspor manifes (`GET /api/v1/export`).

---

## Tech Stack
- **Runtime & Framework**: Node.js + Express.js v5
- **ORM & Database**: Prisma v6 (`@prisma/client@^6`) + PostgreSQL (Supabase Transaction Pooler `6543` & Direct `5432`) dengan *startup warm-up* dan *transient read retry*
- **Validasi Skema**: Zod v4 (`strict` mode)
- **Keamanan**: `helmet`, `cors`, `express-rate-limit`, JWT (`jsonwebtoken`), `bcryptjs` (*constant-time*), `X-Internal-Key` & HMAC SHA-256 (`crypto.timingSafeEqual`), sanitasi `X-Request-Id` dan *CSV formula injection*
- **Ekspor Manifes**: `exceljs` (`.xlsx` 3 sheet format Korea Customs & `.csv` UTF-8 BOM)
- **Dokumentasi API**: Swagger UI (`/api-docs`, OpenAPI 3.0.3)
- **Pengujian**: Vitest + Supertest

---

## Struktur Folder
```text
src/
├── config/
│   ├── env.js                 # Konfigurasi & validasi environment variables
│   └── prisma.js              # Singleton PrismaClient v6, startup warm-up, transient read retry
├── docs/
│   └── swagger.js             # Spesifikasi OpenAPI 3.0.3 untuk Swagger UI (/api-docs)
├── middlewares/
│   ├── auth.js                # Verifikasi Admin JWT (Authorization: Bearer)
│   ├── internalAuth.js        # Verifikasi X-Internal-Key (timing-safe) & dual-auth middleware
│   ├── webhookAuth.js         # Verifikasi Meta HMAC SHA-256 & optional WAHA webhook secret/HMAC
│   ├── rateLimiter.js         # Rate limiting login (5/menit) & API (100/menit)
│   ├── requestId.js           # Sanitasi & injeksi X-Request-Id (UUID v4)
│   └── errorHandler.js        # Error handler global (Zod, AppError, Prisma P2002/P2003/P2025/503)
├── routes/
│   ├── health.routes.js       # GET /api/v1/health
│   ├── auth.routes.js         # POST /api/v1/auth/login
│   ├── orders.routes.js       # CRUD & penambahan item order (/api/v1/orders/*)
│   ├── items.routes.js        # CRUD & approval barang (/api/v1/items/*)
│   ├── export.routes.js       # Ekspor manifes bea cukai (/api/v1/export)
│   └── webhook.routes.js      # Meta WhatsApp & WAHA webhook (/webhook/whatsapp, /webhook/waha)
├── services/
│   ├── auth.service.js        # Autentikasi admin & penerbitan JWT
│   ├── orders.service.js      # Transaksi order + nested items, idempotency, sync itemSummary
│   ├── items.service.js       # Manajemen item, risk scoring, approval, soft delete
│   ├── export.service.js      # Generator .xlsx (134+ kolom A–ED) & .csv manifes bea cukai
│   ├── ai.service.js          # Client FastAPI (/chat, /predict-risk, /health) & AI_MOCK_MODE
│   └── whatsapp.service.js    # Persistensi pesan idempoten & orkestrasi balasan WhatsApp
├── utils/
│   ├── errors.js              # Kelas AppError terstruktur (400–503)
│   ├── phone.js               # Normalisasi E.164 & masking nomor telepon untuk log
│   └── retry.js               # Utilitas retry dengan backoff
├── validators/
│   ├── auth.validator.js      # Validasi payload login
│   ├── orders.validator.js    # Validasi create/update order & batch items
│   ├── items.validator.js     # Validasi create/partial-update/query/approve item
│   └── export.validator.js    # Validasi format, template, order_id, & kalender from/to
├── app.js                     # Express app factory (/api/v1 dan alias /api)
└── server.js                  # Entry point HTTP server + graceful shutdown
prisma/
├── migrations/                # Riwayat migrasi SQL resmi (init, customs fields, normalisasi 3NF)
├── schema.prisma              # Skema 9 tabel ternormalisasi (AdminUser, Session, ChatMessage, Order, OrderShipper, OrderConsignee, OrderCustomsMetadata, Item, AiInferenceLog)
└── seed.js                    # Seed admin awal (ADMIN_USERNAME & ADMIN_PASSWORD dari env)
tests/
├── unit/                      # Unit test utilitas, retry DB, mock AI, & export bea cukai
└── integration/               # Integration & contract test seluruh endpoint
```

---

## Autentikasi & Keamanan

| Metode | Header | Digunakan Oleh | Cakupan Akses |
|---|---|---|---|
| **Admin JWT** | `Authorization: Bearer <jwt>` | Dasbor Admin | Semua endpoint `/orders`, `/items`, dan **eksklusif** untuk `DELETE /items/:id`, `POST /items/:id/approve`, serta `GET /export`. |
| **Internal API Key** | `X-Internal-Key: <INTERNAL_API_KEY>` | FastAPI AI/ML | Endpoint ingestion & baca/ubah: `/orders/*` dan `GET/POST/PUT/PATCH /items`. Ditolak (`401`) pada endpoint admin-only (`approve`, `delete`, `export`). |
| **Meta Webhook HMAC** | `X-Hub-Signature-256: sha256=<hex>` | Meta WhatsApp Cloud API | Khusus `POST /webhook/whatsapp` (diverifikasi terhadap `rawBody`). |

- **Rate Limit**: `POST /auth/login` dibatasi **5 request/menit/IP**; seluruh endpoint `/orders`, `/items`, dan `/export` dibatasi **100 request/menit/IP**.
- **Prefix API**: Seluruh endpoint REST tersedia di `/api/v1/*` dan juga memiliki alias `/api/*` sesuai `API_CONTRACT.md` v1.2.

---

## Dokumentasi Endpoint API

### 1. Health & Dokumentasi

| Method | Endpoint | Auth | Fungsi |
|---|---|---|---|
| `GET` | `/api-docs` | Publik | Menampilkan Swagger UI interaktif (OpenAPI 3.0.3) untuk mencoba seluruh endpoint. |
| `GET` | `/api/v1/health` | Publik | Memeriksa status Express, koneksi database (`SELECT 1`), dan kesehatan FastAPI AI (`/health`). Gunakan `?ping=true` untuk *keep-alive* tanpa query DB. |

---

### 2. Authentication

| Method | Endpoint | Auth | Fungsi |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Publik (rate limit 5/mnt) | Autentikasi admin menggunakan `{ "username", "password" }`. Mengembalikan `{ access_token, token_type: "Bearer", expires_in, user }`. |

---

### 3. Orders (Pengiriman & Metadata Bea Cukai)

> **Status Order:** `open` *(default, masih bisa ditambah barang)* atau `closed` *(ditutup, tidak bisa ditambah barang lagi)*.

| Method | Endpoint | Auth | Fungsi |
|---|---|---|---|
| `GET` | `/api/v1/orders` | JWT / `X-Internal-Key` | Mengambil daftar order beserta item aktif dan ringkasan (`total_quantity`, `total_declared_value`, `total_item_count`). Mendukung query: `status` (`open\|closed`), `external_session_id`, `q` (cari `hawb`, `package_ref`, `shipper_name`, `consignee_name`, `item_summary`), `page`, `limit` (maks `100`). |
| `GET` | `/api/v1/orders/:id` | JWT / `X-Internal-Key` | Mengambil detail 1 order (berdasarkan UUID) beserta `items` terurut (`item_position ASC`), `chat_messages[]` terstruktur, `chat_message_count`, dan ringkasan `raw_whatsapp_message`. |
| `POST` | `/api/v1/orders` | JWT / `X-Internal-Key` | Membuat order baru beserta relasi ternormalisasi (`order_shippers`, `order_consignees`, `order_customs_metadata`), `items[]`, dan opsional pesan verifikasi (`chat_messages[]` / `raw_whatsapp_message`) secara **atomik** dalam satu transaksi. Mendukung `idempotency_key` (`201 Created` / `200 OK`), opsional `customer_phone` (upsert `Session` E.164), serta otomatis mengisi `item_summary`. |
| `PATCH` / `PUT` | `/api/v1/orders/:id` | JWT / `X-Internal-Key` | Pembaruan **parsial** metadata pengiriman/bea cukai & `status` (`open\|closed`) serta opsional menambah `chat_messages`. **Semua field opsional** (minimal 1 field terisi; `idempotency_key` *immutable*). Nilai `currency`, `ecommerce_type`, dan `pccc` otomatis dinormalisasi ke huruf kapital. |
| `POST` | `/api/v1/orders/:id/items` | JWT / `X-Internal-Key` | Menambahkan 1 item (objek tunggal) atau beberapa item (`{ "items": [...] }`) beserta opsional `chat_messages` / `raw_whatsapp_message` ke order berstatus `open`. Menolak dengan `409 INVALID_STATUS_TRANSITION` jika order sudah `closed`. Otomatis mengatur `item_position` dan menyinkronkan ulang `order.item_summary`. |
| `GET` | `/api/v1/orders/:id/messages` | JWT / `X-Internal-Key` | Mengambil daftar pesan chat WhatsApp terstruktur (`chat_messages[]`: `direction`, `sender_role`, `message_type`, `text`, `wamid`, `intent`, `metadata`, `sent_at`) serta `raw_whatsapp_message` milik order untuk verifikasi admin. |
| `POST` | `/api/v1/orders/:id/messages` | JWT / `X-Internal-Key` | Menambahkan pesan verifikasi WhatsApp terstruktur (`chat_messages[]` atau `raw_whatsapp_message` atau 1 objek pesan) ke order yang sudah ada. |

**Contoh `POST /api/v1/orders` (dari FastAPI AI/ML):**
```json
{
  "external_session_id": "fastapi-sess-001",
  "idempotency_key": "idem-20261210-001",
  "package_ref": "SDR 1",
  "gross_weight_kg": 2.5,
  "currency": "USD",
  "shipper_name": "OVAN",
  "shipper_address": "PATI",
  "consignee_name": "GUNAWAN RESTU FERNANDA",
  "consignee_address": "충청남도 서산시 지곡면 무장산업로 263, 103호",
  "consignee_phone": "010 2193 9398",
  "consignee_postal_code": "31919",
  "pccc": "P230005391411",
  "ecommerce_type": "C",
  "items": [
    {
      "nama_barang": "KERIPIK",
      "kategori": "Makanan",
      "jumlah": 5,
      "satuan": "pcs",
      "estimasi_nilai": 140000,
      "declared_value": 8.8,
      "negara_tujuan": "KR"
    }
  ]
}
```

**Contoh `PATCH /api/v1/orders/:id` (parsial):**
```json
{
  "status": "closed",
  "hawb": "HAWB-001"
}
```

---

### 4. Items (Barang Kiriman)

> **Satuan yang didukung (`satuan`):** `pcs`, `pack`, `btl`, `kg`, `box`, `pasang`, `set`, `lainnya` *(case-insensitive)*.  
> **Field Default saat Tambah Item (`POST /items`, `POST /orders`, `POST /orders/:id/items`):** Hanya `nama_barang` yang wajib diisi; `kategori` (default `'Umum'`), `jumlah` (default `0`), `satuan` (default `'pcs'`), dan `estimasi_nilai` (default `0`) bersifat opsional dengan nilai default.  
> **Sumber (`source`):** `manual` (via Admin JWT), `ai_api` (via `X-Internal-Key`), `whatsapp` (via webhook).  
> **Alur Status:** `pending` → `approved` \| `deleted`; `approved` → `deleted`.

| Method | Endpoint | Auth | Fungsi |
|---|---|---|---|
| `GET` | `/api/v1/items` | JWT / `X-Internal-Key` | Mengambil daftar barang beserta pagination (`meta`) dan statistik chip (`summary: { pending, approved, high_risk }`). Query: `status` (`pending\|approved\|deleted`), `risk` (`low\|medium\|high`), `order_id`, `q` (cari nama/kategori), `sort` (`newest\|attention\|value_desc`), `page`, `limit`. |
| `GET` | `/api/v1/items/:id` | JWT / `X-Internal-Key` | Mengambil detail 1 barang (termasuk `customer_phone` jika terhubung ke order & session). |
| `POST` | `/api/v1/items` | JWT / `X-Internal-Key` | Menambah barang baru (opsional terhubung ke `order_id` yang sudah ada). Hanya wajib mengisi `nama_barang`; opsional dengan default `kategori` (`"Umum"`), `jumlah` (`0`), `satuan` (`"pcs"`), `estimasi_nilai` (`0`), serta opsional `order_id`, `item_position`, `brand_info`, `declared_value`, `negara_tujuan`, `catatan_admin`, `original_message`. Otomatis melakukan prediksi risiko ML dan menyinkronkan `order.item_summary`. |
| `PUT` / `PATCH` | `/api/v1/items/:id` | JWT / `X-Internal-Key` | Memperbarui barang berstatus `pending` secara **parsial** (**semua field opsional**, minimal 1 field diisi). Menolak jika status bukan `pending` (`409`). Memvalidasi keberadaan `order_id` baru, menghitung ulang risiko jika `nama_barang`/`kategori`/`negara_tujuan` berubah, dan menyinkronkan `item_summary` pada order lama maupun order baru. |
| `DELETE` | `/api/v1/items/:id` | **Admin JWT saja** | Melakukan *soft delete* (`status = "deleted"`, `deleted_at = now()`) dan memperbarui `order.item_summary`. Mengembalikan `204 No Content`. |
| `POST` | `/api/v1/items/:id/approve` | **Admin JWT saja** | Menyetujui barang `pending` menjadi `approved` secara atomik. **Wajib memiliki `jumlah >= 1`** sebelum disetujui (`409 INVALID_QUANTITY_FOR_APPROVAL` jika `jumlah < 1`). Untuk barang dengan `risk_level: "high"`, body wajib menyertakan `{ "confirm_high_risk": true }` (jika tidak, mengembalikan `409 HIGH_RISK_CONFIRMATION_REQUIRED`). |

**Contoh `PATCH /api/v1/items/:id` (parsial):**
```json
{
  "jumlah": 3,
  "catatan_admin": "Sudah dicek"
}
```

---

### 5. Export Manifes Bea Cukai

| Method | Endpoint | Auth | Fungsi |
|---|---|---|---|
| `GET` | `/api/v1/export` | **Admin JWT saja** | Menghasilkan file unduhan manifes (`manifes_YYYYMMDD_HHMM.xlsx` atau `.csv`) **khusus untuk item berstatus `approved` yang sudah memiliki `order_id`**. Jika tidak ada item yang memenuhi syarat, mengembalikan `404 NO_APPROVED_ITEMS`. `Session.phoneNumber` tidak pernah diekspor. |

**Query Parameters `GET /api/v1/export`:**
- `format`: `xlsx` *(default)* \| `csv`
- `template`: `customs` *(default — format Korea Customs Manifest)* \| `legacy` *(format tabel 8 kolom lama)*
- `order_id`: UUID *(opsional — mengekspor hanya 1 order tertentu)*
- `from`, `to`: `YYYY-MM-DD` *(opsional — rentang tanggal `approved_at`, divalidasi tanggal kalender & `from <= to`)*

**Isi File `.xlsx` (`template=customs`):**
1. **Sheet `Customs Manifest`**: 1 baris = 1 `Order`, minimal 134 kolom (`A`–`ED` untuk 21 slot item, otomatis melebar jika >21 item), dilengkapi formula Excel aktif (`MID` untuk `Goods Summary`, `SUM` untuk `Total Declared Value` & `Total Quantity`, `COUNTA` untuk `Total Item Line Count`) serta format teks `@` agar awalan `0` pada nomor HP & `ZIP_CODE` tetap utuh.
2. **Sheet `Notes & Verification`**: Menampilkan `Order.notes` serta daftar otomatis field wajib bea cukai yang masih kosong (`HAWB`, `Gross Weight (kg)`, `Shipper Name`, `Consignee Name`, `PCCC`, `E-Commerce Type`).
3. **Sheet `Header Mapping`**: Referensi pemetaan kolom `A`–`ED`+ antara header Korea asli dan header Bahasa Inggris standar.

---

### 6. WhatsApp Cloud API & WAHA Webhook

| Method | Endpoint | Auth | Fungsi |
|---|---|---|---|
| `GET` | `/webhook/whatsapp` | `hub.verify_token` | Handshake verifikasi webhook Meta (`hub.mode=subscribe`, membandingkan token secara *timing-safe*, mengembalikan `hub.challenge`). |
| `POST` | `/webhook/whatsapp` | `X-Hub-Signature-256` | Memverifikasi tanda tangan HMAC SHA-256, menyimpan pesan secara idempoten berdasarkan `wamid`, merespons `200 OK` seketika, lalu menjalankan orkestrasi AI `/chat` → `/predict-risk` → simpan `items` + sinkron `order.itemSummary` → kirim balasan WhatsApp secara asinkron. |
| `POST` | `/webhook/waha` | Opsional (`X-Webhook-Hmac` / `X-Webhook-Secret`) | Menerima event `message` 1-on-1 dari WAHA (mendukung JID `@c.us` & `@lid`), mengabaikan `fromMe`/grup/broadcast/newsletter, lalu menjalankan orkestrasi AI dan membalas lewat WAHA. |

**Fitur Keamanan & Kenyamanan Chat WhatsApp (WAHA):**
- **Simulasi Mengetik & Anti-Ban:** Mengirim `sendSeen` → `startTyping` → jeda acak (`WAHA_MIN_TYPING_MS`–`WAHA_MAX_TYPING_MS`) → `stopTyping` → `sendText`, serta menjaga batas jendela layanan 24 jam.
- **Auto-Reply (Quote) Saat Pesan Menumpuk:** Jika pelanggan mengirim 2+ pesan berturut-turut sebelum balasan selesai dikirim, bot otomatis menyertakan `reply_to` (WAHA) / `context.message_id` (Meta) agar tiap balasan merujuk ke pesan yang tepat.
- **Eskalasi Admin & Barang Berisiko Tinggi:** Saat `escalate = true` atau `risk_level = "high"`, bot melampirkan tautan `https://wa.me/<ADMIN_WHATSAPP_NUMBER>` dan mengirim kartu kontak admin via WAHA (`/api/sendContactVcard`).

---

## Format Respons Error Seragam

Seluruh error API mengembalikan amplop JSON konsisten disertai `request_id`:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Data tidak valid.",
    "details": [
      { "field": "jumlah", "message": "Jumlah minimal 1." }
    ],
    "request_id": "48c8b492-b432-447b-a39b-93ff99b01970"
  }
}
```

| HTTP Status | Error Code | Penyebab Umum |
|---|---|---|
| `400` | `BAD_REQUEST` / `INVALID_REFERENCE` | Body JSON salah format (mis. *trailing comma*) atau referensi relasi DB (`P2003`) tidak valid |
| `401` | `UNAUTHORIZED` / `INVALID_CREDENTIALS` | Token JWT / `X-Internal-Key` kosong, tidak valid, kedaluwarsa, atau kredensial login salah |
| `403` | `FORBIDDEN` | `X-Internal-Key` salah, signature HMAC webhook tidak cocok, atau CORS origin ditolak |
| `404` | `NOT_FOUND` / `NO_APPROVED_ITEMS` | ID order/item tidak ditemukan, atau belum ada item `approved` ber-`order_id` untuk diekspor |
| `409` | `CONFLICT` / `INVALID_STATUS_TRANSITION` / `HIGH_RISK_CONFIRMATION_REQUIRED` | Transisi status tidak sah (edit item non-`pending`, tambah item ke order `closed`), pelanggaran unique (`P2002`), atau approve item `high` risk tanpa `confirm_high_risk: true` |
| `422` | `VALIDATION_ERROR` | Gagal validasi skema Zod (field wajib kosong, field tidak dikenal, tanggal/nilai tidak valid) |
| `429` | `RATE_LIMITED` | Melebihi batas rate limiter (`5/mnt` login atau `100/mnt` API) |
| `503` | `DATABASE_UNAVAILABLE` / `AI_SERVICE_UNAVAILABLE` | Koneksi pooler Supabase sedang sibuk/belum siap atau layanan FastAPI tidak dapat dihubungi |

---

## Setup & Menjalankan Secara Lokal

1. **Salin konfigurasi environment:**
   ```bash
   cp .env.example .env
   ```
   Variabel penting pada `.env`:
   - `DATABASE_URL`: Supabase Transaction Pooler (`port 6543`, wajib `?pgbouncer=true`)
   - `DIRECT_URL`: Supabase Direct / Session Pooler (`port 5432`, digunakan oleh Prisma Migrate)
   - `JWT_SECRET`, `JWT_EXPIRES_IN`
   - `INTERNAL_API_KEY`: Kunci rahasia bersama antara Express BE dan FastAPI AI/ML (`X-Internal-Key`)
   - `AI_SERVICE_URL` & `AI_MOCK_MODE=true` *(set `true` untuk pengembangan lokal tanpa FastAPI aktif)*
   - `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `ADMIN_WHATSAPP_NUMBER`
   - `WAHA_BASE_URL`, `WAHA_API_KEY`, `WAHA_SESSION`, `WAHA_WEBHOOK_SECRET`, `WAHA_MIN_TYPING_MS`, `WAHA_MAX_TYPING_MS` *(integrasi WAHA & jeda random mengetik)*
   - `CORS_ORIGIN`: Origin frontend (pisahkan dengan koma jika lebih dari satu)

2. **Install dependensi & generate Prisma Client:**
   ```bash
   npm install
   npm run prisma:generate
   ```

3. **Terapkan migrasi database & seed admin awal:**
   ```bash
   # Menerapkan riwayat migrasi resmi (prisma/migrations/) ke Supabase
   npm run prisma:deploy

   # Membuat user admin awal (membutuhkan ADMIN_USERNAME & ADMIN_PASSWORD di .env)
   npm run prisma:seed
   ```
   *(Cek status migrasi kapan saja dengan `npx prisma migrate status`. Catatan: riwayat migrasi Prisma tersimpan di tabel `public._prisma_migrations`, bukan di menu Migrations bawaan Supabase CLI.)*

4. **Jalankan server:**
   ```bash
   npm run dev
   ```
   - API v1: `http://localhost:3000/api/v1` (alias: `http://localhost:3000/api`)
   - Swagger UI: `http://localhost:3000/api-docs`
   - Webhook Meta WhatsApp: `http://localhost:3000/webhook/whatsapp`
   - Webhook WAHA: `http://localhost:3000/webhook/waha`

### Menjalankan via Docker Compose (dari root repositori)
Jika menjalankan `be-service` bersama `ai-service` lewat [docker-compose.yml](../docker-compose.yml):
```bash
docker compose up -d --build be-service
```
Container mengekspos port `3000` ke port host **`3033`** (`http://localhost:3033/api/v1/health`) dan terhubung ke `ai-service` melalui network `saudagar-network` (`AI_SERVICE_URL=http://ai-service:8000`).

---

## Pengujian
```bash
npm test
```
*(Di Windows PowerShell yang membatasi eksekusi skrip `.ps1`, gunakan `npm.cmd test` dan `npx.cmd prisma ...`.)*

Rincian skenario dan hasil pengujian terbaru tersedia di [tests/README.md](tests/README.md).
