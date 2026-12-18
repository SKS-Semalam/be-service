const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'GO Saudagar Back-End API',
    version: '1.2.0',
    description:
      'REST API untuk Dasbor Admin & Orkestrasi WhatsApp + AI/ML GO Saudagar (Express.js, Prisma v6, Supabase PostgreSQL).',
  },
  servers: [
    { url: '/api/v1', description: 'Primary API v1 (Checklist B14 / K18)' },
    { url: '/api', description: 'Alias API_CONTRACT v1.2' },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
      InternalKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Internal-Key',
      },
      RecoveryKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Recovery-Key',
        description: 'Kunci pemulihan darurat admin (ADMIN_RECOVERY_KEY).',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Data tidak valid.' },
              details: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    field: { type: 'string' },
                    message: { type: 'string' },
                  },
                },
              },
              request_id: { type: 'string', format: 'uuid' },
            },
          },
        },
      },
      ItemInput: {
        type: 'object',
        required: ['nama_barang'],
        properties: {
          order_id: {
            type: 'string',
            format: 'uuid',
            nullable: true,
            example: null,
            description: 'Opsional: isi UUID order yang sudah ada, atau null/hapus field untuk barang manual tanpa order.',
          },
          item_position: { type: 'integer', minimum: 1, nullable: true, example: 1 },
          nama_barang: { type: 'string', minLength: 2, maxLength: 120, example: 'Dodol Garut' },
          kategori: { type: 'string', minLength: 2, maxLength: 60, default: 'Umum', example: 'Makanan' },
          brand_info: { type: 'string', maxLength: 120, nullable: true, example: 'INDOFOOD' },
          jumlah: { type: 'integer', minimum: 0, default: 0, example: 5 },
          satuan: {
            type: 'string',
            enum: ['pcs', 'pack', 'btl', 'kg', 'box', 'pasang', 'set', 'lainnya'],
            default: 'pcs',
            example: 'box',
          },
          estimasi_nilai: { type: 'integer', minimum: 0, default: 0, example: 250000 },
          declared_value: { type: 'number', minimum: 0, nullable: true, example: 8.8 },
          negara_tujuan: { type: 'string', pattern: '^[A-Z]{2}$', nullable: true, example: 'KR' },
          catatan_admin: { type: 'string', maxLength: 500, nullable: true, example: 'Titipan Bu Rina' },
          original_message: { type: 'string', maxLength: 2000, nullable: true },
        },
      },
      ItemUpdateInput: {
        type: 'object',
        description: 'Semua field bersifat opsional untuk pembaruan parsial (minimal satu field diisi).',
        example: {
          jumlah: 3,
          catatan_admin: 'Sudah dicek',
        },
        properties: {
          order_id: { type: 'string', format: 'uuid', nullable: true },
          item_position: { type: 'integer', minimum: 1, nullable: true },
          nama_barang: { type: 'string', minLength: 2, maxLength: 120 },
          kategori: { type: 'string', minLength: 2, maxLength: 60 },
          brand_info: { type: 'string', maxLength: 120, nullable: true },
          jumlah: { type: 'integer', minimum: 0 },
          satuan: {
            type: 'string',
            enum: ['pcs', 'pack', 'btl', 'kg', 'box', 'pasang', 'set', 'lainnya'],
          },
          estimasi_nilai: { type: 'integer', minimum: 0 },
          declared_value: { type: 'number', minimum: 0, nullable: true },
          negara_tujuan: { type: 'string', pattern: '^[A-Z]{2}$', nullable: true },
          catatan_admin: { type: 'string', maxLength: 500, nullable: true },
          original_message: { type: 'string', maxLength: 2000, nullable: true },
        },
      },
      OrderItemInput: {
        type: 'object',
        required: ['nama_barang'],
        properties: {
          item_position: { type: 'integer', minimum: 1, nullable: true },
          nama_barang: { type: 'string', minLength: 2, maxLength: 120, example: 'KERIPIK' },
          kategori: { type: 'string', minLength: 2, maxLength: 60, default: 'Umum' },
          brand_info: { type: 'string', maxLength: 120, nullable: true },
          jumlah: { type: 'integer', minimum: 0, default: 0, example: 5 },
          satuan: {
            type: 'string',
            enum: ['pcs', 'pack', 'btl', 'kg', 'box', 'pasang', 'set', 'lainnya'],
            default: 'pcs',
            example: 'pcs',
          },
          estimasi_nilai: { type: 'integer', minimum: 0, default: 0, example: 140000 },
          declared_value: { type: 'number', minimum: 0, nullable: true, example: 8.8 },
          negara_tujuan: { type: 'string', pattern: '^[A-Z]{2}$', nullable: true, example: 'KR' },
          risk_level: { type: 'string', enum: ['low', 'medium', 'high'], nullable: true },
          risk_score: { type: 'number', minimum: 0, maximum: 1, nullable: true },
          risk_reason: { type: 'string', nullable: true },
          risk_model_version: { type: 'string', nullable: true },
          is_dangerous: { type: 'boolean' },
        },
      },
      OrderInput: {
        type: 'object',
        example: {
          external_session_id: 'fastapi-sess-001',
          package_ref: 'SDR 1',
          gross_weight_kg: 2.5,
          currency: 'USD',
          shipper_name: 'OVAN',
          shipper_address: 'PATI',
          consignee_name: 'GUNAWAN RESTU FERNANDA',
          consignee_address: 'Seoul, South Korea',
          consignee_phone: '010 2193 9398',
          consignee_postal_code: '31919',
          pccc: 'P230005391411',
          ecommerce_type: 'C',
          items: [
            {
              nama_barang: 'KERIPIK',
              kategori: 'Makanan',
              jumlah: 5,
              satuan: 'pcs',
              estimasi_nilai: 140000,
              declared_value: 8.8,
              negara_tujuan: 'KR',
            },
          ],
        },
        properties: {
          external_session_id: { type: 'string', maxLength: 120, nullable: true, example: 'fastapi-sess-001' },
          customer_phone: { type: 'string', maxLength: 25, nullable: true, example: '+6281234561234' },
          idempotency_key: { type: 'string', maxLength: 128, nullable: true, example: 'idem-001' },
          package_ref: { type: 'string', maxLength: 50, nullable: true, example: 'SDR 1' },
          hawb: { type: 'string', maxLength: 64, nullable: true },
          gross_weight_kg: { type: 'number', minimum: 0, nullable: true, example: 2.5 },
          currency: { type: 'string', enum: ['IDR', 'USD', 'KRW'], default: 'IDR' },
          item_summary: { type: 'string', nullable: true },
          shipper_name: { type: 'string', maxLength: 120, nullable: true, example: 'OVAN' },
          shipper_address: { type: 'string', nullable: true, example: 'PATI' },
          shipper_phone: { type: 'string', maxLength: 30, nullable: true },
          consignee_name: { type: 'string', maxLength: 120, nullable: true, example: 'GUNAWAN RESTU FERNANDA' },
          consignee_address: { type: 'string', nullable: true },
          consignee_phone: { type: 'string', maxLength: 30, nullable: true, example: '010 2193 9398' },
          consignee_postal_code: { type: 'string', maxLength: 20, nullable: true, example: '31919' },
          pccc: { type: 'string', maxLength: 20, nullable: true, example: 'P230005391411' },
          ecommerce_type: { type: 'string', enum: ['A', 'B', 'C', 'Z'], nullable: true },
          notes: { type: 'string', nullable: true },
          raw_whatsapp_message: { type: 'string', maxLength: 10000, nullable: true },
          chat_messages: {
            type: 'array',
            items: { $ref: '#/components/schemas/ChatMessageInput' },
          },
          items: {
            type: 'array',
            items: { $ref: '#/components/schemas/OrderItemInput' },
          },
        },
      },
      ChatMessageInput: {
        type: 'object',
        required: ['text'],
        properties: {
          direction: { type: 'string', enum: ['in', 'out'], default: 'in' },
          sender_role: { type: 'string', enum: ['customer', 'bot', 'admin'] },
          message_type: { type: 'string', enum: ['text', 'image', 'document', 'other'], default: 'text' },
          text: { type: 'string', minLength: 1, maxLength: 10000, example: 'Mau kirim keripik 5 pcs ke Korea' },
          wamid: { type: 'string', maxLength: 255, nullable: true },
          intent: { type: 'string', maxLength: 20, nullable: true, example: 'order' },
          metadata: { type: 'object', additionalProperties: true },
          sent_at: { type: 'string', format: 'date-time', nullable: true },
        },
      },
      OrderUpdateInput: {
        type: 'object',
        description: 'Semua field bersifat opsional untuk pembaruan parsial order (minimal satu field diisi).',
        example: {
          status: 'closed',
          hawb: 'HAWB-001',
        },
        properties: {
          status: { type: 'string', enum: ['open', 'closed'] },
          package_ref: { type: 'string', maxLength: 50, nullable: true },
          hawb: { type: 'string', maxLength: 64, nullable: true },
          gross_weight_kg: { type: 'number', minimum: 0, nullable: true },
          currency: { type: 'string', enum: ['IDR', 'USD', 'KRW'] },
          shipper_name: { type: 'string', maxLength: 120, nullable: true },
          shipper_address: { type: 'string', nullable: true },
          consignee_name: { type: 'string', maxLength: 120, nullable: true },
          consignee_address: { type: 'string', nullable: true },
          consignee_phone: { type: 'string', maxLength: 30, nullable: true },
          consignee_postal_code: { type: 'string', maxLength: 20, nullable: true },
          pccc: { type: 'string', maxLength: 20, nullable: true },
          ecommerce_type: { type: 'string', enum: ['A', 'B', 'C', 'Z'], nullable: true },
          notes: { type: 'string', nullable: true },
          raw_whatsapp_message: { type: 'string', maxLength: 10000, nullable: true },
          chat_messages: {
            type: 'array',
            items: { $ref: '#/components/schemas/ChatMessageInput' },
          },
        },
      },
      ForgotPasswordInput: {
        type: 'object',
        required: ['username'],
        properties: {
          username: { type: 'string', minLength: 3, maxLength: 50, example: 'admin' },
        },
      },
      ResetPasswordInput: {
        type: 'object',
        required: ['username', 'otp', 'new_password', 'confirm_password'],
        properties: {
          username: { type: 'string', minLength: 3, maxLength: 50, example: 'admin' },
          otp: { type: 'string', pattern: '^\\d{6}$', example: '482910' },
          new_password: {
            type: 'string',
            minLength: 8,
            maxLength: 128,
            description: 'Minimal 8 karakter dengan minimal 1 huruf besar, 1 huruf kecil, dan 1 angka.',
            example: 'NewPassword2',
          },
          confirm_password: { type: 'string', minLength: 8, maxLength: 128, example: 'NewPassword2' },
        },
      },
      RecoveryResetPasswordInput: {
        type: 'object',
        required: ['username', 'new_password', 'confirm_password'],
        properties: {
          username: { type: 'string', minLength: 3, maxLength: 50, example: 'admin' },
          new_password: {
            type: 'string',
            minLength: 8,
            maxLength: 128,
            description: 'Minimal 8 karakter dengan minimal 1 huruf besar, 1 huruf kecil, dan 1 angka.',
            example: 'NewPassword2',
          },
          confirm_password: { type: 'string', minLength: 8, maxLength: 128, example: 'NewPassword2' },
        },
      },
      UpdateProfileInput: {
        type: 'object',
        description: 'Minimal satu field profil diisi (parsial).',
        properties: {
          username: {
            type: 'string',
            minLength: 3,
            maxLength: 50,
            pattern: '^[a-zA-Z0-9._-]+$',
            example: 'admin_ops',
          },
          phone_number: {
            type: 'string',
            nullable: true,
            description: 'Nomor WhatsApp admin dalam format E.164 (atau null untuk menghapus).',
            example: '+6281234567890',
          },
        },
      },
      ChangePasswordInput: {
        type: 'object',
        required: ['current_password', 'new_password', 'confirm_password'],
        properties: {
          current_password: { type: 'string', minLength: 1, example: 'OldPassword1' },
          new_password: {
            type: 'string',
            minLength: 8,
            maxLength: 128,
            description: 'Minimal 8 karakter dengan minimal 1 huruf besar, 1 huruf kecil, dan 1 angka.',
            example: 'NewPassword2',
          },
          confirm_password: { type: 'string', minLength: 8, maxLength: 128, example: 'NewPassword2' },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        summary: 'Health check layanan Express, DB Supabase, dan AI Service',
        tags: ['Health'],
        parameters: [
          {
            name: 'ping',
            in: 'query',
            schema: { type: 'string', enum: ['true', 'false'] },
            description: 'Set ping=true untuk keep-alive tanpa query DB',
          },
        ],
        responses: {
          200: { description: 'Status layanan' },
        },
      },
    },
    '/auth/login': {
      post: {
        summary: 'Login admin untuk mendapatkan JWT',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['username', 'password'],
                properties: {
                  username: { type: 'string', example: 'admin' },
                  password: { type: 'string', example: 'secret123' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Login berhasil' },
          401: { description: 'INVALID_CREDENTIALS' },
          429: { description: 'RATE_LIMITED' },
        },
      },
    },
    '/auth/profile': {
      get: {
        summary: 'Ambil profil admin yang sedang login',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        responses: {
          200: { description: 'Profil admin' },
          401: { description: 'UNAUTHORIZED / TOKEN_REVOKED' },
          404: { description: 'NOT_FOUND' },
        },
      },
      patch: {
        summary: 'Perbarui profil admin (username dan/atau phone_number) secara parsial',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateProfileInput' },
            },
          },
        },
        responses: {
          200: { description: 'Profil admin berhasil diperbarui' },
          401: { description: 'UNAUTHORIZED / TOKEN_REVOKED' },
          404: { description: 'NOT_FOUND' },
          409: { description: 'CONFLICT (username sudah digunakan)' },
          422: { description: 'VALIDATION_ERROR' },
        },
      },
    },
    '/auth/change-password': {
      post: {
        summary: 'Ubah kata sandi admin terautentikasi, cabut JWT lama, dan terbitkan JWT baru',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ChangePasswordInput' },
            },
          },
        },
        responses: {
          200: { description: 'Kata sandi berhasil diubah dan JWT baru diterbitkan' },
          401: { description: 'UNAUTHORIZED / TOKEN_REVOKED / INVALID_CREDENTIALS (kata sandi saat ini salah)' },
          422: { description: 'VALIDATION_ERROR (kebijakan kata sandi / konfirmasi tidak cocok / reuse kata sandi lama)' },
          429: { description: 'RATE_LIMITED (maks 5 req / 15 menit / IP)' },
        },
      },
    },
    '/auth/forgot-password': {
      post: {
        summary: 'Minta kode OTP 6 digit via WhatsApp untuk reset kata sandi admin',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ForgotPasswordInput' },
            },
          },
        },
        responses: {
          200: { description: 'Respons generik anti-enumerasi (OTP dikirim bila akun aktif & nomor WA tersedia)' },
          422: { description: 'VALIDATION_ERROR' },
          429: { description: 'RATE_LIMITED (maks 3 req / 15 menit / IP)' },
          503: { description: 'WHATSAPP_DELIVERY_FAILED' },
        },
      },
    },
    '/auth/reset-password': {
      post: {
        summary: 'Konfirmasi OTP WhatsApp untuk reset kata sandi admin dan mencabut semua JWT lama',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ResetPasswordInput' },
            },
          },
        },
        responses: {
          200: { description: 'Kata sandi berhasil direset dan semua JWT lama dicabut' },
          400: { description: 'INVALID_RESET_TOKEN' },
          422: { description: 'VALIDATION_ERROR (kebijakan kata sandi / konfirmasi tidak cocok / reuse kata sandi lama)' },
          429: { description: 'RATE_LIMITED (maks 5 req / 15 menit / IP)' },
        },
      },
    },
    '/auth/recovery-reset-password': {
      post: {
        summary: 'Reset kata sandi admin darurat menggunakan header X-Recovery-Key dan mencabut semua JWT lama',
        tags: ['Auth'],
        security: [{ RecoveryKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RecoveryResetPasswordInput' },
            },
          },
        },
        responses: {
          200: { description: 'Kata sandi berhasil direset dan semua JWT lama dicabut' },
          401: { description: 'UNAUTHORIZED (header X-Recovery-Key tidak ada)' },
          403: { description: 'FORBIDDEN (X-Recovery-Key tidak valid)' },
          404: { description: 'NOT_FOUND (akun admin tidak ditemukan atau tidak aktif)' },
          422: { description: 'VALIDATION_ERROR' },
          429: { description: 'RATE_LIMITED (maks 5 req / 15 menit / IP)' },
          503: { description: 'RECOVERY_NOT_CONFIGURED (ADMIN_RECOVERY_KEY belum diatur)' },
        },
      },
    },
    '/items': {
      get: {
        summary: 'Daftar barang kiriman dengan filter, sort, pagination, dan summary',
        tags: ['Items'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'approved', 'deleted'] } },
          { name: 'risk', in: 'query', schema: { type: 'string', enum: ['low', 'medium', 'high'] } },
          { name: 'order_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['newest', 'attention', 'value_desc'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
        ],
        responses: {
          200: { description: 'Daftar barang' },
          401: { description: 'UNAUTHORIZED' },
        },
      },
      post: {
        summary: 'Tambah barang manual atau dari FastAPI AI/ML (mendukung order_id)',
        tags: ['Items'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ItemInput' } },
          },
        },
        responses: {
          201: { description: 'Barang berhasil dibuat' },
          422: { description: 'VALIDATION_ERROR' },
        },
      },
    },
    '/items/{id}': {
      get: {
        summary: 'Detail satu barang',
        tags: ['Items'],
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'Detail barang' }, 404: { description: 'NOT_FOUND' } },
      },
      put: {
        summary: 'Edit barang secara penuh atau parsial (hanya saat status pending)',
        tags: ['Items'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ItemUpdateInput' } },
          },
        },
        responses: {
          200: { description: 'Barang diperbarui' },
          404: { description: 'NOT_FOUND' },
          409: { description: 'INVALID_STATUS_TRANSITION' },
          422: { description: 'VALIDATION_ERROR' },
        },
      },
      patch: {
        summary: 'Edit barang secara parsial (hanya saat status pending)',
        tags: ['Items'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ItemUpdateInput' } },
          },
        },
        responses: {
          200: { description: 'Barang diperbarui' },
          404: { description: 'NOT_FOUND' },
          409: { description: 'INVALID_STATUS_TRANSITION' },
          422: { description: 'VALIDATION_ERROR' },
        },
      },
      delete: {
        summary: 'Soft delete barang',
        tags: ['Items'],
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 204: { description: 'Terhapus' }, 404: { description: 'NOT_FOUND' } },
      },
    },
    '/items/{id}/approve': {
      post: {
        summary: 'Approve barang (wajib jumlah >= 1; dan confirm_high_risk: true jika risk_level high)',
        tags: ['Items'],
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { confirm_high_risk: { type: 'boolean' } },
              },
            },
          },
        },
        responses: {
          200: { description: 'Disetujui' },
          409: {
            description: 'INVALID_QUANTITY_FOR_APPROVAL / HIGH_RISK_CONFIRMATION_REQUIRED / INVALID_STATUS_TRANSITION',
          },
        },
      },
    },
    '/orders': {
      get: {
        summary: 'Daftar order & metadata pengiriman bea cukai',
        tags: ['Orders'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'closed'] } },
          { name: 'external_session_id', in: 'query', schema: { type: 'string' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
        ],
        responses: { 200: { description: 'Daftar order' } },
      },
      post: {
        summary: 'Buat order baru beserta item secara atomik (Admin JWT atau FastAPI X-Internal-Key)',
        tags: ['Orders'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/OrderInput' } },
          },
        },
        responses: {
          201: { description: 'Order berhasil dibuat' },
          200: { description: 'Order idempotent ditemukan' },
          422: { description: 'VALIDATION_ERROR' },
        },
      },
    },
    '/orders/{id}': {
      get: {
        summary: 'Detail satu order beserta daftar item',
        tags: ['Orders'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'Detail order' }, 404: { description: 'NOT_FOUND' } },
      },
      patch: {
        summary: 'Perbarui metadata bea cukai / status order secara parsial (semua field opsional)',
        tags: ['Orders'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/OrderUpdateInput' } },
          },
        },
        responses: {
          200: { description: 'Order diperbarui' },
          404: { description: 'NOT_FOUND' },
          422: { description: 'VALIDATION_ERROR' },
        },
      },
      put: {
        summary: 'Perbarui metadata bea cukai / status order secara parsial (semua field opsional)',
        tags: ['Orders'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/OrderUpdateInput' } },
          },
        },
        responses: {
          200: { description: 'Order diperbarui' },
          404: { description: 'NOT_FOUND' },
          422: { description: 'VALIDATION_ERROR' },
        },
      },
    },
    '/orders/{id}/items': {
      post: {
        summary: 'Tambahkan satu atau beberapa item ke order yang masih open',
        tags: ['Orders'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  { $ref: '#/components/schemas/OrderItemInput' },
                  {
                    type: 'object',
                    required: ['items'],
                    properties: {
                      items: { type: 'array', items: { $ref: '#/components/schemas/OrderItemInput' } },
                    },
                  },
                ],
              },
            },
          },
        },
        responses: {
          201: { description: 'Item ditambahkan dan item_summary diperbarui' },
          404: { description: 'NOT_FOUND' },
          409: { description: 'INVALID_STATUS_TRANSITION' },
        },
      },
    },
    '/orders/{id}/messages': {
      get: {
        summary: 'Ambil riwayat chat WhatsApp terstruktur untuk verifikasi order',
        tags: ['Orders'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          200: { description: 'Daftar chat_messages terstruktur & raw_whatsapp_message' },
          404: { description: 'NOT_FOUND' },
        },
      },
      post: {
        summary: 'Tambahkan pesan chat WhatsApp terstruktur (atau raw_whatsapp_message) ke order',
        tags: ['Orders'],
        security: [{ BearerAuth: [] }, { InternalKeyAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  { $ref: '#/components/schemas/ChatMessageInput' },
                  {
                    type: 'object',
                    properties: {
                      raw_whatsapp_message: { type: 'string', maxLength: 10000 },
                      chat_messages: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/ChatMessageInput' },
                      },
                    },
                  },
                ],
              },
            },
          },
        },
        responses: {
          201: { description: 'Pesan chat berhasil ditambahkan ke order' },
          404: { description: 'NOT_FOUND' },
          422: { description: 'VALIDATION_ERROR' },
        },
      },
    },
    '/export': {
      get: {
        summary: 'Ekspor manifes barang berstatus approved yang sudah terhubung ke order (.xlsx / .csv)',
        tags: ['Export'],
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'format', in: 'query', schema: { type: 'string', enum: ['xlsx', 'csv'], default: 'xlsx' } },
          { name: 'template', in: 'query', schema: { type: 'string', enum: ['customs', 'legacy'], default: 'customs' } },
          { name: 'order_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'from', in: 'query', schema: { type: 'string', example: '2026-12-01' } },
          { name: 'to', in: 'query', schema: { type: 'string', example: '2026-12-31' } },
        ],
        responses: {
          200: { description: 'File manifes' },
          404: { description: 'NO_APPROVED_ITEMS' },
        },
      },
    },
  },
};

module.exports = { swaggerSpec };
