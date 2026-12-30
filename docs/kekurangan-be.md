# Kekurangan Backend

Daftar bug dan fitur yang belum ada di backend JasaKita. Audit awal berdasarkan
kode pada commit `8672867` (29 Desember 2026), status diperbarui mengikuti
branch `develop` (Desember 2026).

**Integrasi Midtrans ditahan dulu.** Jangan dikerjakan sampai ada keputusan
lanjut; cakupannya dicatat di [bagian terakhir](#ditahan-midtrans).

Prioritas:

- **P0**: data salah, uang bisa tersangkut, atau layanan bisa terganggu.
  Selesaikan sebelum dipakai pengguna nyata.
- **P1**: alur utama belum lengkap.
- **P2**: perapian dan kesiapan operasional.

Tanda **(teruji)** berarti gejalanya sudah dilihat langsung di stack lokal.
Sisanya disimpulkan dari kode.

Kolom **Tiket** berisi nomor JK yang sesuai. Tanda `-` berarti belum ada tiket yang
diketahui untuk temuan itu.

## Ringkasan

| ID | Kekurangan | Service | Tiket | Prioritas | Status |
|---|---|---|---|---|---|
| [B1](#b1) | ID bukan UUID menghasilkan 500 dan bisa memutus service | semua, gateway | - | P0 | Sebagian |
| [B2](#b2) | Layanan baru tampil tanpa nama provider dan kota di search | search | JK-19 | P0 | Sebagian |
| [B3](#b3) | Order batal tidak diteruskan ke payment | order, payment | JK-22 | P0 | Belum |
| [B4](#b4) | Order yang tidak dibayar tidak pernah kedaluwarsa | order | JK-22 | P0 | Belum |
| [B5](#b5) | Rate limit berlaku global di production | gateway | - | P0 | Sebagian |
| [B6](#b6) | Pesan gagal masuk ke semua DLQ | service-kit | - | P0 | Selesai (perlu migrasi RabbitMQ) |
| [B7](#b7) | `/metrics` terbuka untuk publik | gateway, semua | - | P0 | Selesai |
| [B8](#b8) | Provider yang ditolak tetap muncul di search dan catalog | provider, search, catalog | - | P0 | Sebagian |
| [B9](#b9) | Kategori layanan tidak divalidasi | catalog | - | P1 | Sebagian |
| [B10](#b10) | Perubahan profil provider tidak sampai ke search | provider, search | - | P1 | Selesai |
| [F1](#f1) | Notifikasi order ke provider dan status order | notification, order | - | P1 | Belum |
| [F2](#f2) | Jadwal provider tidak dicek saat order | provider, order | JK-23 | P1 | Belum |
| [F3](#f3) | Reset password, verifikasi email, ubah profil | auth | - | P1 | Belum |
| [F4](#f4) | Alur admin dan pengajuan ulang provider | auth, provider | JK-39 | P1 | Belum |
| [F5](#f5) | Upload gambar | catalog, auth | JK-12 | P1 | Belum |
| [F6](#f6) | Provider tidak bisa melihat layanan nonaktifnya | catalog | - | P1 | Sebagian |
| [F7](#f7) | Harga per jam dihitung sebagai satu jam | order | - | P1 | Belum |
| [F8](#f8) | Nama customer kosong di order | order | - | P1 | Belum |
| [F9](#f9) | Pencarian teks lengkap dan pilihan urutan | search | JK-19 | P1 | Belum |
| [F10](#f10) | Moderasi ulasan dan laporan | review, admin | JK-39 | P1 | Belum |
| [F11](#f11) | Isi awal kategori dan data contoh | catalog, semua | JK-08, JK-41 | P1 | Belum |
| [F12](#f12) | Filter jarak, index, dan cache Redis | search, provider | JK-20 | P2, boleh ditunda | Belum |
| [F13](#f13) | Chat | belum ada | JK-34 | P2, boleh ditunda | Belum |
| [O1](#o1) | Integration test tidak dijalankan di CI | CI | - | P1 | Belum |
| [O2](#o2) | Deploy tidak menunggu CI dan lolos saat sebagian service mati | CI/CD | - | P1 | Belum |
| [O3](#o3) | Backup database belum ada | infra | JK-42 | P1 | Belum |
| [O4](#o4) | Outbox belum aman untuk lebih dari satu replica | service-kit | - | P2 | Belum |
| [O5](#o5) | Data lama tidak pernah dibersihkan | semua | - | P2 | Belum |
| [O6](#o6) | Sentry, alerting, dan replay DLQ belum ada | infra | JK-42 | P2 | Belum |
| [O7](#o7) | Dokumentasi tidak sesuai kode | docs | - | P2 | Sebagian |
| [O8](#o8) | Dokumen OpenAPI dan Swagger belum ada | contracts, gateway | JK-04, JK-41 | P1 | Belum |

## Bug

### B1

**ID bukan UUID menghasilkan 500 dan bisa memutus service (teruji).**
`GET /api/v1/catalog/services/abc` mengembalikan 500, seharusnya 400 atau 404.
Parameter ID diteruskan ke Prisma tanpa validasi. Pola yang sama ada di endpoint
`:id` order, payment, review, dan notification, serta verifikasi provider.
`GET /provider/:id` sudah memvalidasi.

Dampaknya lebih besar dari sekadar kode status. Gateway menghitung setiap 500
sebagai kegagalan (`apps/api-gateway/src/proxy.ts:68`), dan circuit terbuka setelah
5 kegagalan berturut-turut selama 30 detik. Jadi siapa pun dapat memutus akses
catalog untuk semua orang dengan beberapa request salah, tanpa login.

**Status: sebagian.** Guard UUID sudah dipasang di route order/payment/review/notification
(`packages/service-kit/src/uuid-guard.ts`) dan di catalog/verification provider
(`isUuid` / `uuidPattern`). ID invalid pada endpoint tersebut kini 400 dan tidak
memicu circuit breaker.

- Sisa: audit menyeluruh parameter/query ID pada seluruh service, dan satukan
  validasi (termasuk `GET /provider/:id` yang masih mengembalikan 404 untuk ID non-UUID).
- Selesai jika: semua parameter dan query ID tervalidasi, ID tidak valid menghasilkan 4xx,
  dan circuit tetap tertutup.

### B2

**Layanan baru tampil tanpa nama provider dan kota di search (teruji).**
`indexService` tidak mengambil data provider saat membuat baris baru
(`apps/services/search-service/src/modules/search/infrastructure/prisma-search.repository.ts:51`).
Nama dan kota hanya terisi saat event persetujuan provider diproses, padahal
layanan biasanya dibuat setelah provider disetujui. Akibatnya filter kota dan
pencarian nama provider tidak menemukan layanan tersebut. Rating juga 0 sampai ada
ulasan berikutnya.

**Status: sebagian.** `indexService` kini menyalin `providerName`, `city`,
`ratingAvg`, `ratingCount` dari `SearchProvider` saat upsert dan mengabaikan event
catalog yang lebih lama dari `sourceUpdatedAt`.

- Sisa: backfill baris `SearchService` lama yang masih kosong nama/kota/rating
  (perbaikan hanya berlaku untuk event baru).

### B3

**Order batal tidak diteruskan ke payment.**
Tidak ada service yang mendengarkan `order.cancelled.v1`, dan penolakan provider
(`REJECT`) hanya menghasilkan `order.status-changed.v1`. Akibatnya:

- Order dibatalkan sebelum dibayar: payment tetap `PENDING` dan masih bisa
  menjadi `PAID`. Order-service lalu mengabaikan event pembayaran itu
  (`prisma-order.repository.ts:148`), jadi uang masuk tanpa order aktif.
- Order dibatalkan atau ditolak setelah dibayar: tidak ada catatan bahwa dana harus
  dikembalikan.
- Pembatalan dan pembayaran yang bersamaan bisa saling menimpa, karena
  `applyPaymentResult` mengubah status tanpa memeriksa status sebelumnya
  (`prisma-order.repository.ts:155`).

Perbaikan yang bisa dikerjakan tanpa Midtrans:

- Tutup payment `PENDING` saat order batal.
- Tandai payment `PAID` yang perlu refund, termasuk pembayaran yang datang terlambat.
- Terbitkan event untuk order yang ditolak.
- Periksa status sebelumnya saat menerapkan hasil pembayaran.

Proses refund ke payment gateway ikut ditahan.

### B4

**Order yang tidak dibayar tidak pernah kedaluwarsa.**
Event `EXPIRE` ada di state machine, tetapi tidak ada yang memicunya. Order
`PENDING_PAYMENT` bertahan selamanya, termasuk setelah jadwalnya lewat. Order `PAID`
yang tidak ditanggapi provider juga tidak punya batas waktu.

- Perbaikan: simpan batas waktu pembayaran dan jalankan job berkala di order-service.
- Perlu diputuskan: lama batas pembayaran dan batas respons provider.

### B5

**Rate limit berlaku global di production.**
Gateway tidak memakai `trustProxy`, sehingga di belakang Caddy semua pengguna
terbaca sebagai satu IP. Dengan contoh konfigurasi `RATE_LIMIT_MAX=120`, seluruh
pengguna berbagi 120 request per menit. `setup-vps.sh` menaikkannya menjadi 1200,
tetapi batasnya tetap global.

Login juga tidak punya batas sendiri, jadi percobaan tebak password hanya dibatasi
oleh limit umum ini.

**Status: sebagian.** Gateway mendukung `TRUST_PROXY` (default `false`) dan
`AUTH_RATE_LIMIT_WINDOW_MS` / `AUTH_RATE_LIMIT_MAX` untuk `/auth/login|register|refresh`.

- Sisa: set `TRUST_PROXY=true` (atau daftar IP proxy tepercaya) di deploy,
  tambahkan limit per email, dan pindahkan counter ke Redis bila gateway >1 replica.

### B6

**Pesan gagal masuk ke semua DLQ.**
Setiap DLQ di-bind ke exchange yang sama dengan pola `#`
(`packages/service-kit/src/broker.ts:182`). Binding ini sudah dicek di RabbitMQ
lokal untuk kesembilan DLQ. Satu pesan gagal akan disalin ke semuanya, sehingga
antrean asalnya tidak jelas dan replay bisa mengirim pesan ke service yang salah.

**Status: selesai di kode.** Binding DLQ memakai routing key `dlq.<queue>` dan
queue utama memakai `deadLetterRoutingKey` yang sama.

- Sisa operasional: migrasi RabbitMQ yang sudah berjalan — hapus binding `#` lama
  dan recreate queue/argumen yang tidak bisa diubah in-place.

### B7

**`/metrics` terbuka untuk publik (teruji di lokal).**
`GET /metrics` di gateway dan `GET /api/v1/<service>/metrics` dapat dibuka tanpa
login. Caddy meneruskan semua path, jadi hal yang sama berlaku di production.

**Status: selesai.** Gateway melindungi `/metrics` dan `/api/v1/<service>/metrics`
dengan `METRICS_TOKEN` (Bearer / `x-metrics-token`); jika token tidak diset,
path tersebut mengembalikan 404. Scraping sebaiknya tetap dari jaringan internal.

### B8

**Provider yang ditolak tetap muncul di search dan catalog.**
Admin dapat mengubah provider `VERIFIED` menjadi `REJECTED`, tetapi hanya
notification-service yang memproses `provider.profile-rejected.v1`. Di search,
`verified` tetap `true` dan layanannya tetap tampil. Pembuatan order memang ditolak,
jadi customer baru tahu di langkah terakhir.

Catalog juga tidak memeriksa status verifikasi saat layanan dibuat
(`apps/services/catalog-service/src/index.ts:208`), sehingga provider `PENDING` dapat
menampilkan layanan ke publik.

**Status: sebagian.** Search memproses `provider.profile-rejected.v1` (menandai
provider tidak verified dan menonaktifkan service di read model); catalog menolak
pembuatan layanan bila provider belum `VERIFIED`.

- Sisa: `GET /catalog/services` dan `GET /catalog/services/:id` belum memfilter
  verifikasi provider secara langsung; untuk data lama, jalankan ulang sinkronisasi
  event atau backfill read model.

### B9

**Kategori layanan tidak divalidasi.**
Kode menangkap error foreign key `P2003` (`catalog-service/src/index.ts:245`), tetapi
tabel `Service` tidak punya foreign key ke `Category`. Layanan dengan `categoryId`
yang tidak ada akan tersimpan.

**Status: sebagian.** `categoryId`, `providerId`, `parentId`, dan `id` kini
divalidasi UUID di catalog, sehingga input invalid ditolak 400.

- Sisa: relasi/foreign key database dan migration setelah membersihkan data yang
  tidak cocok (`Service.categoryId`, `ServiceImage.serviceId`, `Category.parentId`).

### B10

**Perubahan profil provider tidak sampai ke search.**
`PATCH /provider/me` tidak menerbitkan event, jadi perubahan nama atau kota tidak
muncul di hasil pencarian.

**Status: selesai.** `PATCH /provider/me` menerbitkan
`provider.profile-updated.v1` lewat outbox; search memperbarui nama/kota di
`SearchProvider` dan `SearchService`.

## Fitur yang belum ada

### F1

**Notifikasi order.** Saat ini hanya customer yang mendapat notifikasi order, dan
hanya saat order dibuat dan selesai.

- Provider tidak diberi tahu soal order baru, order yang sudah dibayar, pembatalan,
  atau ulasan baru.
- Customer tidak diberi tahu saat pembayaran berhasil atau saat order diterima,
  ditolak, atau dibatalkan.
- Event order hanya membawa `providerId`, bukan ID user provider. Data ini perlu
  ditambahkan sebagai field opsional atau lewat event versi baru.
- Notifikasi hanya tersedia di aplikasi. Email dan push belum ada.
- Belum ada endpoint untuk menandai semua notifikasi sebagai dibaca.

### F2

**Jadwal provider.** Availability bisa disimpan, tetapi belum dipakai:

- Tidak tampil di `GET /provider/:id`, jadi customer tidak bisa melihatnya.
- Pembuatan order hanya memeriksa bahwa jadwal ada di masa depan.
- Dua order pada jam yang sama untuk satu provider tetap diterima.
- Format jam tidak divalidasi, dan slot yang tumpang tindih diterima.
- Durasi pekerjaan dan zona waktu belum ditentukan.

### F3

**Akun.** Yang belum ada di auth-service:

- Lupa password dan ganti password.
- Verifikasi email.
- Ubah nama, nomor telepon, dan avatar.
- Keluar dari semua perangkat.
- Hapus akun.

### F4

**Admin dan verifikasi provider.**

- Akun admin hanya bisa dibuat dengan mengubah database langsung.
- Tidak ada endpoint daftar provider `PENDING`, jadi admin harus sudah tahu ID-nya.
  Bersama [F10](#f10), ini menahan JK-43.
- Alasan penolakan hanya dikirim lewat event, tidak disimpan di profil.
- Provider yang ditolak tidak bisa mengajukan ulang: `/apply` menghasilkan 409 dan
  `PATCH /me` tidak mengubah status.
- Tidak ada upload dokumen identitas untuk dasar verifikasi.
- Admin tidak punya daftar semua order atau pengguna.
- Kategori hanya bisa dibuat, belum bisa diubah atau dihapus.

### F5

**Upload gambar.** Tabel `ServiceImage` dan kolom `avatarUrl` ada, tetapi tidak ada
endpoint yang mengisinya. Ini menahan foto layanan (JK-18). MinIO tersedia di compose lokal, tetapi tidak dipakai kode
dan tidak ada di compose production.

### F6

**Layanan nonaktif.** `GET /catalog/services` hanya mengembalikan layanan aktif,
termasuk untuk pemiliknya. Setelah dinonaktifkan, layanan tidak bisa ditemukan lagi
untuk diaktifkan kembali. Perlu endpoint daftar layanan milik sendiri.

**Status: sebagian.** Endpoint `GET /catalog/services/mine?includeInactive=true`
sudah ditambahkan untuk pemilik provider.

- Sisa: pagination pada daftar layanan, dan `PATCH` untuk `categoryId` / `priceType`.

### F7

**Harga per jam.** Untuk layanan `HOURLY`, total order sama dengan harga satu jam
karena request order tidak punya jumlah jam (`create-order.usecase.ts:47`).

### F8

**Nama customer di order.** Kolom `customerNameSnapshot` tidak pernah diisi, jadi
provider tidak tahu siapa pemesannya. Ulasan juga hanya menyimpan ID customer.

### F9

**Pencarian teks dan urutan.** Search-service hanya mencocokkan potongan teks apa adanya.
Salah ketik, urutan kata yang berbeda, dan relevansi belum ditangani. Urutan hasil juga
tetap, yaitu rating lalu yang terbaru, tanpa parameter untuk mengubahnya.

- Perbaikan: pakai full-text search PostgreSQL (`pg_trgm` untuk salah ketik), dan
  tambahkan parameter urutan, misalnya harga, rating, dan terbaru.
- Filter kategori, kota, dan harga sudah ada, tetapi filter kota baru akurat setelah
  [B2](#b2) diperbaiki.

### F10

**Moderasi ulasan dan laporan.** Ulasan langsung tampil dan tidak bisa disembunyikan
atau dihapus oleh admin. Pengguna juga belum bisa melaporkan ulasan, layanan, atau
provider, dan tabel laporan belum ada. Bagian ini menahan JK-43.

- Perhatian: rating provider dan search hanya bertambah dari `review.created.v1`.
  Menyembunyikan ulasan memerlukan event baru agar rating ikut dihitung ulang.

### F11

**Data awal.** Repo tidak punya script seed, jadi database online akan kosong setelah
deploy pertama.

- Kategori (JK-08): wajib ada di semua lingkungan, karena provider memerlukannya untuk
  membuat layanan. Script harus aman dijalankan ulang.
- Data contoh (JK-41): 30 provider beserta layanannya. Pisahkan dari seed kategori agar
  tidak masuk ke production tanpa sengaja.
- Search diisi lewat event. Data contoh yang ditulis langsung ke database tidak akan
  muncul di pencarian, jadi buat lewat API atau terbitkan event-nya juga.

### F12

**Filter jarak, index, dan cache (boleh ditunda).** Koordinat disimpan di profil
provider, tetapi tidak dikirim ke search, jadi filter dan urutan jarak belum bisa dibuat.
Index yang ada tidak membantu pencarian potongan teks. Redis belum dipakai kode dan tidak
ada di compose production.

- Index teks sebaiknya dikerjakan bersama [F9](#f9).
- Cache bisa menunggu sampai ada data beban nyata.

### F13

**Chat (boleh ditunda).** Service, tabel, dan endpoint chat belum ada. Ini menahan UI chat
(JK-36). Sebelum mulai, putuskan apakah chat hanya tersedia untuk order yang aktif dan
apakah memakai WebSocket atau polling. Gateway saat ini belum mendukung WebSocket.

## Operasional

### O1

**Integration test tidak dijalankan di CI.** Script `test:integration` ada di enam
service, tetapi `ci.yml` hanya menjalankan unit dan contract test. Auth dan catalog
belum punya integration test, dan endpoint-nya belum diuji. Test alur penuh dari
register sampai ulasan juga belum ada.

### O2

**Deploy.**

- `deploy.yml` berjalan pada push ke `main` tanpa menunggu CI selesai.
- Gateway `/ready` mengembalikan 200 selama masih ada satu service yang siap
  (`apps/api-gateway/src/app.ts:171`). Pemeriksaan setelah deploy bisa lolos walau
  sebagian besar service mati.
- Rollback masih manual.

### O3

**Backup database.** Tidak ada backup terjadwal maupun panduan restore. Semua
database berada di satu volume pada satu VPS.

### O4

**Outbox.** Baris tidak dikunci saat dibaca, sehingga beberapa replica dapat
menerbitkan event yang sama dan urutannya tidak terjamin. Tidak ada batas percobaan:
20 baris tertua yang terus gagal akan menahan event setelahnya.

### O5

**Data lama.** `OutboxEvent` yang sudah terkirim, `ProcessedEvent`, dan refresh token
kedaluwarsa tidak pernah dihapus.

### O6

**Pemantauan.** Health check, metrics, dan tracing sudah ada di kode. Sentry atau pelacak
error sejenis belum dipasang, dan production belum punya collector, dashboard, atau alert.
Replay DLQ masih manual lewat RabbitMQ Management, sedangkan compose production memakai
image tanpa management UI.

### O7

**Dokumentasi dan sisa kode.**

**Status: sebagian.** `docs/api.md`, `docs/architecture.md`, dan dokumen ini sudah
diselaraskan dengan kode terbaru (endpoint provider/catalog/metrics, cookie auth,
DLQ per antrean, perlindungan metrics).

- Sisa: `README.md` masih memuat path rusak (`pps/...`) dan endpoint yang salah,
  misalnya `/api/v1/search/services` yang seharusnya `/api/v1/search/search/services`.
- ADR-0007 masih menyatakan metrics dan tracing belum ada.
- `auth-service/src/auth/refresh-token.ts` tidak dipakai.
- Redis dijalankan di lokal, tetapi tidak dipakai kode.

### O8

**OpenAPI dan Swagger.** Kontrak API baru tersedia sebagai schema Zod di
`packages/contracts`. Dokumen OpenAPI (JK-04) dan halaman Swagger (JK-41) belum ada.

- Hasilkan OpenAPI dari schema Zod agar keduanya tidak berbeda.
- Provider dan catalog masih memvalidasi input secara manual di `src/index.ts`. Pindahkan
  ke schema Zod dulu supaya dokumennya sesuai perilaku API.

## Urutan pengerjaan yang disarankan

Selesai/sebagian dari paket pertama: B1 (guard utama), B5 (opsi `TRUST_PROXY` +
limit auth), B6 (kode DLQ), B7 (token metrics), B2/B8/B10 (sinkronisasi search),
B9 (validasi UUID), F6 (`/services/mine`), dan O7 (docs utama).

1. **B3, B4**: siklus order dan payment (P0 tersisa). Selesaikan sebelum Midtrans dilanjutkan.
2. **B1, B2, B5, B8, B9 sisa**: audit UUID menyeluruh, backfill search, konfigurasi proxy
   di deploy, filter provider verified di catalog, dan migration foreign key.
3. **B6 sisa**: migrasi binding/argumen RabbitMQ untuk lingkungan yang sudah berjalan.
4. **O1, O2, O3**: integration test CI, deploy yang menunggu CI + `/ready` ketat, backup DB.
5. **F11** (kategori) sebelum database online dipakai, lalu **F5** karena menahan JK-18.
6. **F1, F2, F4, F10**: alur provider dan admin.
7. **F3, F6 sisa, F7, F8, F9, O8**, dan sisanya sesuai kebutuhan produk. **F12** dan
   **F13** boleh ditunda.

## Ditahan: Midtrans

**Status: ditahan, jangan dikerjakan dulu.** Kode saat ini memakai
`PAYMENT_PROVIDER=mock`. Payment dibuat otomatis dari event order, dan statusnya hanya
berubah lewat webhook internal. Selama ditahan, pengguna belum bisa membayar sungguhan.

Cakupan saat dilanjutkan:

- Membuat transaksi pembayaran dan mengirim token atau URL-nya ke frontend.
- Menerima notifikasi Midtrans (JK-31). Format dan signature-nya berbeda dari webhook internal
  yang memakai header `x-payment-signature`.
- Memetakan status Midtrans ke status payment.
- Mengecek status transaksi secara berkala untuk notifikasi yang tidak sampai.
- Menjalankan refund untuk payment yang ditandai pada B3.
- Memisahkan kredensial sandbox dan production.
