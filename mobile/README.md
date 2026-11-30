# SafeCircle Mobile

Native Expo application for the existing SafeCircle API. It uses the current
authentication, SOS, pool, invitation, location, and chat endpoints; it does not
connect to MongoDB directly.

## Run on Android

1. Copy `.env.example` to `.env`; it points to the hosted backend. For local
   development, set `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SOCKET_URL` to the
   development computer's reachable LAN address and keep the phone on the same
   network. The local backend must be reachable on port 5000.
2. From this directory run `npm install`, then `npm start`. Press `a` to open an
   Android emulator or scan the QR code with Expo Go on a phone.
3. Expo Go includes the map library. A standalone Android build also needs a
   restricted Google Maps Android API key in `GOOGLE_MAPS_API_KEY` at build
   time. This key is public app configuration, not a backend credential.

The backend API URL is exposed to the app bundle; do not put database
credentials, JWT signing secrets, or other server secrets in mobile env files.

## Backend integration

Authentication calls `POST /api/auth/register`, `POST /api/auth/login`, and
`GET /api/auth/me`. Alerts reuse `/api/sos/location`, `/api/sos/send`, and the
existing `/api/pools` routes and Socket.IO event contract.

- `GET /api/zones/reviews?west=&south=&east=&north=&limit=` returns published
  reports in the requested map bounds (maximum 100).
- Authenticated `POST /api/zones/reviews` creates a timestamped community report.
- Authenticated `POST /api/zones/reviews/:reviewId/reports` flags a report for
  moderation; the same user cannot report the same review twice.
- Moderator-only `GET /api/zones/moderation/reports` and
  `PATCH /api/zones/reviews/:reviewId/moderation` expose the moderation queue
  and allow publishing or hiding a report.

Classification is an attributed, timestamped community opinion, not verified
ground truth. Conflicting reviews should remain visible rather than being
silently collapsed into one safety score.

The backend adds `role: "member" | "moderator"` to users. New and existing
accounts remain members by default; an operator must promote trusted accounts
directly in MongoDB before they can use moderator endpoints. Registration does
not accept a role.
