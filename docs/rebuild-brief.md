# Tender Dashboard rebuild -- Claude prompt for developer

Dec 6, 2026 · \@Oasis

## How to use this

Open Claude Code in the Tender Dashboard repository (frontend on port 3010, API on port 4010) and paste everything from **Prompt starts here** to the end of this document as the first message. Work through it in the delivery order in Part H, one phase per pull request. The screens to match are in the [Tender Dashboard mockups](https://claude.ai/artifact/Ksj8KJ3HxedyZ7dSFADtX1); export screenshots of them into the repo (for example docs/mockups/) so Claude can look at them while it builds.

**Prompt starts here**

## Your role and the app

You are working in InsideFPV\'s internal **Tender Dashboard**: it tracks Indian government (GeM) defence tenders from bid upload to payment. Rebuild its workflow and navigation as described below, fix the bugs in Part A first, and keep everything that already works.

**What exists today**

-   Next.js frontend on port 3010 (currently running in development mode), separate API on port 4010 with JSON errors shaped {message, statusCode} and ids like cmx... (check: likely NestJS + Prisma), Socket.io for live notifications.

-   Login with a 24-hour JWT kept in localStorage.

-   Pages: Dashboard (KPI cards + one tender table), New tender (upload bid PDF + tech spec PDF, fields extracted from the PDF), one long tender page with a 10-step stepper, Users, Roles & permissions (per-module View/Edit switches and a tender-visibility scope per role).

-   Roles today: Admin, Sales, Tech.

**Goal**

Replace the single long tender page with separate modules, one per team and stage, following the real 14-step flow in Part B. Each tender stays the master record: every later record (supply order, delivery, ATP, payment, documents) hangs off one tender.

**How to work**

1.  Read the codebase first and write a short plan: schema changes, API changes, pages. Ask me before any destructive migration.

2.  Work in the phase order in Part H, one pull request per phase, with a migration and seed data per phase.

3.  Keep the existing role and permission system and extend it; don\'t build a second one.

4.  All dates and times are Indian Standard Time (Asia/Kolkata). Store UTC, convert once at the edges, and test it.

5.  Where this prompt says \[placeholder\] or lists an open question, stop and ask rather than guess.

6.  After each phase, list what you changed, how you tested it, and anything left open.

## Part A -- Fix these first

These were found in an audit on 5--6 Dec 2026 of tender GEM/2026/B/8247394 (3 NAGA Regt). Fix and test each before starting Part B.

**Critical**

1.  **Bid deadline shown 5½ hours early.** The bid PDF says Bid End Date/Time 18-12-2026 14:00; the API stores 2026-12-18T03:00:00Z and the UI shows 08:30 am. IST is being subtracted twice. Fix the PDF extraction and every date/time input so a value typed or read as IST is stored once as UTC and shown back as IST. Check pre-bid, TEC and every other datetime the same way. Also check bid release date: the PDF is dated 27-11-2026 but the app shows 26 Nov. Add tests with 14:00 IST.

2.  **No stage gating.** The tender was marked Won and given an order on 5 Dec, though its TEC is 16 Dec and the bid closes 18 Dec. Each step must unlock only when the previous step is done and, where it has a date, when that date has passed (rules in Part B). Enforce this in the API, not only the UI.

3.  **No input validation.** Phone fields accepted \"demo\" and \"no\"; a phone number was typed into a venue field. Validate Indian phone numbers (10 digits), required fields and number ranges on the API and in forms.

4.  **Margin not shown.** Quoted ₹23,45,67,890 against cost ₹23,45,67,878 (0.0%) went through without anyone seeing the margin. Show margin (₹ and %) next to quoted and final prices for roles allowed to see cost (Admin, Tech, Accounts; not Sales). No minimum-margin warning or block.

**Security (defence customer data)**

5.  Serve frontend and API over HTTPS; run a production build, not the dev server.

6.  Move the JWT from localStorage to an httpOnly, Secure, SameSite cookie, or add short-lived access tokens with refresh and server-side revocation.

7.  Add security headers on both apps: Content-Security-Policy, X-Frame-Options or frame-ancestors, X-Content-Type-Options, Referrer-Policy, Strict-Transport-Security; remove X-Powered-By.

8.  Self-host fonts instead of loading Google Fonts.

9.  Lock CORS on the API to the frontend\'s origin only.

10. Store file type and size for every upload (currently null); reject non-PDFs where a PDF is required; flag when the same file is uploaded twice on one tender.

11. Admin-created users must set their own password on first login; add password reset.

**UI bugs**

12. Notification and account pop-overs don\'t close on Esc or outside click, and both can be open at once.

13. Notification dates use three formats (\"Sat Jan 16 2027\", \"16/12/2026, 6:26:00 am\", \"16 Jan 2027\"). Use one helper everywhere: 16 Jan 2027, 2:00 pm IST.

14. Roles page drops unsaved changes silently on navigation; add an unsaved-changes prompt.

15. Tender page: the Bid details card stretches with empty space; document names wrap one word per line; the stepper needs sideways scrolling at 1280 px.

16. Admin can\'t correct a finished step. Add an Admin-only \"Correct\" action on any finished step, with a reason, kept in an audit log (who, when, old value, new value).

## Part B -- The 14-step workflow

Every tender moves through these steps in order. A step unlocks when the one before it is done (and its date has passed, where noted). There are **no approval steps** --- no CTO or manager sign-off anywhere. A \"No\" from Tech at step 2 closes the tender as **No-bid** with a reason.

  -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  \#    Step                 Who                                                                        What is recorded                                                                                         Unlocks when
  ----- -------------------- -------------------------------------------------------------------------- -------------------------------------------------------------------------------------------------------- ----------------------------
  1     Upload bid           Sales                                                                      Bid PDF + tech spec PDF; fields read from the PDF, checked by Sales                                      ---

  2     Can we do it?        Tech                                                                       Per spec requirement: Met / Not met / Deviation; decision Yes / No / On hold + reason                    Step 1 done

  3     Cost price           Tech                                                                       Cost price (and BOM)                                                                                     Tech said Yes

  4     Apply on GeM         Sales                                                                      Application documents + quoted price                                                                     Cost price entered

  5     Pre-bid (optional)   Sales                                                                      Date, time, place, who attended; or \"no pre-bid\"                                                       Any time before bid closes

  6     TEC team             Sales picks project manager + Sales attendees; Tech picks Tech attendees   TEC date, time, place, attendees; sends calendar invite (Part F)                                         Step 4 done

  7     Competitors at TEC   Sales                                                                      Who is taking part, picked from the Competitors list                                                     Before TEC date

  8     Who qualified        Sales                                                                      Qualified yes/no per bidder, including us                                                                On or after TEC date

  9     Final bidding        Sales                                                                      Final prices with L1, L2, L3 and bidder for each                                                         We qualified

  10    Result               Automatic                                                                  Won if InsideFPV is L1, otherwise Lost                                                                   Step 9 done

  11    Supply order         Sales                                                                      Order number, order date, days to deliver, delivery location, final BOM link, order PDF                  Result is Won

  12    Delivery             Sales                                                                      Delivery challan, acceptance letter, training attendance sheet, delivered quantities                     Supply order saved

  13    ATP                  Tech + Sales                                                               ATP date, time, place, teams, drones tested/passed, drone acceptance certificate → order **Completed**   Delivery done

  14    Payment received     Accounts                                                                   Date money reached the bank, amount, bank reference (UTR)                                                Order completed
  -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

**Calculated values**

-   *Deliver at site by* = order date + days to deliver.

-   *Dispatch from Surat by* = deliver-by date − transit days for the delivery location (from a settings table, one row per city or state).

-   *Days left* to bid close, TEC, deliver-by and dispatch-by, shown everywhere a date appears.

-   *Margin* = quoted (or final) price − cost price, as ₹ and %.

-   A tender is *At risk* when it closes within 8 days and is blocked or waiting.

## Part C -- Navigation and pages

Left menu, in this order: **My work** · *Bid flow:* Bids, Tech desk, Evaluation, Supply orders · *Records:* Customers, Competitors, Calendar, Documents, Reports · *Admin:* Users, Roles & permissions (keep the existing ones). Show only what the user\'s role can view. Match the mockups for layout and content.

1.  **My work** (home). Role-based list of tasks waiting on the signed-in user, sorted by deadline, each with due time and a button to the right screen. Summary cards: due in 3 days, due this week, waiting on others, bids closing in 7 days. Side panels: Coming up (next dates) and Waiting on others.

2.  **Bids** (steps 1--4). Board with three columns: Tech review → Cost price → Apply on GeM; a List view toggle. Cards sorted by closing time, showing days left (red ≤ 3, amber ≤ 7), bid no., customer, item × qty, tags, owner. Filters: All, Mine, Closing in 7 days, At risk, Reverse auction. Clicking a card opens a panel with progress, next action and what\'s blocking it. \"Upload a bid\" and \"Mark as no-bid\" actions.

3.  **Tech desk** (Tech\'s queue). Reviews, cost prices and Tech TEC attendees to pick, oldest first. Review panel shows only what Tech may see (Part D), the spec PDF, one row per spec requirement (Met / Not met / Deviation), a reason box and Yes / No / On hold.

4.  **Evaluation** (steps 5--10). Table of applied bids: pre-bid, TEC team, competitors, TEC result, final, next action. Opens the tender page.

5.  **Tender page** (one per tender). Header with customer, bid no., item × qty, owner, current step. Summary cards: bid closes, quoted price, cost price + margin, EMD/ePBG. Tabs: **Overview** (all 14 steps with who, status, details), **Bid & Tech** (1--4), **Pre-bid & TEC** (5--8), **Final bidding** (9--10), **Order & delivery** (11--14, with a link to the order), **Documents** (every file for this tender across all stages, with stage, who added it, status).

6.  **Supply orders** (steps 11--14, its own module). Table of orders: won bid (link to tender), customer + location, order no. + date + days, deliver-by, final BOM link, stage (Supply order → Delivery → ATP → Completed → Payment received), next action. A **+ Add supply order** button opens a pop-up; a won bid with no order shows an **Enter supply order** button that opens the same pop-up for that bid. The pop-up starts by picking a won bid (only won bids without an order are listed); customer, item and quantity come from the bid.

7.  **Order page** (one per supply order). \"From tender\" card linking back to the tender; stage bar; Delivery section (documents checklist + total deliverables vs delivered quantities; \"Mark delivery done\" enabled only when complete); ATP section; Payment received section.

8.  **Customers.** One record per buyer unit: organisation, address, CO / 2IC / project officer contacts (validated phones), number of bids and wins. Filled into new tenders automatically.

9.  **Competitors.** One master list (with aliases so \"raphe\" and \"Raphe\" are the same company), picked from on steps 7--9. Shows bids met, qualified, times they were L1, average price gap to us, and a head-to-head history.

10. **Calendar.** Month and week views of pre-bids, TECs, bid closing/opening, ATPs and deliver-by dates, all in IST; a banner showing the Google Calendar sync (Part F).

11. **Documents.** Every file across all tenders, filed under its tender, filterable by type and stage, duplicates flagged.

12. **Reports.** Win rate, bids submitted vs won by month, pipeline value, average margin on won bids, reasons for losing or passing, days from completion to payment.

## Part D -- Roles and permissions

Keep the existing Roles & permissions page (per-module View/Edit and a tender-visibility scope). Rename its modules to match the 14 steps plus Supply orders, Delivery, ATP, Payment, Customers, Competitors, Documents and Reports. Enforce every rule in the API, not only by hiding buttons.

  --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Role                  Can edit                                                                               Can see
  --------------------- -------------------------------------------------------------------------------------- -------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Sales                 Steps 1, 4, 5, 6 (PM + Sales attendees), 7, 8, 9, 11, 12, 13; Customers; Competitors   Everything on tenders they can view, except cost price, BOM cost and margin

  Tech                  Steps 2, 3, 6 (Tech attendees only), 13                                                **Only** the tech spec PDF plus bid no., item, quantity, closing date/time. Never the bid PDF, customer contacts, EMD, quoted, final or cost totals of other bids

  Admin                 Everything, plus \"Correct\" on finished steps (logged)                                Everything

  Accounts (new role)   Step 14                                                                                Supply orders and payments
  --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

-   Sales must not see cost price, BOM cost or margin. Turn \"Cost price: View\" off for the Sales role and enforce it in the API responses, not only the UI.

-   Cost figures pulled from ERPNext (Part F) stay hidden from anyone who isn\'t a manager or Admin.

-   Every step records who did it and when; show this on the tender page.

## Part E -- Data model changes

The **Tender** stays the master record; everything else links to it. Adapt names to the existing schema. Write migrations that keep current data; map the existing statuses onto the new steps and show me the mapping before running it.

  ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Model                    Key fields                                                                                                                                                                                                                                                              Links
  ------------------------ ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- ---------------------------------------------
  Tender (extend)          currentStep, status (Open, No-bid, Won, Lost, Cancelled), noBidReason, bidOpeningAt, offerValidityDays, ministry, department, organisation, reverseAuction, raRule, bidType, pastPerformancePct, experienceYears, miiClass1Required, mseRelaxation, startupRelaxation   Customer, Owner

  SpecRequirement          text, result (Met, Not met, Deviation), note, decidedBy                                                                                                                                                                                                                 Tender

  TenderStepLog            step, action, byUser, at, oldValue, newValue, reason                                                                                                                                                                                                                    Tender (audit log, incl. Admin corrections)

  Customer                 unit name, organisation, address, city, state, pincode                                                                                                                                                                                                                  has many Contacts, Tenders

  Contact                  role (CO, 2IC, Project officer, other), name, phone (10 digits), email                                                                                                                                                                                                  Customer

  Competitor               name, aliases\[\], type (OEM, trader), class1                                                                                                                                                                                                                           ---

  TenderCompetitor         qualified (bool), finalPrice, rank (L1, L2, L3)                                                                                                                                                                                                                         Tender, Competitor (InsideFPV is a row too)

  CalendarEvent            kind (TEC, ATP), googleEventId, start, end, location, status                                                                                                                                                                                                            Tender or SupplyOrder

  SupplyOrder              orderNo, orderDate, daysToDeliver, deliverBy (calculated), deliveryCity, deliveryState, transitDays, dispatchBy (calculated), erpBomName, stage (Supply order, Delivery, ATP, Completed, Payment received)                                                              Tender (one-to-one, must be Won)

  Delivery                 doneAt, challanDocId, acceptanceLetterDocId, trainingSheetDocId                                                                                                                                                                                                         SupplyOrder

  DeliveryLine             section (DRONE, CONTROLLER, GOGGLE...), item, orderedQty, deliveredQty                                                                                                                                                                                                  Delivery

  Atp                      at, location, techTeam\[\], salesTeam\[\], dronesTested, dronesPassed, certificateDocId, completedAt                                                                                                                                                                    SupplyOrder

  Payment                  receivedOn, amount, bankRef (UTR), recordedBy                                                                                                                                                                                                                           SupplyOrder

  Document (extend)        stage (Bid, TEC, Order, Delivery, ATP), type, mimeType, size, sha256 (for duplicate check)                                                                                                                                                                              Tender, optional SupplyOrder

  TransitTime (settings)   city or state, days from Surat                                                                                                                                                                                                                                          ---

  Setting                  calendarSender (bids@insidefpv.com), calendarGroup (trials@insidefpv.com), canvaAcceptanceTemplateUrl                                                                                                                                                                   ---
  ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

## Part F -- Integrations

Build each behind a settings switch, with a \"test connection\" button and clear errors. Keep credentials in environment variables or a secrets store, never in the repo or the database in plain text.

**1. Google Calendar -- TECs and ATPs go to trials@insidefpv.com**

-   When a TEC (step 6) or an ATP (step 13) gets a date, create a Google Calendar event and invite **trials@insidefpv.com** (a Google Group in our Workspace, so every member gets it), plus the named attendees.

-   Title: TEC -- \<customer\> -- \<bid no.\> or ATP -- \<customer\> -- \<order no.\>; location and a link back to the tender or order in the description. Time zone Asia/Kolkata.

-   Save the event id on CalendarEvent. Changing the date or place updates the event; cancelling removes it.

-   Auth: a Google Workspace service account with domain-wide delegation acting as one sending account, or a one-time OAuth connection by that account. Invites are sent from bids@insidefpv.com.

-   Show \"In Google Calendar\" on the tender, the order and the Calendar page once sent.

**2. ERPNext -- final BOM**

-   Our ERPNext is on Frappe Cloud: https://insidefpv.m.frappe.cloud. The final BOM for an order is a BOM with the custom field custom_bom_type = Deliverables (list: /desk/bom?custom_bom_type=Deliverables). Each Deliverables BOM links to a drone BOM and groups items by a Section field (DRONE, CONTROLLER, GOGGLE..., always capitals).

-   In the supply order pop-up, search BOMs through the Frappe REST API filtered on custom_bom_type = Deliverables. Store the BOM name on SupplyOrder and show a link to it in ERPNext.

-   Pull its sections and item quantities into the order\'s Total deliverables table (ordered qty). Apart from the bid details below, don\'t write to ERPNext; never submit or change a BOM\'s items.

-   Use a dedicated API user with read-only access to BOMs. Deliverables BOMs are currently restricted to one user, so I\'ll grant this API user access. Never show BOM cost unless the dashboard user is a manager or Admin.

-   When a Deliverables BOM is linked, write the tender\'s bid no. and customer onto it, the only write to ERPNext. Give the API user write access to those fields only.

**3. Canva -- acceptance letter**

-   Phase 1 (build now): the Delivery section has \"Open format in Canva\" (a link to our template, set in settings) and \"Attach PDF\". The user fills it in Canva, exports a PDF and attaches it.

-   Phase 2 (only if our Canva plan allows it): use the Canva Connect API to fill the template with customer, order no., quantities and date, then export to PDF automatically. Template autofill generally needs Canva Enterprise; check before building.

## Part G -- insideFPV brand and UI rules

The brand is red, black and white. Put the colours below in one theme file (CSS variables or Tailwind theme) and use only those tokens. **Brand red is #ED1C24.**

  -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Token            Hex                  Use
  ---------------- -------------------- ---------------------------------------------------------------------------------------------------------------------------------------------
  brand-red        #ED1C24              Logo, selected tab underline, accents, borders. White text on it is 4.4:1, under the 4.5:1 minimum, so buttons with text use brand-red-dark

  brand-red-dark   #C8161D              Primary buttons and active menu item (white text, 5.9:1), links

  brand-red-tint   #FDECEC              Selected row, selected card ring

  ink              #111111              Sidebar background, headings, body text

  text-muted       #5C5C5C              Secondary text (6:1 on white)

  page             #F5F5F5              Page background

  surface          #FFFFFF              Cards, tables, pop-ups

  border           #E5E5E5              Card and table borders

  success          #145C38 on #E5F5EC   Done, Delivered, Paid

  warning          #92400E on #FEF3C7   Due soon, waiting

  danger           #B42318 on #FDECEA   Overdue, At risk, blocked --- always with a word, never colour alone

  neutral          #111111 on #F0F0F0   In progress, Now

  locked           #52525B on #F4F4F5   Locked, not yet
  -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

**Rules**

-   Write the name as **insideFPV** in running text; the app shell uses the logo files below.

-   Red is for the one main action on a screen and for selection; don\'t use it for decoration. Danger states use the deeper red with a label so they can\'t be mistaken for a button.

-   Fonts: keep Sora for text and Roboto Mono for bid numbers and IDs, self-hosted (Part A #8).

-   All text meets 4.5:1 contrast; touch targets at least 44 px; every icon-only button has an aria-label.

-   One date format everywhere: 18 Dec 2026, 2:00 pm IST; money in Indian format: ₹23,45,67,890.

-   Layout works at 1280 px without sideways scrolling, except wide tables, which scroll inside their own box. At phone width the menu stacks above the content.

**Logo files**

Save both into the repo (for example public/brand/) as PNG, and ask me for SVG versions if you need sharper scaling.

-   **Logomark** (red mark only): top of the black sidebar at 32--36 px next to the words \"INSIDE FPV\" in white and \"Tender Dashboard\" below; browser favicon and app icon; login page on dark backgrounds.

-   **Primary logo** (red mark + black wordmark): only on white or light backgrounds --- login page, the top of generated PDFs (challans, acceptance letters, reports) and email notifications. Never on the black sidebar.

-   Keep clear space around the logo of at least the height of one red bar; never recolour, stretch or add effects.

![insideFPV logomark](media/image1.png){width="2.6666666666666665in" height="2.6666666666666665in"}

![insideFPV primary logo, red and black](media/image2.png){width="6.0in" height="1.75in"}

## Part H -- Delivery order and checks

Build in this order, one pull request per phase. Don\'t start a phase until the previous one passes its checks.

1.  **Fixes:** Part A, with tests for the IST bug and stage gating.

2.  **Data model:** Part E migrations, seed data, existing tenders mapped to the new steps.

3.  **Bid flow:** steps 1--10 --- Bids, Tech desk, Evaluation, the tabbed tender page, Customers, Competitors, Part D permissions.

4.  **Orders:** steps 11--14 --- Supply orders, the add-order pop-up, order page, Documents across stages.

5.  **Integrations:** Part F --- Google Calendar, ERPNext, Canva link.

6.  **Home and reports:** My work per role, Calendar, Reports.

7.  **Brand pass:** Part G across every screen.

**Done when**

-   [ ] A bid PDF with end time 18-12-2026 14:00 shows \"18 Dec 2026, 2:00 pm IST\" everywhere, and the calendar invite is at 2:00 pm IST.

-   [ ] The API refuses any step out of order or before its date, with a clear message.

-   [ ] A Tech user cannot get the bid PDF, EMD, customer contacts or prices through the UI or the API.

-   [ ] A \"No\" from Tech closes the tender as No-bid with the reason shown.

-   [ ] Result is set automatically from L1; nobody can mark Won by hand.

-   [ ] A supply order can only be created for a won tender with no order yet, and links both ways.

-   [ ] Deliver-by and dispatch-by dates are correct for a test city in the transit table.

-   [ ] \"Mark delivery done\" stays off until the challan, acceptance letter and training sheet are attached and quantities entered.

-   [ ] Attaching the drone acceptance certificate marks the order Completed; payment fields then open.

-   [ ] Every document added on an order also appears on its tender\'s Documents tab.

-   [ ] Setting, moving and cancelling a TEC or ATP creates, updates and removes the event for trials@insidefpv.com.

-   [ ] Picking a Deliverables BOM fills the deliverables table; no cost shows to non-managers.

-   [ ] Security headers present, HTTPS on, production build, no token in localStorage.

**Decisions already made**

-   Payment received (step 14) is recorded by a new **Accounts** role.

-   Calendar invites are sent from **bids@insidefpv.com** to trials@insidefpv.com.

-   The dashboard writes the bid no. and customer onto the linked Deliverables BOM in ERPNext.

-   Sales does not see cost price, BOM cost or margin.

-   Brand red is **#ED1C24**.

-   No minimum-margin warning.

-   Transit days per city are entered by the team in the settings table; seed it empty.
