# Tender Management System — skeleton

Admin, Sales and Tech roles, an 8-stage tender flow, popups, reminders and GeM bid PDF reading.

```
tender-system/
├── docker-compose.yml          PostgreSQL for the tender system only (port 5440)
├── backend/                    NestJS + Prisma (port 4010)
│   ├── prisma/schema.prisma    all tables
│   ├── prisma/seed.ts          permissions, Admin/Sales/Tech roles, first admin, settings
│   ├── src/auth/               login (JWT), module permissions (permissions.ts), permission guard
│   ├── src/users/              users, employee list, roles & module permissions API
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
    ├── src/app/roles/                  Admin: roles & module permissions (View / Edit per module)
    ├── src/app/harbor.css              Harbor theme stylesheet (unchanged)
    ├── src/app/globals.css             small additions (steps, alerts, dropdowns)
    ├── src/components/AppShell.tsx     Harbor sidebar + top bar (theme toggle, bell, account menu)
    ├── src/components/StagePanels.tsx  forms for stages 2–8
    └── src/components/NotificationBell.tsx  bell + live popup
```

## Access: modules

Access is set per **role**, module by module, on **Administration → Roles & permissions**.
Each module has **View** (see that part of a tender) and **Edit** (do that stage's work). Edit always includes View.

**Which tenders can a role see?** (also on the Roles page)

| Choice | Sees | Default |
|---|---|---|
| All tenders | every tender | Admin |
| Their own + any at their stages | tenders they own or are part of, plus any tender waiting at a stage the role can edit | Tech |
| Only their own | tenders they own or are part of (project team, pre-bid or TEC attendee) | Sales |

Every tender has an **owner**: the Sales person who uploaded it. Admin can change the owner on the tender page.
Sales-step notifications go to the owner. A tender someone can't see is hidden from the list and
returns "not found" if opened by link or acted on.

| Module | View | Edit |
|---|---|---|
| 1 Bid upload | bid details, PDFs | upload bids, correct extracted fields |
| 2 Tech review | Tech decisions | Yes / No / On hold |
| 3 Bid participation | 2IC, CO, pre-bid | fill them in |
| 4 Quotation & TEC details | quoted price, TEC date and venue | enter them |
| 5 Costing | BOM, cost price, margin | enter them |
| 6 Team & Tech TEC attendees | project manager, team | choose them and Tech TEC attendees |
| 7 TEC | TEC attendees, who qualified | Sales TEC attendees, TEC result |
| 8 Final prices | prices, L1/L2/L3 | enter prices |
| 9 Orders | order, delivery date | record the order |
| Users & roles | users and roles | add users, change roles, create/edit roles |

- Built-in roles: **Admin** (always everything, can't be changed), **Sales**, **Tech** (editable, not deletable).
- Custom roles can be created, edited and deleted (when nobody is in them).
- Notifications go to whoever can **edit the next module**, so custom roles are notified too.
- Running `npx prisma db seed` again keeps changes made on the Roles page.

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
| 2 Review | Tech | `/tenders/:id/tech-decision` | Bid participation / Not bidding / On hold | Yes / No / Hold → Sales + Admin; Hold also reminds Tech |
| 3 Bid participation | Sales | `/tenders/:id/bid-prep` (2IC, CO, pre-bid yes/no, attendees) | Quotation | Pre-bid attendees, Admin |
| 3+ Bid documents | Sales | `/tenders/:id/documents` (multipart: type=BID_SUBMISSION, titlesJson, files[]; from bid participation until final prices) | unchanged | Owner, Admin |
| 4 Quotation | Sales | `/tenders/:id/quotation` (quoted price, TEC date/time and venue) | Costing | Tech, Admin |
| 5 Costing | Tech | `/tenders/:id/costing` (BOM + cost price entered by Tech) | Team assignment | Sales (cost + margin), Admin |
| 6 Team | Tech | `/tenders/:id/team` (project manager, team, Tech TEC attendees) | TEC | Project manager + team, Tech TEC attendees, Sales, Admin |
| 7a TEC attendees | Sales | `/tenders/:id/tec-attendees` (Sales TEC attendees; can be updated) | TEC | Sales TEC attendees, Admin |
| 7b TEC result | Sales | `/tenders/:id/tec-result` (did we qualify + why not, every competitor present with qualified yes/no) | Final prices / Disqualified | Admin, Sales, project team, TEC attendees |
| 8 Final prices | Sales | `/tenders/:id/result` (final price for every competitor → L1/L2/L3) | Won / Lost | Admin, Sales, project team |
| 9 Order | Sales | `/tenders/:id/order` (multipart: orderDocument) | Order received | Admin, project manager + team |

Admin is notified at every stage, including On hold. The person who made a change is never notified.
TEC attendees (Tech and Sales) are reminded the day before the TEC. Final prices rank every competitor, qualified or not. Reminder timings are in the `Setting` table.

## Documents

- Bid upload (stage 1): bid document + tech specification (PDF).
- **Bid documents** (after Tech says Yes): Sales uploads as many as needed, each with a type
  matching what GeM drone bids ask for: Technical bid (BoQ compliance), Experience, Past performance,
  Bidder turnover, OEM authorisation / declaration, OEM annual turnover, Make in India Class-1 local
  content certificate, DPIIT startup recognition, Udyam (MSE), land-border country declaration
  (GFR 144(xi)), no land-border-country components undertaking, not banned / debarred undertaking,
  GST / PAN / incorporation, ISO 9001:2015, drone type certificate (QCI) and UIN, warranty undertaking /
  price break-up, or Other. PDF, Word, Excel, JPG, PNG, ZIP; 25 MB each; 20 per upload. Allowed from
  bid participation until the final prices; wrong files can be removed in that time.
- **TEC documents** (optional, at the TEC): minutes, letters, competitor sheets.
- Every document opens through a 5-minute signed link (`GET /tenders/:id/documents/:docId/link`),
  only for people who can see the tender and that document's module.

## Still to do (marked `TODO` in the code)

- Tune `gem-parser.ts` against real GeM bid PDFs
- AI fallback for fields the parser misses
- Email sending (Resend or SES)
- Role management screen (create custom roles and tick permissions)
- Calendar view of reminders on the dashboard

## Tests

```bash
cd backend && npx tsx --test test/workflow.test.ts
```
