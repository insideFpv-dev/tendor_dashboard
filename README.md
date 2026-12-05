# Tender Management System — skeleton

Admin, Sales and Tech roles, an 8-stage tender flow, popups, reminders and GeM bid PDF reading.

```
tender-system/
├── docker-compose.yml          PostgreSQL for the tender system only (port 5440)
├── backend/                    NestJS + Prisma (port 4010)
│   ├── prisma/schema.prisma    all tables
│   ├── prisma/seed.ts          permissions, Admin/Sales/Tech roles, first admin, settings
│   ├── src/auth/               login (JWT), permissions list, permission guard
│   ├── src/users/              users, employee list, custom roles (later)
│   ├── src/documents/          S3/R2 storage, GeM bid PDF reader (gem-parser.ts)
│   ├── src/tenders/            the 8 stages
│   │   ├── workflow.ts         which status each stage runs from/to, L1 ranking, Won/Lost rule
│   │   ├── tenders.service.ts  stage logic + who gets notified at each step
│   │   └── tenders.module.ts   API routes, each guarded by a permission
│   ├── src/notifications/      in-app notifications + live popups (Socket.io)
│   ├── src/reminders/          scheduled reminders (on-hold review, bid end, pre-bid, TEC, delivery)
│   └── test/workflow.test.ts   tests for parsing, ranking, delivery date
└── frontend/                   Next.js + Harbor theme (MIT, see THIRD_PARTY_LICENSES.md) in its own colours, port 3010
    ├── src/app/page.tsx              dashboard with status tabs
    ├── src/app/tenders/new/          Stage 1: upload 2 PDFs, review extracted fields
    ├── src/app/tenders/[id]/         tender page + current stage action
    ├── src/app/users/                  Admin: add users, change role, activate/deactivate
    ├── src/app/harbor.css              Harbor theme stylesheet (unchanged)
    ├── src/app/globals.css             small additions (steps, alerts, dropdowns)
    ├── src/components/AppShell.tsx     Harbor sidebar + top bar (theme toggle, bell, account menu)
    ├── src/components/StagePanels.tsx  forms for stages 2–8
    └── src/components/NotificationBell.tsx  bell + live popup
```

## Ports

The tender system shares nothing with the vendor dashboard (8080, 8000, 5432, 6379):

| Part | Port | Docker name |
|---|---|---|
| PostgreSQL | 5440 | container `tender-postgres`, network `tender-net`, volume `tender-pgdata` |
| Backend API | 4010 | |
| Frontend | 3010 | |

## Run locally

```bash
docker compose up -d                       # PostgreSQL on port 5440 (container tender-postgres)

cd backend
cp .env.example .env                       # set JWT_SECRET, S3 keys, admin login
npm install
npx prisma migrate dev --name init
npx prisma db seed
npm run start:dev                          # http://localhost:4010/api

cd ../frontend
cp .env.example .env.local
npm install
npm run dev                                # http://localhost:3010
```

Log in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`, then add Sales and Tech users from
**Administration → Users** in the sidebar.

## The flow in the code

| Stage | Who | Route (POST unless noted) | Status after | Notified |
|---|---|---|---|---|
| 1 Upload | Sales | `/tenders` (multipart: bidDocument, techSpec), `PATCH /tenders/:id`, `/tenders/:id/send-to-tech` | Pending tech review | Tech, Admin |
| 2 Review | Tech | `/tenders/:id/tech-decision` | Bid preparation / Not bidding / On hold | Yes / No / Hold → Sales + Admin; Hold also reminds Tech |
| 3 Bid prep | Sales | `/tenders/:id/bid-prep` | Quotation | Pre-bid attendees, Admin |
| 4 Quotation | Sales | `/tenders/:id/quotation` | Costing | Tech, Admin |
| 5 Costing | Tech | `/tenders/:id/costing` (BOM + cost price entered by Tech) | Team assignment | Sales (cost + margin), Admin |
| 6 Team | Tech | `/tenders/:id/team` | Result awaited | Project manager + team, Admin |
| 7 Result | Sales | `/tenders/:id/result` | Won / Lost / Disqualified | Admin, Sales, project team |
| 8 Order | Sales | `/tenders/:id/order` (multipart: orderDocument) | Order received | Admin, project manager + team |

Admin is notified at every stage, including On hold. The person who made a change is never notified. Reminder timings are in the `Setting` table.

## Still to do (marked `TODO` in the code)

- Tune `gem-parser.ts` against real GeM bid PDFs
- AI fallback for fields the parser misses
- Email sending (Resend or SES)
- Signed URLs to view PDFs in the browser
- Role management screen (create custom roles and tick permissions)
- Calendar view of reminders on the dashboard

## Tests

```bash
cd backend && npx tsx --test test/workflow.test.ts
```
