# Rancangan Teknis & Arsitektur: Add-on Online Store & Hub Terpadu 4 Add-on (`order.nalamedia.com`)

Dokumen ini menyajikan hasil audit arsitektur sistem eksisting serta rancangan produk, skema database aditif, **Hub Pengaturan Terpadu 4 Add-on (AI Assistant, Online Order, Midtrans, dan Online Store)**, keamanan endpoint publik, sistem template ringan, dan peta jalan implementasi fitur **Add-on Online Store per Tenant** tanpa mengubah atau mengganggu skema POS, autentikasi, isolasi multi-cabang, piutang, maupun alur transaksi yang sudah berjalan di produksi.

> [!IMPORTANT]
> **Keputusan Utama yang Dikonfirmasi & Dipertahankan (Revisi Final Sebelum Eksekusi):**
> - **Hub Terpadu 4 Add-on di 1 Halaman Pengaturan**: Seluruh pengaturan add-on (**AI Assistant**, **Online Order**, **Midtrans**, dan **Online Store**) disatukan ke dalam satu halaman/tab **Add-on** yang terstruktur di Pengaturan Tenant (serta diselaraskan di Portal Developer) tanpa menghilangkan fungsi, hak akses Owner, maupun alur sistem yang sudah berjalan.
> - **Pembeda Fungsi Tegas (Online Order vs Online Store)**: Setiap kartu dan sub-panel memakai label & deskripsi 1 baris yang tegas agar pemilik toko tidak tertukar antara **Online Order** (*Parser teks order ke draf POS di menu Penjualan — internal kasir*) dan **Online Store** (*Etalase katalog publik `order.nalamedia.com/<nama-tenant>-<4-karakter-acak>` — untuk pembeli umum*).
> - **URL Toko Online Stabil & Unik**: Menggunakan `order.nalamedia.com/<nama-tenant>-<4-karakter-acak>` dengan alfabet 4 karakter acak anti-ambigu (tanpa `0/o/1/l/i`) yang dibuat otomatis saat inisialisasi dan dikunci stabil agar QR/tautan cetak tidak rusak.
> - **Template Resmi Ringan dari Developer**: Tanpa *page builder* bebas dan tanpa *custom CSS* mentah dari tenant; seluruh template ringan, modular (*code-split*), menggunakan preset warna terbatas yang kontrasnya terjamin, serta mudah ditambah di masa depan tanpa merusak toko yang sudah terbit.
> - **100% Aditif & Isolasi POS Penuh**: Kode add-on baru `'online_store'` ditambahkan secara aditif ke `tenant_addons`; pesanan pembeli masuk ke tabel penampungan (*Inbox Pesanan Online* / `online_store_orders`) sebelum dikonfirmasi kasir ke POS, sehingga nota (`app_sequences`), kas, stok, piutang (`receivables`), multi-cabang, dan `/cek-order` tidak terganggu sama sekali.
> - **Cakupan Multi-Cabang & Harga V1**: 1 toko online terhubung ke 1 cabang sumber katalog & penerima order (default: Cabang Pusat, dapat diganti Owner) dengan harga publik `End Customer` yang selalu dihitung ulang di server, dan alur konfirmasi via Inbox POS + WhatsApp toko.

---

## 1. Ringkasan Konsep & Audit Kompatibilitas Arsitektur Eksisting

### Apa yang Dibangun & Nilai Utamanya
1. **Hub Pengaturan Terpadu 4 Add-on (Tenant & Developer)**: Merapikan pengaturan add-on yang sebelumnya tersebar (pengaturan AI di dalam tab Notifikasi, Midtrans di tab terpisah, Online Order belum memiliki kartu status di Pengaturan) menjadi **1 Hub Add-on terpusat** yang bersih, terstruktur, dan langsung menampilkan status aktif, masa berlaku, serta konfigurasi masing-masing add-on.
2. **Add-on Online Store (`order.nalamedia.com/<slug>`)**: Memberikan etalase katalog & pemesanan online super ringan bagi tenant dengan add-on aktif, dikelola mandiri (*self-service*) tanpa bantuan developer, menggunakan template resmi yang dapat terus dikembangkan.

