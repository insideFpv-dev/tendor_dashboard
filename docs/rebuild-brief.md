# Tender Dashboard rebuild – Claude prompt for developer

Dec 6, 2026 · @Oasis

## How to use this

Open Claude Code in the Tender Dashboard repository (frontend on port 3010, API on port 4010) and paste everything from **Prompt starts here** to the end of this document as the first message. Work through it in the delivery order in Part H, one phase per pull request. The screens to match are in the [Tender Dashboard mockups](https://claude.ai/artifact/Ksj8KJ3HxedyZ7dSFADtX1); export screenshots of them into the repo (for example docs/mockups/) so Claude can look at them while it builds.

**Prompt starts here**

## Status — checked on the live app, 8 Dec 2026

Checked at http://10.0.28.69:3010 signed in as a Sales user, by opening every page and reading the app's code. There was no bid data visible to that user, so screens were not tested with real records. **Do not redo anything under Done**; work through Still to do, then the checks under Not checked yet.

### Done

- [x] Module menu and pages: My Work, Bids (List and Kanban), Tech Desk, Evaluation, Supply Orders, Customers, Competitors, Calendar, Documents, Company Documents, Employee Documents, Reports, Roles, Users, Settings.

- [x] Bid page with the 16 steps (Upload, Feasibility, Cost Price, Apply on GeM, Pre-bid, TEC Team, Competitors, Clarifications and Who Qualified, Reverse Auction and Final Prices, Result, Supply Order, ePBG, Delivery, ATP, CRAC & Invoice, Payment). "Can we do it?" is renamed Feasibility. A Check Details stage was added on the Bids list.

- [x] Results: Won, Won (matched L1), Lost, Disqualified, No-bid, Cancelled by buyer. Matching offer, TEC result with representation, clarification queries, reverse auction, corrigendum documents, EMD exempt notice.

- [x] Owner and co-workers on bids, Change owner, and bulk change of owner or team from the Bids list.

- [x] Supply order: consignments, delivery-period extensions with LD % and amount, deductions and TDS, ePBG, warranty, performance certificate, acceptance letter with the Canva format link, ERPNext Deliverables BOM, quantity changes.

- [x] ATP: "Scan with camera" upload, calendar invite note, and "ID for Entry Pass" on TEC and ATP teams.

- [x] Employee Documents: Aadhaar stored as the last 4 digits only, access log, blocked for Sales.

- [x] Company Documents with expiry status and a 30-day reminder.

- [x] Roles and permissions: per-role settings including the workflow strip permission, two-step login, temporary access, permission log, View as, duplicate role and special actions. Roles, Users and Settings are blocked for Sales.

- [x] Import past bids, with undo.

- [x] Daily Summary Email and reminder/escalation settings in Settings.

- [x] Reports: win rate with cancelled bids excluded, upload-to-win funnel, loss reasons.

- [x] Title case on page titles, tabs and the menu. Dark mode was added as well.

### Still to do

- [ ] Sidebar width: 208 px. It is still 256 px.

- [ ] Replace the × in the sidebar with a ☰ button that collapses the sidebar to a 60 px icon strip (names as tooltips, active item still red) and expands it again; keep remembering the choice per user.

- [ ] Remove the left group-by panel (Stage / Closing / Waiting / Needs Attention) from every list page and put the clickable number cards above the table instead, as listed under "Every list page = a list view" in Part G. The table then uses the full width and its filters fit on one row.

- [ ] Title case on the remaining labels, for example the My Work cards ("Due in 3 Days", "Bids Closing in 7 Days").

### Not checked yet (check these with an Admin login and sample data)

- [ ] The ten roles exist with the permissions in Part D (Admin, Management, Sales Manager, Sales, Tech Manager, Tech, Accounts, HR, Production, Auditor), and the 16-step workflow strip shows only for Admin, Sales Manager and Sales.

- [ ] Cost price, BOM cost and margin never reach Sales in API responses, exports or emails.

- [ ] TEC and ATP invites reach trials@insidefpv.com, and emails are sent from bids@insidefpv.com.

- [ ] The ATP tab works on a 390 px phone without sideways scrolling, and Mark ATP Complete stays off until the certificate is attached.

- [ ] The ERPNext Deliverables BOM link opens the right BOM, and the Canva acceptance letter exports to PDF.

- [ ] The daily email arrives at 8:00 am IST and skips empty sections.

## Your role and the app

You are working in InsideFPV's internal **Tender Dashboard**: it tracks Indian government (GeM) defence tenders from bid upload to payment. Rebuild its workflow and navigation as described below, fix the bugs in Part A first, and keep everything that already works.

**What exists today**

- Next.js frontend on port 3010 (currently running in development mode), separate API on port 4010 with JSON errors shaped {message, statusCode} and ids like cmx… (check: likely NestJS + Prisma), Socket.io for live notifications.

- Login with a 24-hour JWT kept in localStorage.

- Pages: Dashboard (KPI cards + one tender table), New tender (upload bid PDF + tech spec PDF, fields extracted from the PDF), one long tender page with a 10-step stepper, Users, Roles & permissions (per-module View/Edit switches and a tender-visibility scope per role).

- Roles today: Admin, Sales, Tech.

**Goal**

Replace the single long tender page with separate modules, one per team and stage, following the real 16-step flow in Part B. Each tender stays the master record: every later record (supply order, delivery, ATP, payment, documents) hangs off one tender.

**How to work**

1.  Read the codebase first and write a short plan: schema changes, API changes, pages. Ask me before any destructive migration.

2.  Work in the phase order in Part H, one pull request per phase, with a migration and seed data per phase.

3.  Keep the existing role and permission system and extend it; don't build a second one.

4.  All dates and times are Indian Standard Time (Asia/Kolkata). Store UTC, convert once at the edges, and test it.

5.  Where this prompt says \[placeholder\] or lists an open question, stop and ask rather than guess.

6.  After each phase, list what you changed, how you tested it, and anything left open.

## Part A – Fix these first

These were found in an audit on 5–6 Dec 2026 of tender GEM/2026/B/8247394 (3 NAGA Regt). Fix and test each before starting Part B.

**Critical**

1.  **Bid deadline shown 5½ hours early.** The bid PDF says Bid End Date/Time 18-12-2026 14:00; the API stores 2026-12-18T03:00:00Z and the UI shows 08:30 am. IST is being subtracted twice. Fix the PDF extraction and every date/time input so a value typed or read as IST is stored once as UTC and shown back as IST. Check pre-bid, TEC and every other datetime the same way. Also check bid release date: the PDF is dated 27-11-2026 but the app shows 26 Nov. Add tests with 14:00 IST.

2.  **No stage gating.** The tender was marked Won and given an order on 5 Dec, though its TEC is 16 Dec and the bid closes 18 Dec. Each step must unlock only when the previous step is done and, where it has a date, when that date has passed (rules in Part B). Enforce this in the API, not only the UI.

3.  **No input validation.** Phone fields accepted "demo" and "no"; a phone number was typed into a venue field. Validate Indian phone numbers (10 digits), required fields and number ranges on the API and in forms.

4.  **Margin not shown.** Quoted ₹23,45,67,890 against cost ₹23,45,67,878 (0.0%) went through without anyone seeing the margin. Show margin (₹ and %) next to quoted and final prices for roles allowed to see cost (Admin, Tech, Accounts; not Sales). No minimum-margin warning or block.

**Security (defence customer data)**

5.  Serve frontend and API over HTTPS; run a production build, not the dev server.

6.  Move the JWT from localStorage to an httpOnly, Secure, SameSite cookie, or add short-lived access tokens with refresh and server-side revocation.

7.  Add security headers on both apps: Content-Security-Policy, X-Frame-Options or frame-ancestors, X-Content-Type-Options, Referrer-Policy, Strict-Transport-Security; remove X-Powered-By.

8.  Self-host fonts instead of loading Google Fonts.

9.  Lock CORS on the API to the frontend's origin only.

10. Store file type and size for every upload (currently null); reject non-PDFs where a PDF is required; flag when the same file is uploaded twice on one tender.

11. Admin-created users must set their own password on first login; add password reset.

**UI bugs**

12. Notification and account pop-overs don't close on Esc or outside click, and both can be open at once.

13. Notification dates use three formats ("Sat Jan 16 2027", "16/12/2026, 6:26:00 am", "16 Jan 2027"). Use one helper everywhere: 16 Jan 2027, 2:00 pm IST.

14. Roles page drops unsaved changes silently on navigation; add an unsaved-changes prompt.

15. Tender page: the Bid details card stretches with empty space; document names wrap one word per line; the stepper needs sideways scrolling at 1280 px.

16. Admin can't correct a finished step. Add an Admin-only "Correct" action on any finished step, with a reason, kept in an audit log (who, when, old value, new value).

## Part B – The 16-step workflow

Every tender moves through these 16 steps in order. A step unlocks when the one before it is done (and its date has passed, where noted). There are **no approval steps** — no CTO or manager sign-off anywhere. A "No" from Tech at step 2 closes the tender as **No-bid** with a reason.

| \#  | Step                             | Who                                                                      | What is recorded                                                                                                                                                                                                                                       | Unlocks when                                     |
|-----|----------------------------------|--------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------|
| 1   | Upload bid                       | Sales                                                                    | Bid PDF + tech spec PDF; fields read from the PDF; **items table** (one row per item: item, unit, qty); duplicate bid numbers refused                                                                                                                  | —                                                |
| 2   | Feasibility                      | Tech                                                                     | Per spec requirement: Met / Not met / Deviation; Yes / No / On hold + reason                                                                                                                                                                           | Step 1 done                                      |
| 3   | Cost price                       | Tech                                                                     | Cost per unit for each item (and BOM)                                                                                                                                                                                                                  | Tech said Yes                                    |
| 4   | Apply on GeM                     | Sales                                                                    | Quoted price per item; application documents, attached from Company documents where possible; EMD shown as exempt (startup)                                                                                                                            | Cost price entered                               |
| 5   | Pre-bid (optional)               | Sales                                                                    | Date, time, place, who attended; or "no pre-bid"                                                                                                                                                                                                       | Any time before bid closes                       |
| 6   | TEC team                         | Sales picks project manager + Sales attendees; Tech picks Tech attendees | TEC date, time, place, attendees; calendar invite                                                                                                                                                                                                      | Step 4 done                                      |
| 7   | Competitors at TEC               | Sales                                                                    | Who is taking part, from the Competitors list                                                                                                                                                                                                          | Before TEC date                                  |
| 8   | Clarifications and who qualified | Sales (Tech answers technical points)                                    | Each buyer query: received, question, reply due (2 days), reply, status. Then qualified yes/no per bidder. If insideFPV is disqualified: reason, representation deadline, representation filed (date, by, letter PDF) and outcome                      | Queries any time; qualified on or after TEC date |
| 9   | Reverse auction and final prices | Sales                                                                    | RA date/time, made the RA (after H1 elimination), our start and final RA price, closing rank; final prices L1/L2/L3                                                                                                                                    | We qualified                                     |
| 10  | Result                           | Automatic                                                                | Won if insideFPV is L1; Won (matched L1) if we accept a matching offer as L2/L3; Disqualified if a TEC disqualification stands after any representation; else Lost. Cancelled by buyer can be set at any step. **Reason required** when Lost or No-bid | Step 9 done                                      |
| 11  | Supply order                     | Sales                                                                    | Supply order / GeM contract no., order date, days to deliver, location, order value, warranty months, final BOM link, order PDF; for a matched-L1 win the quantity is the awarded quantity                                                             | Result is Won or Won (matched L1)                |
| 12  | ePBG                             | Accounts                                                                 | ePBG no., bank, amount (5% of order value), submitted on, valid until (38 months)                                                                                                                                                                      | Supply order saved                               |
| 13  | Delivery                         | Sales                                                                    | One or more **consignments** (lot, dispatch date, qty, challan); acceptance letter; training sheet; delivered vs ordered; extensions requested and LD; quantity changes by the buyer                                                                   | Supply order saved                               |
| 14  | ATP                              | Tech + Sales                                                             | ATP date, place, teams, drones tested/passed, drone acceptance certificate → order **Completed**; performance certificate requested and received                                                                                                       | All lots delivered                               |
| 15  | CRAC and invoice                 | Accounts                                                                 | CRAC date (auto after 60 days), invoice no. and date, expected payment date                                                                                                                                                                            | Order completed                                  |
| 16  | Payment received                 | Accounts                                                                 | Amount expected, deductions (TDS, LD, other), amount received, date in bank, UTR                                                                                                                                                                       | Invoice raised                                   |

After payment, the order stays in **warranty** until its end date (start = ATP acceptance), with a reminder 90 days before.

**Calculated values**

- *Deliver at site by* = order date + days to deliver.

- *Dispatch from Surat by* = deliver-by date − transit days for the delivery location (from a settings table, one row per city or state).

- *Days left* to bid close, TEC, deliver-by and dispatch-by, shown everywhere a date appears.

- *Margin* = quoted (or final) price − cost price, as ₹ and %.

- A tender is *At risk* when it closes within 8 days and is blocked or waiting.

**Corrigenda and extensions**

- GeM bids change after release. A Corrigendum entry on the bid records issue date, what changed and the new dates; it updates bid end/opening, re-sends calendar invites, and sends the bid back to Tech (step 2) when the spec changed.

- Auto-extension: when the bid says so (this one: +4 days if fewer than 3 bids, once), show the possible extended date beside bid end.

- EMD: InsideFPV is a DPIIT-recognised startup and claims EMD exemption. Show the bid's EMD amount for reference and "Exempt · startup"; no EMD payment or refund tracking.

**Matching offers, representations, cancellations and quantity changes**

- Matching offer: when insideFPV is L2 or L3 and the bid gives purchase preference (MSE or Make in India Class-1), the buyer can offer part of the quantity if we match L1. Record offer received, preference type, price to match, respond-by, decision (Accept / Decline) and quantity awarded. Accept sets Result to Won (matched L1) and unlocks a supply order for the awarded quantity; Decline sets Lost with reason "Declined matching offer". Read the margin and share from each bid; don't hard-code them.

- Disqualification and representation: after the TEC, Sales marks insideFPV Qualified or Disqualified. Disqualified needs a reason and the representation deadline from GeM. While a representation is pending the bid stays open; Accepted returns it to Qualified, Rejected sets Result to Disqualified.

- Cancelled by buyer: a final status, not a loss. Settable from the ⋯ menu at any step with date and the buyer's reason; it closes open tasks, removes future calendar events and is left out of the win rate.

- Quantity changes: on a supply order, the buyer can increase or decrease quantity within the contract's limit. Each change records date, quantity before and after, buyer letter or GeM amendment and new deliver-by, and updates order value, ePBG amount and the deliverables table.

## Part C – Navigation and pages

Left menu, in this order: **My work** · *Bid flow:* Bids, Tech desk, Evaluation, Supply orders · *Records:* Customers, Competitors, Calendar, Documents, Company documents, Employee documents, Reports · *Admin:* Roles & Permissions, Users. Show only what the user's role can view. Match the mockups for layout and content.

1.  **My work** (home). Role-based list of tasks waiting on the signed-in user, sorted by deadline, each with due time and a button to the right screen. Summary cards: due in 3 days, due this week, waiting on others, bids closing in 7 days. Side panels: Coming up (next dates) and Waiting on others.

2.  **Bids** (steps 1–4). ERP list view by default (Kanban by stage as a second view: Tech review → Cost price → Apply on GeM). Cards sorted by closing time, showing days left (red ≤ 3, amber ≤ 7), bid no., customer, item × qty, tags, owner. Filters: All, Mine, Closing in 7 days, At risk, Reverse auction. Clicking a card opens a panel with progress, next action and what's blocking it. "Upload a bid" and "Mark as no-bid" actions.

3.  **Tech desk** (Tech's queue). Reviews, cost prices and Tech TEC attendees to pick, oldest first. Review panel shows only what Tech may see (Part D), the spec PDF, one row per spec requirement (Met / Not met / Deviation), a reason box and Yes / No / On hold.

4.  **Evaluation** (steps 5–10). Table of applied bids: pre-bid, TEC team, competitors, TEC result, final, next action. The stage filter adds Representation, Matching offer and Cancelled by buyer. Opens the tender page.

5.  **Tender page** (one per tender). Header with customer, bid no., item × qty, owner, current step. Summary cards: bid closes, quoted price, cost price + margin, EMD/ePBG. Tabs: **Overview** (all 16 steps with who, status, details), **Bid & Tech** (1–4), **Pre-bid & TEC** (5–8), **Final bidding** (9–10), **Order & delivery** (11–16, with a link to the order), **Documents** (every file for this tender across all stages, with stage, who added it, status).

6.  **Supply orders** (steps 11–16, its own module). Table of orders: won bid (link to tender), customer + location, order no. + date + days, deliver-by, final BOM link, stage (Supply order → Delivery → ATP → Completed → Payment received), next action. A **+ Add supply order** button opens a pop-up; a won bid with no order shows an **Enter supply order** button that opens the same pop-up for that bid. The pop-up starts by picking a won bid (only won bids without an order are listed); customer, item and quantity come from the bid.

7.  **Order page** (one per supply order). "From tender" card linking back to the tender; stage bar; Delivery section (documents checklist + total deliverables vs delivered quantities; "Mark delivery done" enabled only when complete); ATP section; Payment received section.

8.  **Customers.** One record per buyer unit: organisation, address, CO / 2IC / project officer contacts (validated phones), number of bids and wins. Filled into new tenders automatically.

9.  **Competitors.** One master list (with aliases so "raphe" and "Raphe" are the same company), picked from on steps 7–9. Shows bids met, qualified, times they were L1, average price gap to us, and a head-to-head history.

10. **Calendar.** Month and week views of pre-bids, TECs, bid closing/opening, ATPs and deliver-by dates, all in IST; a banner showing the Google Calendar sync (Part F).

11. **Documents.** Every file across all tenders, filed under its tender, filterable by type and stage, duplicates flagged.

12. **Reports.** Win rate (cancelled bids left out), bids submitted vs won by month, pipeline value, average margin on won bids, reasons for losing or passing, days from completion to payment.

<!-- -->

13. **Company documents** (Records). Reusable company papers: Udyam/MSE, DPIIT startup recognition (EMD exemption), Make in India Class-1 certificate, ISO, OEM authorisations, turnover statements, performance certificates from completed orders. Each has number, valid until, owner and "used in bids". Reminder 30 days before expiry; expired documents can't be attached to an application.

14. **On the bid form:** Items table, Corrigenda table, Clarification queries table, Reverse auction section, loss/no-bid reason, Our TEC result with representation, Matching offer section, and a Cancelled by buyer action in the ⋯ menu.

15. **On the supply order form:** tabs Details (dates, delivery-period extensions with LD, quantity changes, final BOM, warranty), ePBG, Delivery (consignments, documents, deliverables), ATP (plus performance certificate), CRAC & Payment (CRAC, invoice, deductions, payment).

16. **Employee documents (Records).** One row per employee document: Aadhaar card, company ID card, police verification. Columns: employee, department, document, number, valid until, status (On file, Valid, Expiring, Missing), entry passes used. Defence units ask for attendee IDs for gate passes, so the TEC Team and ATP Team tables show "ID for entry pass" per person (On file / Missing), and a missing ID for an upcoming TEC or ATP becomes a task. Store Aadhaar masked: show only the last 4 digits (XXXX XXXX 1234), never the full number.

17. **Owner and co-workers.** Every bid and supply order has one owner and any number of co-workers, shown in the form's left sidebar (Change owner, + Add co-worker) and as stacked avatars in the Bids list. The Bids list's owner filter matches "owner or co-worker". Changes are logged in the activity timeline. Bulk change owner from the list (select rows → Change owner) for when someone leaves.

18. **Import past bids (Admin).** An Import button on the Bids list opens a dialog: download the Excel template, upload a file, map columns to fields (bid no., customer, item, qty, bid closes, quoted price, result, L1 price, L1 bidder), see ready / duplicate / error counts, then import. Duplicates by bid no. are skipped; error rows can be downloaded. Imported bids are closed records with no tasks, reminders or invites. Missing customers and competitors can be created and are listed for review. An import can be undone for 7 days.

19. **ATP on a phone.** The ATP tab of a supply order must work on a 390 px wide phone: team on site with ID status, drones tested and passed, note on failures, test photos from the camera, drone acceptance certificate by camera scan or PDF, performance certificate asked. "Mark ATP complete" stays off until the certificate is attached. Entries and photos are saved on the phone when there is no signal and upload when it returns.

20. **Roles & Permissions (Admin).** A page with all roles and the module-by-role matrix, and one editor page per role with document permissions, field visibility, record scope, special actions, login settings, its users and a change log. See Part D.

## Part D – Roles and permissions

Replace the current Roles & permissions page with a full permission system built like ERPNext role permissions, laid out in the Roles & Permissions and Role: Sales mockups. Rename its modules to match the 16 steps plus Supply orders, Delivery, ATP, Payment, Customers, Competitors, Documents and Reports. Enforce every rule in the API, not only by hiding buttons.

**Roles**

| Role          | Who                          | In short                                                                                                      |
|---------------|------------------------------|---------------------------------------------------------------------------------------------------------------|
| Admin         | Founders / system owner      | Everything, including settings, imports, users and roles, and Correct on finished steps (logged)              |
| Management    | Leadership                   | Sees every bid, order, price and report; edits nothing                                                        |
| Sales Manager | Head of sales                | Edits every bid and order; sees margin; can reassign bids                                                     |
| Sales         | Sales team                   | Edits only bids and orders they own or co-work on; never sees cost price, BOM cost or margin                  |
| Tech Manager  | Head of R&D                  | All feasibility, cost price, TEC and ATP tech work; can reassign Tech desk items                              |
| Tech          | R&D engineers                | Only items assigned to them on the Tech desk; only the spec PDF plus bid no., item, quantity and closing time |
| Accounts      | Finance                      | ePBG, CRAC and invoice, deductions, payment; reads prices and margin                                          |
| HR            | HR                           | Employee documents and user records; nothing in the bid flow                                                  |
| Production    | Production team              | Reads supply orders and deliverables; edits dispatch and consignments                                         |
| Auditor       | External or internal auditor | Read only, time-limited access with an end date                                                               |

**Permission matrix** (Full = create, edit, delete, export · Edit = create and edit all · Edit own = only bids and orders where the user is owner or co-worker · Assigned = only items assigned to them · View own = read their own records · Send only = can send to a buyer but can't open or download)

| Module                             | Admin | Management | Sales Mgr | Sales     | Tech Mgr | Tech     | Accounts | HR   | Production | Auditor |
|------------------------------------|-------|------------|-----------|-----------|----------|----------|----------|------|------------|---------|
| Bids · upload and details          | Full  | View       | Edit      | Edit own  | View     | View     | View     | —    | —          | View    |
| Workflow strip (16 steps)          | Full  | —          | View      | View      | —        | —        | —        | —    | —          | —       |
| Feasibility (spec review)          | Full  | View       | View      | View own  | Edit     | Assigned | —        | —    | —          | —       |
| Cost price and BOM cost            | Full  | View       | View      | —         | Edit     | Assigned | View     | —    | —          | —       |
| Quoted and final price             | Full  | View       | Edit      | Edit own  | —        | —        | View     | —    | —          | View    |
| Margin                             | Full  | View       | View      | —         | —        | —        | View     | —    | —          | —       |
| Application documents              | Full  | View       | Edit      | Edit own  | —        | —        | —        | —    | —          | View    |
| Pre-bid, TEC and TEC team          | Full  | View       | Edit      | Edit own  | Edit     | Assigned | —        | —    | —          | View    |
| Clarification queries              | Full  | View       | Edit      | Edit own  | Edit     | Assigned | —        | —    | —          | View    |
| Competitors at TEC and qualified   | Full  | View       | Edit      | Edit own  | —        | —        | —        | —    | —          | View    |
| Reverse auction, result            | Full  | View       | Edit      | Edit own  | —        | —        | View     | —    | —          | View    |
| Matching offer, representation     | Full  | View       | Edit      | Edit own  | —        | —        | —        | —    | —          | View    |
| Change owner, add co-workers       | Full  | —          | Edit      | Edit own  | —        | —        | —        | —    | —          | —       |
| Cancelled by buyer, no-bid         | Full  | —          | Edit      | Edit own  | —        | —        | —        | —    | —          | —       |
| Supply orders                      | Full  | View       | Edit      | Edit own  | View     | Assigned | View     | —    | View       | View    |
| Quantity changes, extensions, LD   | Full  | View       | Edit      | Edit own  | —        | —        | View     | —    | —          | View    |
| ePBG                               | Full  | View       | View      | View own  | —        | —        | Edit     | —    | —          | View    |
| Delivery and consignments          | Full  | View       | Edit      | Edit own  | View     | Assigned | View     | —    | Edit       | View    |
| ATP and acceptance certificate     | Full  | View       | Edit      | Edit own  | Edit     | Assigned | —        | —    | —          | View    |
| CRAC, invoice, deductions, payment | Full  | View       | View      | View own  | —        | —        | Edit     | —    | —          | View    |
| Customers and contacts             | Full  | View       | Edit      | Edit      | —        | —        | View     | —    | —          | View    |
| Competitors master                 | Full  | View       | Edit      | Edit      | —        | —        | —        | —    | —          | View    |
| Documents (bid and order files)    | Full  | View       | Edit      | Edit own  | View     | Assigned | View     | —    | View       | View    |
| Company documents                  | Full  | View       | Edit      | View      | View     | —        | Edit     | —    | —          | View    |
| Employee documents (Aadhaar)       | Full  | —          | Send only | Send only | —        | —        | —        | Full | —          | —       |
| Calendar                           | Full  | View       | Edit      | Edit own  | Edit     | Assigned | View     | —    | View       | View    |
| Reports                            | Full  | View       | View      | View own  | View     | —        | View     | —    | —          | View    |
| Import past bids                   | Full  | —          | —         | —         | —        | —        | —        | —    | —          | —       |
| Settings, reminders, integrations  | Full  | —          | —         | —         | —        | —        | —        | —    | —          | —       |
| Users and roles                    | Full  | —          | —         | —         | —        | —        | —        | Edit | —          | —       |
| Activity and permission log        | Full  | View       | —         | —         | —        | —        | —        | —    | —          | View    |

**How permissions work**

- Default is no access. A user with several roles gets the widest permission of those roles.

- Build it like ERPNext role permissions: per document type and role, the rights Read, Write, Create, Delete, Export, Import, Print, Email, Share and If Owner (only records where the user is owner or co-worker), plus permission levels for fields.

- Field levels: level 1 holds cost price, BOM cost and margin. Roles without level 1 never receive these fields in any API response, list, search result, export, email, PDF or notification.

- Record scope per role: all records, own and co-worker records, items assigned on the Tech desk, or records linked to their bids. Lists, counts, calendar, reports and search all respect it.

- Special actions are separate switches per role: change owner, add or remove co-workers, mark Cancelled by buyer, accept a matching offer, send attendee ID for a gate pass, bulk edit and bulk reassign, export to Excel, import past bids, correct a finished step, and see the 16-step workflow strip.

- The 16-step workflow strip on the bid page is its own permission. Default: Admin, Sales Manager and Sales only; every other role sees the bid without the strip.

- Owner and co-workers: every bid and supply order has one owner and any number of co-workers. Co-workers get the same access as the owner within their own role. When someone leaves, Admin or the Sales Manager selects their bids in the list and changes the owner in one step; the user is then switched off.

- Login and session per role: two-step login required for Admin, Accounts and HR; session timeout (default 8 hours); temporary access with an end date (used for Auditor).

- "View as role" lets Admin preview any page exactly as a role sees it.

- Every permission change is logged with who, when, the role, and before and after values; the log is read-only and kept for at least a year.

- Enforce everything in the API and file service: hiding a button is never enough. File links are signed, short-lived and checked against the role at download time.

<!-- -->

- Sales must not see cost price, BOM cost or margin. Turn "Cost price: View" off for the Sales role and enforce it in the API responses, not only the UI.

- Cost figures pulled from ERPNext (Part F) stay hidden from anyone who isn't a manager or Admin.

- Every step records who did it and when; show this on the tender page.

- Employee documents are HR and Admin only. Sales can send an attendee's ID to the buyer for a gate pass from the TEC or ATP team table, but can't open, download or list them; Tech can't see them. Every view, download and send is logged. Files are encrypted at rest and never served through a public link.

## Part E – Data model changes

The **Tender** stays the master record; everything else links to it. Adapt names to the existing schema. Write migrations that keep current data; map the existing statuses onto the new steps and show me the mapping before running it.

| Model                  | Key fields                                                                                                                                                                                                                                                                                                                              | Links                                       |
|------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------|
| Tender (extend)        | currentStep, status (Open, No-bid, Won, Won matched L1, Lost, Disqualified, Cancelled by buyer), cancelledOn, cancelReason, noBidReason, bidOpeningAt, offerValidityDays, ministry, department, organisation, reverseAuction, raRule, bidType, pastPerformancePct, experienceYears, miiClass1Required, mseRelaxation, startupRelaxation | Customer, Owner                             |
| SpecRequirement        | text, result (Met, Not met, Deviation), note, decidedBy                                                                                                                                                                                                                                                                                 | Tender                                      |
| TenderStepLog          | step, action, byUser, at, oldValue, newValue, reason                                                                                                                                                                                                                                                                                    | Tender (audit log, incl. Admin corrections) |
| Customer               | unit name, organisation, address, city, state, pincode                                                                                                                                                                                                                                                                                  | has many Contacts, Tenders                  |
| Contact                | role (CO, 2IC, Project officer, other), name, phone (10 digits), email                                                                                                                                                                                                                                                                  | Customer                                    |
| Competitor             | name, aliases\[\], type (OEM, trader), class1                                                                                                                                                                                                                                                                                           | —                                           |
| TenderCompetitor       | qualified (bool), finalPrice, rank (L1, L2, L3)                                                                                                                                                                                                                                                                                         | Tender, Competitor (InsideFPV is a row too) |
| CalendarEvent          | kind (TEC, ATP), googleEventId, start, end, location, status                                                                                                                                                                                                                                                                            | Tender or SupplyOrder                       |
| SupplyOrder            | orderNo, orderDate, daysToDeliver, deliverBy (calculated), deliveryCity, deliveryState, transitDays, dispatchBy (calculated), erpBomName, stage (Supply order, Delivery, ATP, Completed, Payment received)                                                                                                                              | Tender (one-to-one, must be Won)            |
| Delivery               | doneAt, challanDocId, acceptanceLetterDocId, trainingSheetDocId                                                                                                                                                                                                                                                                         | SupplyOrder                                 |
| DeliveryLine           | section (DRONE, CONTROLLER, GOGGLE…), item, orderedQty, deliveredQty                                                                                                                                                                                                                                                                    | Delivery                                    |
| Atp                    | at, location, techTeam\[\], salesTeam\[\], dronesTested, dronesPassed, certificateDocId, completedAt                                                                                                                                                                                                                                    | SupplyOrder                                 |
| Payment                | receivedOn, amount, bankRef (UTR), recordedBy                                                                                                                                                                                                                                                                                           | SupplyOrder                                 |
| Document (extend)      | stage (Bid, TEC, Order, Delivery, ATP), type, mimeType, size, sha256 (for duplicate check)                                                                                                                                                                                                                                              | Tender, optional SupplyOrder                |
| TransitTime (settings) | city or state, days from Surat                                                                                                                                                                                                                                                                                                          | —                                           |
| Setting                | calendarSender (bids@insidefpv.com), calendarGroup (trials@insidefpv.com), canvaAcceptanceTemplateUrl                                                                                                                                                                                                                                   | —                                           |

**Additional models**

| Model                         | Key fields                                                                                                                                           | Links                                           |
|-------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------|
| BidItem                       | item, unit, qty, costPerUnit, quotedPerUnit, finalPerUnit                                                                                            | Tender (many)                                   |
| Corrigendum                   | issuedOn, summary, newBidEnd, newBidOpening, specChanged, docId                                                                                      | Tender                                          |
| ClarificationQuery            | receivedAt, question, replyDue, reply, repliedAt, status, owner                                                                                      | Tender                                          |
| ReverseAuction                | at, madeRa, startPrice, finalPrice, closingRank                                                                                                      | Tender (one)                                    |
| Tender (extend)               | lossReason (enum), noBidReason (enum), emdExempt (bool), autoExtendDays                                                                              | —                                               |
| CompanyDocument               | type, title, number, validUntil, owner, fileId                                                                                                       | used by Tender application documents            |
| Epbg                          | number, bank, amount, submittedOn, validUntil, docId                                                                                                 | SupplyOrder (one)                               |
| Consignment                   | lot, dispatchDate, qty, challanDocId, status                                                                                                         | SupplyOrder (many)                              |
| DeliveryExtension             | requestedOn, newDeliverBy, approved, ldPercent, ldAmount                                                                                             | SupplyOrder                                     |
| Invoice                       | cracDate, invoiceNo, invoiceDate, expectedPaymentOn                                                                                                  | SupplyOrder (one)                               |
| Deduction                     | type (TDS, LD, other), amount, note                                                                                                                  | Payment                                         |
| SupplyOrder (extend)          | gemContractNo, orderValue, warrantyMonths, warrantyEndsOn, performanceCertDocId                                                                      | —                                               |
| ReminderRule (settings)       | event, offsets (e.g. −3 d, −1 d, −6 h), recipients, escalateAfterHours, escalateTo                                                                   | —                                               |
| MatchingOffer                 | receivedOn, preference (MSE, MII Class-1), priceToMatch, respondBy, decision (Accept, Decline), quantityAwarded                                      | Tender (one)                                    |
| Representation                | disqualifiedOn, reason, deadline, filedOn, filedBy, letterDocId, outcome (Pending, Accepted, Rejected)                                               | Tender (one)                                    |
| QuantityChange                | changedOn, qtyBefore, qtyAfter, buyerLetterDocId, newDeliverBy                                                                                       | SupplyOrder (many)                              |
| EmployeeDocument              | employee (User), type (Aadhaar, Company ID, Police verification), maskedNumber (last 4 only for Aadhaar), validUntil, fileId (encrypted), uploadedBy | User; referenced by TEC team and ATP team rows  |
| BidMember / SupplyOrderMember | user, kind (Owner, Co-worker), addedBy, addedAt                                                                                                      | Tender or SupplyOrder (many); exactly one Owner |
| Role, RolePermission          | role; docType, permLevel, read, write, create, delete, export, import, print, email, share, ifOwner                                                  | Role (many)                                     |
| RoleAction, RoleScope         | role, action (change owner, cancel by buyer, see workflow strip…), allowed; docType, scope (all, own, assigned, linked)                              | Role                                            |
| UserRole                      | user, role, validFrom, validUntil                                                                                                                    | User (many)                                     |
| PermissionLog                 | at, byUser, role, change, before, after                                                                                                              | Role                                            |
| ImportBatch                   | file, uploadedBy, rows, imported, skipped, errors, undoneAt                                                                                          | Tender (created ones)                           |

## Part F – Integrations

Build each behind a settings switch, with a "test connection" button and clear errors. Keep credentials in environment variables or a secrets store, never in the repo or the database in plain text.

**1. Google Calendar – TECs and ATPs go to trials@insidefpv.com**

- When a TEC (step 6) or an ATP (step 13) gets a date, create a Google Calendar event and invite **trials@insidefpv.com** (a Google Group in our Workspace, so every member gets it), plus the named attendees.

- Title: TEC – \<customer\> – \<bid no.\> or ATP – \<customer\> – \<order no.\>; location and a link back to the tender or order in the description. Time zone Asia/Kolkata.

- Save the event id on CalendarEvent. Changing the date or place updates the event; cancelling removes it.

- Auth: a Google Workspace service account with domain-wide delegation acting as one sending account, or a one-time OAuth connection by that account. Invites are sent from bids@insidefpv.com.

- Show "In Google Calendar" on the tender, the order and the Calendar page once sent.

**2. ERPNext – final BOM**

- Our ERPNext is on Frappe Cloud: https://insidefpv.m.frappe.cloud. The final BOM for an order is a BOM with the custom field custom_bom_type = Deliverables (list: /desk/bom?custom_bom_type=Deliverables). Each Deliverables BOM links to a drone BOM and groups items by a Section field (DRONE, CONTROLLER, GOGGLE…, always capitals).

- In the supply order pop-up, search BOMs through the Frappe REST API filtered on custom_bom_type = Deliverables. Store the BOM name on SupplyOrder and show a link to it in ERPNext.

- Pull its sections and item quantities into the order's Total deliverables table (ordered qty). Apart from the bid details below, don't write to ERPNext; never submit or change a BOM's items.

- Use a dedicated API user with read-only access to BOMs. Deliverables BOMs are currently restricted to one user, so I'll grant this API user access. Never show BOM cost unless the dashboard user is a manager or Admin.

- When a Deliverables BOM is linked, write the tender's bid no. and customer onto it, the only write to ERPNext. Give the API user write access to those fields only.

**3. Canva – acceptance letter**

- Phase 1 (build now): the Delivery section has "Open format in Canva" (a link to our template, set in settings) and "Attach PDF". The user fills it in Canva, exports a PDF and attaches it.

- Phase 2 (only if our Canva plan allows it): use the Canva Connect API to fill the template with customer, order no., quantities and date, then export to PDF automatically. Template autofill generally needs Canva Enterprise; check before building.

**4. Reminders and escalation**

- In-app and email reminders before: bid close (3 days, 1 day, 6 hours), clarification reply due, TEC, RA, deliver-by and dispatch-by, ePBG submission and expiry (60 days before), company document expiry (30 days), warranty end (90 days), matching offer respond-by, representation deadline.

- Escalation: a Tech review or cost price waiting over 48 hours shows "Escalated" and notifies Admin; an unanswered clarification 12 hours before its due time notifies the owner and Admin.

- Rules live in a settings table (event, offsets, recipients, escalate after, escalate to).

**5. Daily summary email**

- Every working day at 8:00 am IST, email managers and Admin from bids@insidefpv.com: counts at the top (bids closing in 3 days, Tech waiting over 48 hours, IDs missing for upcoming TECs, payments overdue), then sections for bids closing in 3 days, items stuck with Tech, this week's TECs, ATPs and ePBGs, and money (CRAC, invoices, overdue payments). Each line links to the record.

- Leave out empty sections; skip the email when everything is empty. Recipients, time and sections are set in Settings → Reminders. Respect each reader's permissions: no cost or margin for roles that can't see them.

- Use the primary logo on white at the top (Part G).

## Part G – insideFPV brand and UI rules

The brand is red, black and white. Put the colours below in one theme file (CSS variables or Tailwind theme) and use only those tokens. **Brand red is \#ED1C24.**

| Token          | Hex                  | Use                                                                                                                                         |
|----------------|----------------------|---------------------------------------------------------------------------------------------------------------------------------------------|
| brand-red      | \#ED1C24             | Logo, selected tab underline, accents, borders. White text on it is 4.4:1, under the 4.5:1 minimum, so buttons with text use brand-red-dark |
| brand-red-dark | \#C8161D             | Link hover, red text on white (5.9:1); primary buttons are black (ERP style)                                                                |
| brand-red-tint | \#FDECEC             | Selected row, selected card ring                                                                                                            |
| ink            | \#111111             | Sidebar background, headings, body text                                                                                                     |
| text-muted     | \#5C5C5C             | Secondary text (6:1 on white)                                                                                                               |
| page           | \#F5F5F5             | Page background                                                                                                                             |
| surface        | \#FFFFFF             | Cards, tables, pop-ups                                                                                                                      |
| border         | \#E5E5E5             | Card and table borders                                                                                                                      |
| success        | \#145C38 on \#E5F5EC | Done, Delivered, Paid                                                                                                                       |
| warning        | \#92400E on \#FEF3C7 | Due soon, waiting                                                                                                                           |
| danger         | \#B42318 on \#FDECEA | Overdue, At risk, blocked — always with a word, never colour alone                                                                          |
| neutral        | \#111111 on \#F0F0F0 | In progress, Now                                                                                                                            |
| locked         | \#52525B on \#F4F4F5 | Locked, not yet                                                                                                                             |

**Rules**

- Write the name as **insideFPV** in running text; the app shell uses the logo files below.

- Red is for the logo, the active menu item, the selected tab underline and required marks; primary buttons are black, as in ERPNext. Danger states use the deeper red with a label so they can't be mistaken for a button.

- Fonts: keep Sora for text and Roboto Mono for bid numbers and IDs, self-hosted (Part A \#8).

- All text meets 4.5:1 contrast; touch targets at least 44 px; every icon-only button has an aria-label.

- One date format everywhere: 18 Dec 2026, 2:00 pm IST; money in Indian format: ₹23,45,67,890.

- No sideways scrollbars anywhere at 1280 px and wider, tables included: fit columns instead: shorter headers, tags as a second line under the title, assignee as an avatar. Item and quantity always stay separate columns. The Bids list does not show EMD. Headers, column names, tab names, section titles, buttons and sidebar items use title case (My Work, Supply Orders, Bid Closes); short words like of, to, in and and stay lowercase, and terms like ePBG and GeM keep their spelling. At phone width the menu stacks above the content.

**Layout: ERP desk style (like ERPNext)**

The whole app follows the ERPNext / Frappe desk pattern our team already uses. See the Bids and Bid form screens in the mockups.

- **App shell:** black left sidebar, full height, with the logomark and "INSIDE FPV / Tender Dashboard" at the top and the module menu below; the active item is a red (#C8161D) block with white text, other items light grey on black. The sidebar uses only black, white and red. To its right, a white 48 px top bar with breadcrumbs, global search (Ctrl + G), notifications and avatar; page content sits on light grey (#F8F8F8). The sidebar is 208 px wide (not 256). A ☰ (three-line) button in its top-right corner replaces the ×: it collapses the sidebar to a 60 px strip of icons (logo text and section headings hidden, each item's name shown as a tooltip, the active item still red) and expands it again. Remember the choice per user so it stays after reload.

- **Every list page = a list view.** Title + view switcher (List, Kanban, Report), "+ Add" primary button (black), ⋯ menu. No left group-by panel and no stage tabs. Above the table, one row of 3–5 clickable number cards, each with a label, a big count and a short note (red or orange count when it needs action). Clicking a card filters the table and shows the filter as a chip; clicking it again, or the chip's ×, clears it. Cards per page: Bids — Closing in 7 Days, Waiting on Tech, Cost Price Pending, Ready to Apply, At Risk; Tech Desk — Feasibility to Review, Cost Price to Enter, Over 48 h · Escalated, TEC Attendees Needed, On Hold; Evaluation — TEC in Next 14 Days, Clarification Due, Reverse Auction, Offer or Representation, Won · No Order Yet; Supply Orders — ePBG Due, Late · LD Risk, ATP This Week, Invoice or Payment Pending, Warranty Ends in 90 Days; Customers — by organisation; Competitors — OEM, Trader, Were L1 Against Us; Documents — Bid, TEC, Order and Delivery, ATP, Duplicates; Company and Employee Documents — Valid or On File, Expiring in 30 Days, Expired or Missing. Counts respect the user's permissions. Stage, owner or co-worker, type and status are dropdowns in the filter row. The table uses the full content width. A row of standard filter inputs, a Filter button with count, sort field + direction. Dense table: checkbox column, title column in bold linking to the record, status indicator pill (coloured dot + text), sortable columns, assigned-to avatar, last updated + comment count. Footer with page size 20 / 100 / 500 / 2500 and "n of total".

- **Every record = a form view.** Title + status indicator + record ID; previous / next, ⋯, Actions ▾, Save (Ctrl + S). A workflow strip of the 16 steps. Tabs, then sections with a heading and 2–3 column fields (label above, grey input, red \* for required, read-only values as plain text). Repeating data as child tables (No., columns, Add row). Left form sidebar: assigned to, attachments, next deadlines, tags, created / modified. Activity timeline with comments at the bottom.

- **Type and density:** Inter 13 px body, 12 px labels; row height about 40 px; colours from the table above; red only for the logo, active menu item, selected tab and required marks. Workspace (My work) uses number cards, shortcuts and a To Do list; Calendar uses the ERP calendar view; Reports uses a dashboard of number cards and charts; new records from a list open as an ERP dialog (see New Supply Order).

**Logo files**

Save both into the repo (for example public/brand/) as PNG, and ask me for SVG versions if you need sharper scaling.

- **Logomark** (red mark only): top of the black sidebar at 32–36 px next to the words "INSIDE FPV" in white and "Tender Dashboard" below; browser favicon and app icon; login page on dark backgrounds.

- **Primary logo** (red mark + black wordmark): only on white or light backgrounds — login page, the top of generated PDFs (challans, acceptance letters, reports) and email notifications. Never on the black sidebar.

- Keep clear space around the logo of at least the height of one red bar; never recolour, stretch or add effects.

<img src="media/image1.png" style="width:2.66667in;height:2.66667in" alt="insideFPV logomark" />

<img src="media/image2.png" style="width:6in;height:1.75in" alt="insideFPV primary logo, red and black" />

## Part H – Delivery order and checks

Build in this order, one pull request per phase. Don't start a phase until the previous one passes its checks.

1.  **Fixes:** Part A, with tests for the IST bug and stage gating.

2.  **Data model:** Part E migrations, seed data, existing tenders mapped to the new steps.

3.  **Bid flow:** steps 1–10 — Bids, Tech desk, Evaluation, the tabbed tender page, Customers, Competitors, Part D permissions.

4.  **Orders:** steps 11–16 — Supply orders, the add-order pop-up, order page, Documents across stages.

5.  **Integrations:** Part F — Google Calendar, ERPNext, Canva link.

6.  **Home and reports:** My work per role, Calendar, Reports.

7.  **Brand pass:** Part G across every screen.

**Done when**

- [ ] A bid PDF with end time 18-12-2026 14:00 shows "18 Dec 2026, 2:00 pm IST" everywhere, and the calendar invite is at 2:00 pm IST.

- [ ] The API refuses any step out of order or before its date, with a clear message.

- [ ] A Tech user cannot get the bid PDF, EMD, customer contacts or prices through the UI or the API.

- [ ] A "No" from Tech closes the tender as No-bid with the reason shown.

- [ ] Result is set automatically from L1 or an accepted matching offer; nobody can mark Won by hand.

- [ ] A supply order can only be created for a won tender with no order yet, and links both ways.

- [ ] Deliver-by and dispatch-by dates are correct for a test city in the transit table.

- [ ] "Mark delivery done" stays off until the challan, acceptance letter and training sheet are attached and quantities entered.

- [ ] Attaching the drone acceptance certificate marks the order Completed; payment fields then open.

- [ ] Every document added on an order also appears on its tender's Documents tab.

- [ ] Setting, moving and cancelling a TEC or ATP creates, updates and removes the event for trials@insidefpv.com.

- [ ] Picking a Deliverables BOM fills the deliverables table; no cost shows to non-managers.

- [ ] Security headers present, HTTPS on, production build, no token in localStorage.

<!-- -->

- [ ] Uploading a bid number that already exists is refused with a link to the existing bid.

- [ ] A bid with three items stores and shows three rows, with cost and quoted price per item.

- [ ] Saving a corrigendum with a new bid end updates every deadline, reminder and calendar invite.

- [ ] Lost or No-bid cannot be saved without a reason; Reports group losses by reason.

- [ ] An expired company document cannot be attached; a reminder goes out 30 days before expiry.

- [ ] An order shipped in two lots shows delivered quantity as the sum of both lots.

- [ ] Payment received = amount expected − deductions, and the difference is flagged if it doesn't match.

- [ ] As L2 with an accepted matching offer for 300 of 1000, the result is Won (matched L1) and the supply order is limited to 300.

- [ ] A disqualified bid with a pending representation stays open; Rejected sets it to Disqualified, Accepted brings back final bidding.

- [ ] Cancelled by buyer closes open tasks and calendar events and does not change the win rate.

- [ ] A quantity change from 1000 to 1200 updates order value, ePBG amount, deliverables and deliver-by, and is logged.

- [ ] A Sales or Tech user cannot open or download an Aadhaar file through the UI or the API; the database never holds a full Aadhaar number; a TEC attendee without an ID on file shows "Missing" and creates a task.

- [ ] A Sales user sees only bids where they are owner or co-worker in edit mode, and cost price, BOM cost and margin never appear in their API responses, exports or emails.

- [ ] A Tech user sees the bid without the 16-step workflow strip; Sales and Admin see it.

- [ ] Changing a role's permission is logged with before and after, and "View as role" shows the page exactly as that role sees it.

- [ ] Changing the owner of 10 bids at once from the Bids list moves their open tasks to the new owner.

- [ ] Importing a 200-row file with 4 duplicate bid numbers imports 196, creates no tasks or calendar invites, and can be undone.

- [ ] On a 390 px phone the ATP tab works without sideways scrolling, and "Mark ATP complete" stays off until the certificate is attached.

- [ ] The daily email arrives at 8:00 am IST, leaves out empty sections, and contains no cost or margin for roles that can't see them.

- [ ] At 1280 px wide with the sidebar open, the Bids table is at least 1000 px wide, its filters fit on one row, and there is no left group-by panel on any list page.

- [ ] ☰ collapses the sidebar to a 60 px icon strip with tooltips and expands it again, and the choice survives a reload.

**Decisions already made**

- ePBG, CRAC and invoice, and payment received (steps 12, 15, 16) are recorded by a new **Accounts** role.

- Calendar invites are sent from **bids@insidefpv.com** to trials@insidefpv.com.

- The dashboard writes the bid no. and customer onto the linked Deliverables BOM in ERPNext.

- Sales does not see cost price, BOM cost or margin.

- Brand red is **\#ED1C24**.

- No minimum-margin warning.

- Transit days per city are entered by the team in the settings table; seed it empty.

<!-- -->

- EMD: exempt as a DPIIT startup; no EMD refund tracking.

- Added on 7 Dec: corrigenda, multi-item bids, company documents, reverse auction, clarification queries, loss reasons, ePBG, CRAC and invoice, delivery extensions and LD, consignments, performance certificates, warranty, reminders and escalation, duplicate bid check.

- Added on 7 Dec (second round): matching offers for L2/L3, TEC disqualification and representation, Cancelled by buyer as its own result, quantity changes on supply orders.

- Employee documents (including Aadhaar) live in their own HR/Admin-only page and feed gate-pass IDs for TEC and ATP attendees.

- "Can we do it?" is renamed Feasibility everywhere.

- Offboarding is done by changing the owner and co-workers on bids and orders; there is no separate offboarding flow.

- The 16-step workflow strip is visible to Admin, Sales Manager and Sales only, as its own permission.

- Headers and sidebar items use title case.

- 8 Dec: sidebar 208 px with a ☰ that collapses it to icons (no ×); clickable number cards above the table replace the left group-by panel on every list page (chosen over stage tabs).
