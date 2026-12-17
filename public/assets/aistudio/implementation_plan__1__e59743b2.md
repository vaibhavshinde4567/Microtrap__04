# Implementation Plan — MicroTrap Platform & Hardware Integration (Completed)

This implementation plan summarizes all completed modules and production-grade architectures built for the MicroTrap platform.

## 1. Brevo Transactional Email & OTP Authentication
- **Implementation**: `/src/lib/brevo-email.ts`, `/src/routes/api/auth/register.ts`, `/src/routes/api/auth/login.ts`, `/src/routes/api/auth/recover.ts`.
- **Features**:
  - Dispatches 6-digit verification codes for sign-up, one-time Passwordless Email OTP sign-in, and account password recovery via Brevo SMTP / HTTP API.
  - Automatic fallback to sandbox preview mode when `BREVO_API_KEY` is not yet provided.
- **Required User Inputs**:
  - `BREVO_API_KEY`: Brevo v3 SMTP API key.
  - `BREVO_SENDER_EMAIL`: Verified sender email address (e.g., `alerts@microtrap.org`).
  - `BREVO_SENDER_NAME` (optional): Sender display name (defaults to `"MicroTrap Alerts"`).

## 2. ESP8266 -> n8n Webhook -> PostgreSQL Telemetry Pipeline
- **Implementation**: `/src/routes/api/esp32/telemetry.ts`, `/src/db/schema.ts`, `/microtrap-n8n-workflows/09-esp8266-telemetry-ingest.json`.
- **Features**:
  - Accepts YF-S201 Hall flow sensor packets from ESP8266 hardware via n8n Self-Hosted Webhook 09.
  - Verifies `x-device-key` and optional `x-n8n-secret` (`N8N_SHARED_SECRET`), persisting real-time metrics in PostgreSQL via Drizzle ORM.
- **Required User Inputs**:
  - `N8N_SHARED_SECRET` (optional): Shared webhook signature secret configured in n8n.
  - ESP8266 Device Key: Issued per filter unit via Manufacturer Portal.

## 3. Standardized Company QR v1.0 & 1-Scan Auto-Connect
- **Implementation**: `/src/lib/qr-parser.ts`, `/src/lib/qr-validation.ts`, `/components/QrFilterModal.tsx`, `/components/ManufacturerPortal.tsx`.
- **Features**:
  - Company QR JSON schema carries `filter_id`, `qr_token`, `claim_code`, and `sensor_mode` (`"flow_only"` default for YF-S201 hardware).
  - Secret `deviceKey` stays inside ESP8266 firmware and is never printed on stickers.
  - 1-Scan Auto-Connect links units instantly if signed in or caches pending state for post-registration linking.

## 4. Flow-Only Structured Dashboard & 10 Screens
- **Implementation**: `/src/components/screens/HomeScreen.tsx`, `/src/components/screens/LiveAndHistoryScreens.tsx`, `/src/lib/analysis.ts`, `/src/lib/esp32.ts`.
- **Features**:
  - Flow-only sensor mode calculates deterministic filter mesh load from flow drop relative to the 12.0 L/min clean baseline without raising false turbidity (`0 NTU`) or pressure (`0 kPa`) faults.
  - Complete 10-screen user journey (Home, Live Wash, History, Wash Coach, Alerts, Cleaning Guide, Fibre Bank, Trace, Impact, Manager).

## 5. Printable Executive Feature PDF Report
- **Implementation**: `/src/routes/feature-report.tsx`, `/src/lib/feature-report-data.ts`, `/src/styles.css`.
- **Features**:
  - Branded Team Aqua Nova executive document at `/feature-report` featuring A4/US Letter paper toggles, `@media print` CSS, and an exact 6-section feature inventory with strict data provenance labels (`Measured`, `Estimated`, `User-entered`).
