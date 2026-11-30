# SafeCircle web frontend

The frontend contains the SafeCircle web client and a moderator-only local
control room.

## Run locally

```sh
npm ci
npm run dev
```

Open the Vite URL and go to `/admin` for the moderator console. Sign in through
the existing web app first, or follow its sign-in link from the console. The
dashboard uses the API URL in `.env.example` by default; override it with
`VITE_API_URL` (including `/api`) and `VITE_SOCKET_URL` when needed.

The console checks the signed-in user with `GET /api/auth/me`. Only accounts
whose existing role is `moderator` can load the reports queue or submit
moderation actions. The dashboard does not create accounts, grant roles, or
modify server configuration.

## Moderator console

The `/admin` page includes:

- A moderator-gated overview with reported-review, community-flag and
  classification counts.
- Backend HTTP reachability and moderation API status. The root HTTP response
  is only a reachability check; it is not a database or Socket.IO health check.
- A searchable, filterable queue of reported published zone reviews, including
  contributor, description, location, flag reasons and prior moderation notes.
- Actions to keep a review published or hide it, with an optional 500-character
  moderation note.
- A platform-coverage inventory that distinguishes implemented capabilities
  from APIs the server does not expose.

The moderation queue uses `GET /api/zones/moderation/reports`; actions use
`PATCH /api/zones/reviews/:reviewId/moderation`. Hidden reports are removed
from the public zone-review map and do not appear in the reported-published
queue.

## Current API limits

This is a dashboard over the existing server contract, not a database console.
The current API does not expose administrator endpoints for listing or
managing users, browsing all SOS pools, viewing global live locations or chat,
inspecting database/socket metrics, or viewing a complete moderation audit
history. Those features cannot be implemented reliably in this frontend alone.