### Hasil Audit Sistem Eksisting & Titik Integrasi Aditif

| Area Sistem Eksisting | Kondisi Saat Ini di Produksi | Dampak & Strategi Integrasi Aman (100% Aditif) |
| :--- | :--- | :--- |
| **Entitlement Add-on (`tenant_addons`)** | Sudah menjadi Single Source of Truth dengan kode `'ai_assistant'`, `'online_order'`, `'midtrans_gateway'`. Aturan akses: `TenantActive AND AddonEnabled AND Now < AddonExpiry AND Now < TenantExpiry`, dengan RLS tertutup penuh dari klien (`service_role` only). | **Aman & Selaras.** Perluas constraint `addon_code` secara aditif untuk menerima `'online_store'`. Seluruh aturan masa berlaku (`AddonExpiry <= TenantExpiry`), pencabutan developer, dan status Owner otomatis diwarisi tanpa memengaruhi 3 add-on eksisting. |
| **Penempatan Pengaturan Add-on Eksisting di Tenant** | Saat ini AI Tenant & AI Chat Tim berada di tab Notifikasi, Midtrans di tab `Integrasi Midtrans` terpisah, dan Online Order belum punya panel status/pengaturan di Pengaturan. | **Disatukan ke Hub Add-on Tanpa Merusak Alur Lama.** Membungkus ulang modul pengaturan AI, panel status/panduan Online Order, panel Midtrans eksisting, dan panel Online Store baru ke dalam 1 tab **Add-on**. Navigasi internal lama (seperti `initialTab === 'midtransGateway'`) otomatis diarahkan ke Hub Add-on pada sub-panel terkait; notifikasi operasional/perangkat tetap utuh di tab Notifikasi. |
| **Identitas Publik Tenant (`tenants.public_slug`)** | Kolom `public_slug` sudah dipakai oleh `/cek-order` dan RPC `public_track_order` dengan format deterministik (`nama-toko`). | **Jangan ubah `tenants.public_slug`.** Slug toko online disimpan terpisah di tabel baru `tenant_online_stores.slug` (`<nama-tenant>-<4-karakter-acak>`) sehingga seluruh tautan `/cek-order` yang sudah tersebar tetap berjalan 100% normal. |
| **Isolasi Multi-Cabang (`branches` & `BRANCH_SCOPED_TABLES`)** | 27+ tabel bisnis (`orders`, `receivables`, `products`, `categories`, `finishings`, `customers`, dll.) terikat ke `branch_id` melalui trigger `enforce_row_branch_scope()` dan proxy klien. `app_settings` terbagi menjadi global (`branch_id IS NULL`) dan per-cabang. | **Zero Modification pada Tabel Bisnis.** Tabel baru Online Store tidak dimasukkan ke `BRANCH_SCOPED_TABLES`, melainkan menyimpan `tenant_id` dan `target_branch_id` eksplisit serta dikelola lewat API backend terverifikasi. |
| **Produk & Struktur Harga (`products`, `categories`, `finishings`)** | `products.price` menyimpan JSONB multi-level (`End Customer`, `Retail`, `Grosir`, `Reseller`, `Corporate`). `categories.unitType` membedakan `Per Buah` dan `Per Meter Persegi`. `finishings` memiliki harga tambahan & `categoryIds`. | **Tabel Kurasi Terpisah.** Tidak menambah kolom ke `public.products`. Tabel baru `tenant_online_store_products` mereferensikan `product_id` sehingga data master POS dan HPP (`product_cost_metadata`) tetap terisolasi penuh. |
| **Order, Piutang & Penomoran Nota (`orders`, `receivables`, `app_sequences`)** | Nomor nota dibuat atomik via `next_order_nota_number(p_branch_id)`. Kas laci, piutang, dan produksi terikat langsung ke `orders` & `receivables`. | **Isolasi Total via Staging Table.** Pesanan publik masuk ke `online_store_orders` (`ONL-YYMMDD-XXXX`). Saat kasir memproses ke POS, data diteruskan ke form Penjualan yang sudah ada sehingga nota, kas, stok, dan piutang mengikuti 100% formula eksisting. |
| **Routing Domain & Vercel (`app`, `admin`, `order`)** | SPA membedakan `admin.nalamedia.com` (Developer) dan `app.nalamedia.com` (Tenant + `/cek-order` + `/register`). Vercel me-rewrite `/api/*` ke Express dan path lain ke SPA. | **Deteksi Hostname Paling Awal + Lazy Load.** Hostname `order.nalamedia.com` dideteksi sebelum inisialisasi sesi Auth/Demo POS dan memuat modul storefront secara *code-split* (`React.lazy`) agar ringan di mobile dan tidak membebani bundle POS. |

