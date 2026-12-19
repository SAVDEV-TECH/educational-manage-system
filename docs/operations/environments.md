# Environments & Operations

| Environment | Purpose |
| --- | --- |
| `local` | Developer workstation with `docker-compose.yml` Postgres 16 + Redis 7 and seeded demo tenants. |
| `development` | Shared integration environment for active feature branches. |
| `staging` | Production-like acceptance environment with Paystack test keys. |
| `production` | Live customer environment with separate secrets, strict RBAC, backups, and alerting. |

## Local Bootstrap
1. Copy `.env.example` to `.env`.
2. Start PostgreSQL and Redis: `docker compose up -d`.
3. Install dependencies: `pnpm install`.
4. Generate Prisma client & run migrations: `pnpm db:generate` then `pnpm db:migrate`.
5. Seed canonical roles, plans, and demo tenants: `pnpm db:seed`.
6. Run integration tests: `pnpm test:integration`.
