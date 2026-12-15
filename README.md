# Bit Byte Technologies — WhatsApp Cloud API SaaS Platform

Multi-tenant WhatsApp Business SaaS platform powered by **Meta WhatsApp Cloud API v21.0**, **Django REST Framework**, **Neon PostgreSQL**, and **React + TypeScript + Vite**.

---

## Architecture & Directory Structure

```text
WhatsApp/
├── backend/                     # Django 6 + DRF REST API
│   ├── apps/                    # Modular domain apps
│   │   ├── analytics/           # Usage & delivery reports
│   │   ├── authentication/      # JWT auth, user roles (SUPERADMIN / CLIENT)
│   │   ├── billing/             # Dual-cost wallet, rates, GST, usage ledger
│   │   ├── campaigns/           # Broadcasts & recipient delivery logs
│   │   ├── chatbot/             # AI auto-reply & knowledge base
│   │   ├── clients/             # Multi-tenant client onboarding & rates
│   │   ├── core/                # Shared permissions, middleware, encryption
│   │   ├── inbox/               # Live team chat & 24h session replies
│   │   ├── media_library/       # Media uploads & Meta media proxy
│   │   ├── settings_manager/    # Platform secrets & default pricing
│   │   ├── templates_manager/   # Meta templates & OTP API
│   │   ├── webhooks/            # Meta webhook verification & HMAC-SHA256 ingestion
│   │   └── whatsapp/            # WABA / Phone Number management & Embedded Signup
│   ├── bitbyte_whatsapp/        # Django settings, root URLs, WSGI
│   ├── build.sh                 # Render production build script
│   ├── Procfile                 # Gunicorn entrypoint
│   └── requirements.txt
│
└── frontend/                    # React 18 + TypeScript + Tailwind CSS + Vite
    ├── public/assets/           # Active static images (Logo-Icon.png, Hero-Bg.png)
    └── src/
        ├── components/          # Reusable UI primitives & role layouts
        ├── context/             # AuthContext & tenant state
        ├── services/            # Centralized API client (api.ts)
        ├── types/               # Shared TypeScript interfaces
        └── views/
            ├── admin/           # Superadmin-only screens
            ├── client/          # Client-only screens
            ├── shared/          # Shared dashboard modules (Inbox, Contacts, Billing, etc.)
            └── public/          # Landing, Login, Register, Legal compliance pages
```

---

## Admin WhatsApp usage

The admin overview's WhatsApp usage filter counts usage records by category. The
1-month, 3-month, 6-month, and 1-year options cover the last 30, 90, 180, and
365 days respectively; All time includes all records. Counts follow the
selected client workspace.

---

## Client workspace access

Public registration creates a new client workspace and a client administrator.
It cannot join an existing workspace or create a superadmin. Membership changes
are managed by a superadmin. Client users without an assigned workspace cannot
access platform-wide wallet or analytics data.

For environment-based superadmin login, configure both `ADMIN_EMAIL` and
`ADMIN_PASSWORD` securely in Render. Passwords are case-sensitive. An existing
account at that email must already be an active superadmin; it is never promoted
automatically. Rotate any credentials previously present in source code.

---

## E-commerce carousel

The E-commerce service reuses the selected workspace's approved Marketing
carousel templates and the existing campaign, billing, and WhatsApp delivery
flow. Sync templates from Meta, select the approved template, enter each
campaign card's product details and JPEG/PNG image, and choose opted-in
contacts. Product details are entered for that campaign rather than saved in a
separate product catalog. Card variable `{{1}}` is the product name and
`{{2}}` is its price/offer. The default card text bolds only the product name;
keep the main message body free of variables unless personalization is needed.

Meta requires the sent carousel to have exactly the number of cards defined
when its template was approved. A 10-card template must be sent with 10 cards;
to send 5 products, select a separately approved 5-card template.

Each campaign card may have a percentage offer between 0 and 100. The
discounted price is rounded to two decimal places. Campaign cards preserve the
original price, percentage, and offer price so later edits do not change
previous campaigns. The carousel preview illustrates the original and
discounted prices; verify WhatsApp's rendering of the price formatting with the
approved template.

Product images require the configured Cloudinary credentials. Incoming
e-commerce button replies require `META_APP_SECRET` for webhook signature
verification. A click creates a new request; it does not confirm an order.
Requests are stored separately from lorry bookings. Carousel image upload,
template approval, delivery, and webhook behavior must be verified with an
approved template and a controlled WhatsApp account before production use.

---

## Team inbox isolation

The team inbox shows only the signed-in client's conversations. For a
superadmin, it uses the workspace owning the WhatsApp account identified by
`META_PHONE_NUMBER_ID`; if that setting is empty, the superadmin's assigned
client workspace is used. If neither is configured, the inbox reports an
error instead of showing other clients' conversations.

---

## Local Development Setup

### 1. Backend (Django API)
```bash
cd backend
cp .env.example .env             # Configure DATABASE_URL, DJANGO_SECRET_KEY, META_* keys
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 0.0.0.0:8000
```

### 2. Frontend (Vite Dev Server)
```bash
cd frontend
cp .env.example .env             # VITE_API_BASE_URL=/api
npm install
npm run dev
```

---

## Production Deployment (Render)

1. Push changes to `main`.
2. Render executes `backend/build.sh` (installs Python deps, builds `frontend/dist`, runs `collectstatic`, `migrate`, and `seed_platform`).
3. Render starts the server via `backend/Procfile` (`gunicorn bitbyte_whatsapp.wsgi:application`).