---

## 2. Pengalaman Pengguna (UX), Hub 4 Add-on & Sistem Template Ringan

### A. Arsitektur Hub Pengaturan Terpadu 4 Add-on (Tenant Workspace)

Satu tab utama **Add-on** di menu **Pengaturan** menjadi pusat kendali tunggal seluruh layanan tambahan tenant. Di bagian atas halaman tampil **4 Kartu Navigasi Ringkas** (status aktif/terkunci + masa berlaku + label fungsi 1 baris yang tegas), diikuti **Area Pengaturan Detail** untuk add-on yang sedang dipilih:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  PENGATURAN -> HUB ADD-ON (4 Layanan Tambahan Workspace)                     │
├──────────────────┬──────────────────┬──────────────────┬─────────────────────┤
│ 1. AI Assistant  │ 2. Online Order  │ 3. Midtrans      │ 4. Online Store     │
│ Asisten AI Tim,  │ Parser Teks Order│ Pembayaran Online│ Etalase Toko Publik │
│ Analis & Harga   │ (Menu Penjualan) │ QRIS/VA Pelanggan│ order.nalamedia.com │
│ [Aktif · 28 hr]  │ [Aktif · 28 hr]  │ [Belum Aktif]    │ [Aktif · 28 hr]     │
├──────────────────┴──────────────────┴──────────────────┴─────────────────────┤
│  AREA KONFIGURASI ADD-ON TERPILIH (Berganti mulus tanpa reload halaman)      │
│  • Penjelasan fungsi singkat + status masa berlaku / alasan terkunci         │
│  • Panel pengaturan lengkap masing-masing add-on (fungsi lama 100% utuh)     │
└──────────────────────────────────────────────────────────────────────────────┘
```

Rincian isi dan batasan akses masing-masing sub-panel di dalam **Hub Add-on**:

1. **AI Assistant (`ai_assistant`)**
   - *Label Fungsi*: **"Asisten AI Chat Tim, Pengingat Otomatis, Analis Owner & Asisten Harga"**.
   - *Isi Panel*: Memuat seluruh konfigurasi AI yang sebelumnya menumpuk di tab Notifikasi—nama dasar asisten AI tenant (`tenantAiSettings`), sakelar 3 modul AI (*Chat & Pengingat*, *Analistic Inteligent*, *Price Inteligent*), serta konfigurasi AI interaktif & jadwal pengingat cabang. Seluruh sinkronisasi state, event broadcast, dan hak akses Owner/Admin tetap identik.
   - *Di Tab Notifikasi*: Tab Notifikasi menjadi jauh lebih ringkas (fokus pada notifikasi operasional & perangkat), dengan 1 baris tautan cepat menuju sub-panel **AI Assistant** di Hub Add-on bila pengguna mencarinya di sana.

2. **Online Order (`online_order`)**
   - *Label Fungsi*: **"Parser Teks Order di Menu Penjualan — Khusus Staf/Kasir"**.
   - *Penjelasan Anti-Tertukar*: Menjelaskan secara lugas dalam 1 kalimat bahwa fitur ini digunakan kasir di menu **Penjualan** untuk menempel (*paste*) format pesan order dari WhatsApp/DM agar otomatis menjadi draf nota POS—**berbeda** dari fitur **Online Store** (halaman katalog publik di `order.nalamedia.com`).
   - *Isi Panel*: Status aktivasi & masa berlaku add-on dari backend, informasi sinergi dengan Online Store (ringkasan WA dari Online Store otomatis bisa diparse di sini), contoh format pesan cepat salin, serta kontrol status tampilan di menu Penjualan (bila Owner ingin menonaktifkan sementara).

3. **Midtrans Payment Gateway (`midtrans_gateway`)**
   - *Label Fungsi*: **"Pembayaran Online Pelanggan (QRIS, VA, E-Wallet) via Akun Midtrans Toko"**.
   - *Isi Panel*: Merender langsung komponen konfigurasi Midtrans milik Owner yang sudah berjalan (pilihan Sandbox/Production, Merchant ID, Client Key, Server Key terenkripsi AES-256-GCM, uji koneksi, metode pembayaran, dan sakelar aktif/nonaktif).
   - *Kompatibilitas*: Hak akses tetap ketat *Owner-only*, dan seluruh panggilan navigasi lama ke `midtransGateway` otomatis membuka Hub Add-on di sub-panel Midtrans.

4. **Online Store (`online_store`)**
   - *Label Fungsi*: **"Website Toko Online & Katalog Publik (`order.nalamedia.com/<nama-tenant>-<4-karakter-acak>`)"**.
   - *Penjelasan Anti-Tertukar*: Menjelaskan bahwa fitur ini menyediakan link toko online publik yang dapat dibagikan ke pelanggan untuk melihat katalog, menghitung estimasi, dan mengirim pesanan langsung ke toko.
   - *Isi Panel*:
     - **Saat Terkunci**: Menampilkan status terkunci informatif (belum diaktifkan / kedaluwarsa / dicabut / langganan tidak aktif) tanpa memunculkan error.
     - **Inisialisasi & Identitas Link**: Pemilihan cabang sumber katalog, tombol **Buat Link Toko Online** yang membentuk slug otomatis `nama-tenant-xxxx`, tombol **Salin Link**, tombol **Tampilkan/Unduh QR Code**, dan tombol **Pratinjau Toko**.
     - **Tampilan Resmi Terkendali**: Pilihan **Template Resmi** dari daftar katalog developer, pilihan **Preset Warna Terbatas** (kontras WCAG AA terjamin), unggah **Logo** & **Banner Ringkas**, serta profil singkat (Nama Tampil, Tagline 1 baris, Jam Buka, Alamat Pengambilan, Nomor WhatsApp Toko).
     - **Kurasi Katalog Publik**: Daftar produk dari cabang terpilih dengan sakelar tampil/sembunyi, urutan tampil, deskripsi singkat publik, foto produk ringan, serta opsi izinkan ukuran custom (`P x L`).
     - **Kontrol Operasional Toko**: Sakelar **Publikasikan Toko**, sakelar **Buka / Tutup Sementara**, pesan saat tutup, dan pilihan metode pengambilan (*Ambil di Workshop* / *Kirim Kurir*).

### B. Alur Portal Developer & Alur Pembeli

1. **Alur Developer (Portal Developer — Hub Manajemen 4 Add-on)**
   - Tab Manajemen Add-on menampilkan seluruh 4 add-on (**AI Assistant**, **Online Order**, **Midtrans**, **Online Store**) secara konsisten dalam 1 tampilan kontrol per tenant (dengan filter status per add-on, aktivasi/nonaktif, tanggal mulai & kedaluwarsa `<= TenantExpiry`, pencabutan tanpa menghapus data tenant, dan catatan perjanjian).
   - Sub-panel **Katalog Template Resmi & Pantauan Toko Online** memungkinkan developer mengaktifkan/menonaktifkan ketersediaan template baru, melihat versi & jumlah tenant pengguna tiap template, serta memantau daftar toko terbit (`slug`, cabang, status buka/tutup).

2. **Alur Pembeli di `order.nalamedia.com/<slug>`**
   - Membuka tautan tanpa login -> memuat 1 payload ringkas berisi identitas toko, tema, kategori, produk publik (harga `End Customer`), dan finishing terkait.
   - Mencari/memfilter kategori -> membuka detail produk dalam drawer/modal terpadu (judul, harga tabular, opsi ukuran `P x L` untuk `Per Meter Persegi` atau `Qty` untuk `Per Buah`, opsi finishing, serta catatan/tautan desain) -> tambah ke keranjang.
   - Mengisi checkout ringkas (Nama, No. WhatsApp, metode pengambilan, catatan) -> kirim pesanan -> server memvalidasi ulang harga & menyimpan ke `online_store_orders` -> tampil halaman konfirmasi berisi kode referensi (`ONL-YYMMDD-XXXX`), ringkasan pesanan, dan tombol **Konfirmasi via WhatsApp** (format pesan otomatis kompatibel dengan parser **Online Order** di menu Penjualan).
   - **Penanganan Kondisi Khusus**:
     - *Slug tidak ditemukan* -> Halaman 404 bersih & seragam (anti-enumerasi).
     - *Add-on nonaktif / kedaluwarsa / tenant suspended* -> Halaman netral *"Toko online sedang tidak tersedia saat ini"* (tidak mengekspos data produk/kontak).
     - *Toko tutup sementara (`is_open = false`)* -> Header toko & pesan tutup resmi tampil, namun tombol checkout dikunci.

### C. Sistem Template Resmi (Ringan, Modular & Anti-Slop)

Seluruh template dibangun di atas **Template Registry Pattern** dengan kontrak data seragam (`StorefrontViewModel`) dan *dynamic import* per template agar bundle sangat kecil dan cepat di jaringan seluler:

- **3 Template Resmi Awal (V1)** — menerapkan rasio warna 60-30-10 (60% kanvas netral, 30% permukaan struktural, 10% aksen tombol), zero-pill metadata (`·`), angka harga `tabular-nums`, top bar 3 zona ringkas, sticky bar mobile `<= 15%` tinggi layar, tanpa animasi berat:
  1. **`katalog-bersih` (Editorial Clean Grid)**: Kanvas bersih terang, tipografi *Plus Jakarta Sans*, hero banner 16:9 ringkas, grid kartu produk seragam 4:3 (3 kolom desktop / 2 kolom mobile), dan slide-over drawer keranjang.
  2. **`studio-cetak` (Architectural Spec Catalog)**: Nuansa studio modern dengan tipografi *Outfit* + `tabular-nums`, menonjolkan keterbacaan spesifikasi ukuran cetak (`cm`/`m²`) & finishing pada detail produk.
  3. **`etalase-cepat` (Mobile-First Express List)**: Tata letak daftar kompak berdensitas tinggi khusus pembeli ponsel dari tautan bio media sosial—langsung pencarian, tab kategori, daftar produk tambah cepat, dan bar keranjang bawah ringkas.
- **Preset Warna Terbatas & Aman**: Tenant hanya memilih dari 6–8 palet token warna resmi (`slate`, `emerald`, `cobalt`, `crimson`, `amber`, `plum`) yang dipetakan ke variabel CSS terkontrol sehingga kontras tombol dan keterbacaan selalu terjaga lintas semua template.
- **Siap Bertambah di Masa Depan**: Menambah template baru cukup mendaftarkan modul komponen baru di registry + menambah baris di `online_store_templates` tanpa mengganggu toko yang sudah terbit.

---

## 3. Keputusan Produk Utama, Trade-Off & Mitigasi Risiko

1. **Stabilitas & Keunikan Slug (`<nama-tenant>-<4-karakter-acak>`)**:
   - Format ketat: `^[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{4}$` (maks. 64 karakter; akhiran 4 karakter memakai alfabet anti-ambigu `abcdefghjkmnpqrstuvwxyz23456789`).
   - Ditegakkan dengan `UNIQUE INDEX` case-insensitive (`lower(slug)`), daftar prefix terlarang (`admin`, `api`, `app`, `dev`, `login`, `register`, `cek-order`), dan dikunci permanen setelah inisialisasi agar QR Code cetak tidak rusak.
2. **Keamanan Endpoint Publik & Validasi Harga Otoritatif**:
   - Seluruh tabel tetap tertutup bagi `anon`; akses publik 100% melalui endpoint Express terkontrol (`/api/public/store/*`).
   - Browser hanya mengirim `productId`, dimensi/qty, `finishingId`, dan catatan—**server selalu menghitung ulang harga** dari tabel `products`, `categories`, dan `finishings` agar harga tidak dapat dimanipulasi.
   - Rate limit multi-lapis per IP dan per `(IP + slug)`, *honeypot field* anti-spam, batas panjang payload, sanitasi tautan desain (hanya izinkan `https://`), dan allowlist kolom respons (nol kebocoran HPP, margin, stok internal, atau harga grosir).
3. **Isolasi Storage Aset per Tenant**:
   - Logo, banner, dan foto produk disimpan pada path terisolasi `online-stores/<tenant_id>/<store_id>/...` dengan verifikasi kepemilikan di server, tipe file ketat (`webp`/`jpeg`/`png`, tolak SVG), batas ukuran ringan (banner maks. 500 KB, foto produk/logo maks. 250 KB), dan terhubung ke audit/pembersihan storage Portal Developer.
4. **Isolasi Pesanan Masuk dari Transaksi POS**:
   - Pesanan masuk ke `online_store_orders` dan tampil di **Inbox Pesanan Online** (panel ringan di menu Penjualan saat add-on aktif). Kasir meninjau pesanan lalu klik **Salin ke Form Order POS** sehingga pembuatan nota, kas, stok, dan piutang 100% mengikuti formula POS eksisting.

---

## 4. Arsitektur Teknis, Skema Database Aditif & Rencana Implementasi

### A. Diagram Arsitektur Sistem & Aliran Data

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                          VERCEL EDGE / DNS ROUTING                              │
│  app.nalamedia.com (POS)  │  admin.nalamedia.com (Dev)  │  order.nalamedia.com  │
└─────────────┬─────────────┴──────────────┬──────────────┴───────────┬───────────┘
              │                            │                          │
              ▼                            ▼                          ▼
┌───────────────────────────┐  ┌────────────────────────┐  ┌──────────────────────┐
│  Tenant Workspace SPA     │  │  Developer Portal SPA  │  │  Public Storefront   │
│  • Settings -> Hub Add-on │  │  • Hub 4 Add-on        │  │  (Code-Split Lazy)   │
│    (AI | Online Order |   │  │    (AI, Online Order,  │  │  • Resolve /:slug    │
│     Midtrans | Store)     │  │     Midtrans, Store)   │  │  • Template Engine   │
│  • Inbox Pesanan Online   │  │  • Template Registry   │  │  • Cart & Checkout   │
└─────────────┬─────────────┘  └───────────┬────────────┘  └──────────┬───────────┘
              │ Bearer JWT                 │ SuperAdmin JWT           │ Public (No Auth)
              ▼                            ▼                          ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                    EXPRESS BACKEND API (Serverless / Node)                      │
│  ┌────────────────────────┐  ┌──────────────────────┐  ┌─────────────────────┐  │
│  │ /api/tenant/addons/*   │  │ /api/super-admin/    │  │ /api/public/store/  │  │
│  │ /api/tenant/online-    │  │   addons & templates │  │   :slug & :slug/    │  │
│  │   store/*              │  │ • Verify SuperAdmin  │  │   orders            │  │
│  │ • Verify Owner/Admin   │  │ • Manage Entitlement │  │ • IP/Slug RateLimit │  │
│  │ • Evaluate AddonAccess │  │ • Manage Templates   │  │ • Server Price Calc │  │
│  └──────────┬─────────────┘  └──────────┬───────────┘  └──────────┬──────────┘  │
│             └───────────────────────────┼─────────────────────────┘             │
│                                         ▼ (service_role + strict allowlist)     │
└─────────────────────────────────────────┬───────────────────────────────────────┘
                                          ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                       SUPABASE POSTGRESQL (100% ADDITIVE)                       │
│                                                                                 │
│  [TABEL EKSISTING - TIDAK DIUBAH STRUKTUR OPERASIONALNYA]                       │
│   tenants · branches · products · categories · finishings · orders · receivables│
│   tenant_addons (perluasan CHECK constraint -> + 'online_store')                │
│                                                                                 │
│  [TABEL BARU - TERISOLASI & RLS KETAT]                                          │
│   online_store_templates       (Katalog template resmi dari Developer)          │
│   tenant_online_stores         (Konfigurasi toko, slug unik, tema, cabang, WA)  │
│   tenant_online_store_products (Kurasi produk publik -> ref products.id)        │
│   online_store_orders          (Inbox pesanan masuk sebelum konfirmasi ke POS)  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### B. Rancangan Skema Database Aditif (`supabase_stage3_26_online_store_addon.sql`)

Seluruh migrasi bersifat **100% aditif, idempoten (`IF NOT EXISTS`), dan zero-downtime**:

1. **Perluasan `public.tenant_addons`**: Memperbarui CHECK constraint `addon_code` menjadi `('ai_assistant', 'online_order', 'midtrans_gateway', 'online_store')` tanpa mengubah data eksisting.
2. **`public.online_store_templates`**: `code` (PK), `name`, `description`, `category`, `version`, `is_active`, `is_default`, `sort_order`, `supported_presets` (jsonb), `preview_config` (jsonb), `created_at`, `updated_at`. Diisi seed idempoten 3 template awal (`katalog-bersih`, `studio-cetak`, `etalase-cepat`). RLS aktif & `REVOKE ALL` dari `PUBLIC`/`anon`/`authenticated`.
3. **`public.tenant_online_stores`**: `id` (uuid PK), `tenant_id` (UNIQUE FK -> `tenants`), `target_branch_id` (FK -> `branches`), `slug` (UNIQUE lower-case index + CHECK regex `<prefix>-<4-char>`), `slug_locked`, `template_code` (FK -> `online_store_templates`), `theme_preset`, `store_display_name`, `tagline`, `logo_url`, `logo_storage_path`, `banner_url`, `banner_storage_path`, `whatsapp_number`, `pickup_address`, `open_hours`, `is_published`, `is_open`, `closed_message`, `allow_pickup`, `allow_delivery`, `checkout_note`, audit fields, `created_at`, `updated_at`. RLS aktif & `REVOKE ALL` dari `PUBLIC`/`anon`/`authenticated` (100% akses via Express terverifikasi).
4. **`public.tenant_online_store_products`**: `id` (uuid PK), `tenant_id` (FK -> `tenants`), `store_id` (FK -> `tenant_online_stores` CASCADE), `product_id` (FK -> `products` CASCADE), `is_published`, `display_order`, `public_title`, `public_description`, `image_url`, `image_storage_path`, `allow_custom_size`, `min_qty`, `created_at`, `updated_at`, `UNIQUE (store_id, product_id)`, indeks `(store_id, is_published, display_order, id)`. RLS aktif & tertutup dari `anon`.
5. **`public.online_store_orders`**: `id` (uuid PK), `order_code`, `tenant_id` (FK), `branch_id` (FK), `store_id` (FK), `store_slug_snapshot`, `customer_name`, `customer_phone`, `delivery_method`, `delivery_address`, `design_link`, `general_note`, `items_snapshot` (jsonb hasil kalkulasi server), `estimated_total`, `status` (`pending_review` / `confirmed` / `converted_to_pos` / `cancelled`), `linked_pos_order_id`, `handled_by_email`, `handled_at`, `client_ip_hash`, `created_at`, `updated_at`, `UNIQUE (tenant_id, order_code)`, indeks `(tenant_id, branch_id, status, created_at DESC)`. RLS aktif & tertutup dari `anon`.
6. **Graceful Fallback Sebelum Migrasi Dijalankan**: Detektor skema (`isMissingOnlineStoreSchemaError`) memastikan POS, kasir, piutang, Portal Developer, dan 3 add-on eksisting berjalan 100% normal meski migrasi `stage3_26` belum dijalankan; fitur Online Store menampilkan status informatif `schemaNotReady` secara halus tanpa error.

### C. Rencana Implementasi Bertahap

1. **Tahap 1 — Fondasi Database & Shared Contracts**
   - Menyusun migrasi `supabase_stage3_26_online_store_addon.sql` (aditif, idempoten, RLS ketat, seed 3 template awal).
   - Menambahkan kontrak tipe bersama (`online_store` pada `AddonCode`, metadata pembeda 4 add-on, preset warna resmi, utilitas generator/validator slug `nama-tenant-xxxx`, dan tipe `StorefrontViewModel`).
2. **Tahap 2 — Layanan Backend & Endpoint API (Developer, Tenant, Publik)**
   - Memperluas entitlement service agar mendukung 4 add-on (`ai_assistant`, `online_order`, `midtrans_gateway`, `online_store`) dengan *graceful fallback*.
   - Membangun service & endpoint Express: kontrol Super Admin (add-on & katalog template), pengelolaan toko tenant (inisialisasi slug, konfigurasi, upload aset terisolasi, kurasi produk, inbox order), serta endpoint publik `/api/public/store/:slug` & `/api/public/store/:slug/orders` (rate limit + kalkulasi harga server).
3. **Tahap 3 — Portal Developer (Hub 4 Add-on & Katalog Template Resmi)**
   - Menyelaraskan tab Manajemen Add-on untuk 4 add-on dengan label pembeda tegas antara **Online Order** dan **Online Store**, serta menambahkan sub-panel **Katalog Template Resmi & Pantauan Toko**.
4. **Tahap 4 — Workspace Tenant: Hub Terpadu 4 Add-on & Inbox Pesanan Online**
   - Membangun halaman/tab **Add-on** terpadu di Pengaturan yang menyatukan **AI Assistant**, **Online Order**, **Midtrans**, dan **Online Store** secara rapi, menjaga kompatibilitas navigasi lama, dan merapikan tab Notifikasi tanpa menghilangkan fungsi apa pun.
   - Menambahkan panel **Inbox Pesanan Online** di menu Penjualan dengan aksi 1-klik **Salin ke Form Order POS**.
5. **Tahap 5 — Halaman Publik `order.nalamedia.com/<slug>` & 3 Template Resmi**
   - Menambahkan deteksi domain `order.nalamedia.com` (plus rute pratinjau lokal `/store/:slug`) secara *code-split* (`React.lazy`) terisolasi dari sesi POS.
   - Membangun `StorefrontShell` (pencarian, keranjang, detail produk dengan dimensi/finishing, checkout, konfirmasi WhatsApp, dan state 404/tutup/nonaktif) beserta 3 template resmi ringan (`katalog-bersih`, `studio-cetak`, `etalase-cepat`).
6. **Tahap 6 — Verifikasi Build, Uji Regresi & Panduan Cutover DNS**
   - Kompilasi TypeScript/Vite, lint penuh, uji seluruh alur eksisting & skenario edge-case Online Store, serta menyertakan langkah ringkas penambahan domain `order.nalamedia.com` di Vercel & DNS.
