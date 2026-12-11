# Runbook: Migration dan Rollback

## Prinsip

- Migration dimiliki service pemilik database.
- Job migration berjalan terkontrol sebelum rollout, bukan di command start
  setiap replica.
- Migration harus backward compatible agar image lama masih dapat berjalan
  saat rollback (pola expand/contract).

## Menjalankan migration

Lokal:

```powershell
pnpm db:deploy
```

Docker Compose: service `migrations` berjalan otomatis dan harus selesai
(`service_completed_successfully`) sebelum service domain start.

Production:

1. Build image service yang berubah.
2. Jalankan migration job dengan image/version yang sama.
3. Pastikan job sukses.
4. Rollout service dan tunggu `/ready`.
5. Jika readiness gagal, rollback image.

## Membuat migration baru

```powershell
pnpm --filter @jasakita/order-service db:migrate
```

Review SQL yang dihasilkan sebelum commit. Jangan mengedit migration yang sudah
diterapkan di environment lain.

## Rollback aplikasi

1. Hentikan rollout.
2. Deploy ulang image versi sebelumnya untuk service terkait.
3. Verifikasi `/health` dan `/ready`.
4. Periksa log dan metrics/queue.

Jika schema sudah berubah:

- Perubahan additive aman untuk image lama.
- Rename/drop kolom harus dua tahap: deploy kode yang tidak memakai kolom lama,
  baru drop pada rilis berikutnya.

## Rollback data

Jangan melakukan restore database penuh tanpa persetujuan. Untuk insiden data,
gunakan backup terakhir dan koordinasikan dengan seluruh service yang
mengonsumsi event, karena restore dapat menyebabkan event terkirim ulang.
