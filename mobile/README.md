# SafeCircle Mobile

Native Expo application for the existing SafeCircle API. It uses the current
authentication, SOS, pool, invitation, location, and chat endpoints; it does not
connect to MongoDB directly.

## Run on Android

1. Copy `.env.example` to `.env`. It is preconfigured for the deployed SafeCircle
   API. For local development, set `EXPO_PUBLIC_API_URL` to the emulator URL
   ending in `/api` and `EXPO_PUBLIC_SOCKET_URL` to the same host without
   `/api`; a physical phone needs the development computer's reachable LAN
   address.
2. From this directory run `npm install`, then `npm start`. Press `a` to open an
   Android emulator or scan the QR code with Expo Go on a phone.
3. Expo Go includes the map library. A standalone Android build also needs a
   restricted Google Maps Android API key in `GOOGLE_MAPS_API_KEY` at build
   time. This key is public app configuration, not a backend credential.

The backend API URL is exposed to the app bundle; do not put database
credentials, JWT signing secrets, or other server secrets in mobile env files.

## Diagnostics and current feature coverage

The **Diagnostics** tab tests authenticated API access (`/auth/me` and
`/pools/active`), probes the Socket.IO connection, shows the configured service
URLs, and lists recent app/API/socket/location events. The trace is in-memory
and capped at 250 events. It excludes credentials, coordinates, and chat
message contents; use **Share** to export a safe diagnostic summary.

The mobile Socket.IO client uses Socket.IO's default transport negotiation:
it starts with HTTP long-polling and upgrades to WebSocket when available. If a
phone or network cannot maintain WebSocket, polling can keep the connection
working. It automatically reconnects and re-joins the active pool when the
connection returns.

The screen also identifies backend capabilities that are incomplete in the
current app/server contract. SOS creation, invitations to connected clients,
pool actions, pool-member location updates, text chat, and zone reviews are
implemented. Background push delivery, a ringing alarm, background location,
live tracking of non-member invitees, and voice rooms are not implemented.
Moderator endpoints exist, but the app has no moderator interface. Marketplace
is a placeholder.

Socket probing verifies that the client can establish an authenticated
Socket.IO connection; it does not prove that push alerts, background execution,
or voice are available. If the deployed host cannot keep a Socket.IO connection
open, the Diagnostics tab will report that transport failure. This app does not
change or deploy the backend.

## Backend integration

Authentication calls `POST /api/auth/register`, `POST /api/auth/login`, and
`GET /api/auth/me`. Alerts reuse `/api/sos/location`, `/api/sos/send`, and the
existing `/api/pools` routes and Socket.IO event contract.

- `GET /api/zones/reviews?west=&south=&east=&north=&limit=` returns published
  reports and radius-based community zones in the requested map bounds (maximum
  100), with `capabilities.radiusZones` and
  `capabilities.singleReportZones` indicating server support. A published
  report can independently create a zone.
- Authenticated `POST /api/zones/reviews` creates a timestamped community report
  with `radiusMeters` set to 100, 250, 500, 1000, or 2000.
- Authenticated `POST /api/zones/reviews/:reviewId/reports` flags a report for
  moderation; the same user cannot report the same review twice.
- Moderator-only `GET /api/zones/moderation/reports` and
  `PATCH /api/zones/reviews/:reviewId/moderation` expose the moderation queue
  and allow publishing or hiding a report.

Classification is an attributed, timestamped community opinion, not verified
ground truth. Each circle is bounded to 2 km, and conflicting or overlapping
reports remain visible rather than being silently collapsed into one safety
score.

The Zone Mapping map also loads nearby mapped police, hospital, clinic, fire,
ambulance, pharmacy, and women's-support locations through the authenticated
`GET /api/emergency-services?latitude=&longitude=&radiusMeters=` endpoint.
This endpoint uses the server-side `SCRAPINGDOG_API_KEY` and ScrapingDog's
Google Maps search API; it requests one page per category with bounded
concurrency, retries a transient rate limit once, filters by 5/15/25 km, and
caches nearby results. The expandable Emergency
services list opens places in Google Maps and provides India emergency (112),
women (181), and child (1098) helpline actions. Listings may be incomplete or
outdated.

Demo data is not seeded from the user-facing map. Operators can add eight
clearly labeled, fictional JECRC University/Jagatpura sample reports from the
backend directory with
`DEMO_CONTRIBUTOR_ID=<existing-user-id> npm run seed:jecrc-demo -- --confirm-write`.
The script uses `MONGODB_URI` from the backend environment, refuses a partial
or duplicate seed, and writes published demo reports. Hide them in moderator
tools when testing is complete.

The backend adds `role: "member" | "moderator"` to users. New and existing
accounts remain members by default; an operator must promote trusted accounts
directly in MongoDB before they can use moderator endpoints. Registration does
not accept a role.
