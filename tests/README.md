# Catatan Pengujian — `be-service` (`be_services`)

Dokumen ini merangkum daftar pengujian otomatis (*unit* & *integration test*), cakupan skenario, serta hasil pengujian terakhir pada Back-End Express.js GO Saudagar (`Sagarin`).

---

## 1. Cara Menjalankan Pengujian

```bash
cd be-service

# Menjalankan seluruh suite pengujian (unit + integration)
npm test

# Menjalankan unit test inti saja (tanpa perlu bind port HTTP lokal)
npm test -- tests/unit/waha.test.js tests/unit/validators.test.js tests/unit/utils.test.js tests/unit/export.test.js
```

> **Catatan:** Jika menjalankan di environment tanpa `npx prisma generate` terbaru (misal setelah pull skema baru), jalankan `npm run prisma:generate` terlebih dahulu sebelum `npm test`.

---

## 2. Daftar Suite & Hasil Pengujian Terakhir

| File Uji | Jenis | Jumlah Kasus | Hasil Terakhir | Cakupan Skenario |
|---|---|---:|---|---|
| [tests/unit/waha.test.js](unit/waha.test.js) | Unit | 8 | **8 passed** | Ekstraksi pesan WAHA (`@c.us` & `@lid`), filter `fromMe`/grup/broadcast/newsletter, penjagaan jendela 24 jam, format link eskalasi `https://wa.me/...`, auto `reply_to` saat pesan menumpuk, pemisahan order baru (`shouldCreateNewOrder`), dan pencegahan duplikasi item (`filterDuplicateItemsForExistingOrder`). |
| [tests/unit/validators.test.js](unit/validators.test.js) | Unit | 6 | **6 passed** | Validasi skema Zod untuk payload `orders`, `items` (parsial & wajib), serta parameter `export`. |
| [tests/unit/utils.test.js](unit/utils.test.js) | Unit | 12 | **12 passed** | Normalisasi nomor telepon ke E.164 (`toE164`, `toWhatsAppId`), masking PII untuk log (`maskPhone`), serta utilitas retry/error. |
| [tests/unit/export.test.js](unit/export.test.js) | Unit | 4 | **4 passed** | Pembentukan file `.xlsx` manifes bea cukai Korea (3 sheet, 134 kolom `A–ED` + formula Excel) dan `.csv` UTF-8 BOM dengan sanitasi *formula injection*. |
| [tests/unit/auth.test.js](unit/auth.test.js) | Unit | 16 | **14 passed, 2 failed** *(lokal)* | Validasi lupa/ubah password, recovery key middleware, profil admin, & OTP reset password. *(2 kasus OTP gagal di environment lokal karena `prisma.passwordResetToken` belum di-generate pada Prisma client lokal; ter-generate otomatis saat build Docker.)* |
| [tests/integration/api.test.js](integration/api.test.js) | Integration | 25 | **Diblokir sandbox lokal (`EPERM`)** | Kontrak penuh API `/health`, `/auth/login`, `/orders`, `/items`, `/export`, dan `/webhook/whatsapp` via Supertest. *(Membutuhkan izin bind port loopback `127.0.0.1` di luar sandbox.)* |

---

## 3. Ringkasan Uji Live End-to-End (WAHA WhatsApp)

- **Alur pesan masuk → `ai-service` → `be-service` → balasan WhatsApp:** Telah diuji langsung melalui webhook WAHA (`POST /webhook/waha`) dengan sesi `WA_TESTING` menggunakan JID `@lid` dan `@c.us`; pesan berhasil diproses oleh `ai-service`, disimpan ke database PostgreSQL (Supabase), dan dibalas kembali ke WhatsApp pelanggan.
- **Fitur tambahan pasca-uji live awal** (`reply_to` saat pesan menumpuk, `shouldCreateNewOrder`, `filterDuplicateItemsForExistingOrder`, dan `sendContactVcard` untuk eskalasi admin) telah lolos seluruh unit test di [waha.test.js](unit/waha.test.js) dan siap diverifikasi kembali setelah container `be-service` di-rebuild dengan `ADMIN_WHATSAPP_NUMBER` terisi di `.env`.
