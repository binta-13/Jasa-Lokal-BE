# Runbook: Local Development

## Prasyarat

- Node.js 20+
- pnpm 10 (melalui corepack)
- Docker Desktop

## Docker Desktop

Compose membutuhkan Docker Engine, bukan hanya CLI. Docker Desktop memakai
backend WSL2 secara default dan bisa memakai `docker-vmm` tanpa WSL. Keduanya
membutuhkan fitur Windows berikut (aktifkan lewat PowerShell **as Administrator**,
lalu reboot):

```powershell
Enable-WindowsOptionalFeature -Online -FeatureName VirtualMachinePlatform -All
Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All
```

Tanpa `HypervisorPlatform`, Docker VMM berstatus running tetapi container gagal
start dengan error `EOF` di `.../containers/<id>/start`.

Ganti backend lewat `Settings > General`, atau hentikan Docker Desktop lalu set
`EngineTypeWindows` (`"wsl2"` / `"docker-vmm"`) pada
`%APPDATA%\Docker\settings-store.json`:

```powershell
& "C:\Program Files\Docker\Docker\DockerCli.exe" -Shutdown
```

Pastikan juga `C:\Program Files\Docker\Docker\resources\bin` ada di `PATH` agar
helper `docker-credential-desktop` bisa dipakai saat menarik image.

## Setup

```powershell
corepack enable
pnpm install
Copy-Item .env.example .env
pnpm db:generate
```

## Menjalankan seluruh stack

```powershell
docker compose up --build
```

API tersedia di `http://localhost:4000`. Hanya gateway yang mem-publish port ke
host; service domain berada di network `app` internal.

Port infrastruktur sengaja di-bind ke loopback:

| Service | URL |
|---|---|
| PostgreSQL | `127.0.0.1:5432` |
| Redis | `127.0.0.1:6379` |
| RabbitMQ AMQP | `127.0.0.1:5672` |
| RabbitMQ management | http://127.0.0.1:15672 |
| MinIO API | `127.0.0.1:9000` |
| MinIO console | http://127.0.0.1:9001 |

## Infrastructure saja

```powershell
docker compose up -d postgres redis rabbitmq minio
pnpm db:generate
pnpm db:migrate
pnpm dev:gateway
pnpm dev:auth
# jalankan service lain di terminal terpisah sesuai kebutuhan
```

MinIO tidak lagi mempublikasikan image komunitas di Docker Hub, jadi compose
memakai rebuild komunitas dari rilis terakhir. Ganti lewat `MINIO_IMAGE` bila
memakai registry mirror atau object storage terkelola.

## Database

Setiap service memakai role dan database sendiri (lihat `infra/postgres/init.sql`).
Role hanya dapat `CONNECT` ke database miliknya.

Migration:

```powershell
pnpm db:migrate   # development, membuat migration baru
pnpm db:deploy    # menerapkan migration yang sudah ada
```

`infra/postgres/init.sql` hanya dijalankan saat volume Postgres baru. Jika
volume lama dibuat sebelum service/role baru ditambahkan:

```powershell
docker compose down -v   # menghapus data lokal
docker compose up --build
```

## Cek kesehatan

```powershell
curl http://localhost:4000/health
docker compose ps
docker compose logs -f auth-service
```

## Catatan credential

Password di `.env.example`, `docker-compose.yml`, dan `infra/postgres/init.sql`
adalah default lokal. Jangan dipakai di staging/production; gunakan secret
manager dan rotasi credential per service.
