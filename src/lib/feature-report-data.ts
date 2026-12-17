export interface FeatureReportItem {
  name: string;
  details: string;
  scope: string;
}

export interface FeatureReportSection {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  items: FeatureReportItem[];
}

export const FEATURE_REPORT_META = {
  title: "MicroTrap Platform — Implemented Features & Architecture Report",
  subtitle: "Catch it. Track it. Reuse it.",
  organization:
    "Team Aqua Nova · Electronics & Communication Engineering, Government SKSJTI Bengaluru",
  authors: ["Noor Afshar", "Vaibhav Vijaykumar Shinde", "Madeeha Yamen"],
  documentCode: "MT-EXEC-REP-v1.0",
  hardwareProfile: "ESP8266 + YF-S201 Inline Hall Flow Sensor (Flow-Only Default)",
};

export const FEATURE_REPORT_SECTIONS: FeatureReportSection[] = [
  {
    id: "sec-1",
    number: "01",
    title: "Unified Access, Authentication & Role-Based Isolation",
    subtitle:
      "Account categories, verification workflows, session hardening, and multi-tenant isolation",
    items: [
      {
        name: "3-Category Unified Access Portal",
        details:
          "Dedicated onboarding and sign-in portals for Residential/Hostel Users (MT-U-XXX), Textile Manufacturers (MT-MFG-XXX), and Government Environmental Authorities (MT-GOV-XXX).",
        scope: "Portal UI & RBAC",
      },
      {
        name: "Password + Passwordless Email OTP Login",
        details:
          "Supports standard salted scrypt password authentication as well as 6-digit Email OTP login codes dispatched via Brevo Transactional Email API.",
        scope: "Auth API & UI",
      },
      {
        name: "6-Digit Email Verification & Recovery",
        details:
          "Brevo-delivered 6-digit verification codes during sign-up, plus Forgot Password and Lost Phone recovery supporting permanent backup recovery codes and remote session revocation.",
        scope: "Brevo Email & Security",
      },
      {
        name: "Strict Role Isolation & Security Controls",
        details:
          "HTTP-only cookie and Bearer token sessions, per-route CSRF origin checks, in-memory rate limiting, and audit trails preventing cross-role portal access.",
        scope: "Backend Middleware",
      },
    ],
  },
  {
    id: "sec-2",
    number: "02",
    title: "QR Sticker Scanning, 1-Scan Auto-Connect & Device Security",
    subtitle: "Company QR schema, test/production validation, and ownership protection",
    items: [
      {
        name: "Camera & Photo QR Decoding",
        details:
          "Browser-native BarcodeDetector with jsQR fallback across live webcam feeds and uploaded sticker photos.",
        scope: "QR Scanner",
      },
      {
        name: "Standardized Company QR Schema (v1.0)",
        details:
          "Structured JSON payload carrying filter_id, qr_token, claim_code, sensor_mode ('flow_only' or 'multi_sensor'), optional model/mfg_code/environment, and strict exclusion of secret ESP8266 deviceKey.",
        scope: "QR Parser & Mfg Portal",
      },
      {
        name: "1-Scan Auto-Connect & Pre-Auth Linking",
        details:
          "Scanning while signed in links the unit and enables Cloud Sync immediately; scanning while signed out stores pending QR state and auto-claims after sign-up verification.",
        scope: "Telemetry Store",
      },
      {
        name: "Test vs Production QR Validation & Ownership",
        details:
          "Explicit TEST and PRODUCTION QR badges routed through identical server token checks, claim-code invalidation, ownership transfer requests, QR replacement, unpairing, and ESP8266 key rotation.",
        scope: "QR Security API",
      },
    ],
  },
  {
    id: "sec-3",
    number: "03",
    title: "10-Screen User Dashboard (Flow-Only & Structured Telemetry)",
    subtitle: "End-to-end household & hostel monitoring, wash coaching, and fibre recovery",
    items: [
      {
        name: "Home, Live Wash Monitor & Wash History",
        details:
          "Plain-language filter health card, washes-until-clean estimate, live YF-S201 flow rate (L/min), flow-derived mesh load (%), chamber level (%), hardware OLED/LED/buzzer indicators, and wash session charts.",
        scope: "Screens 1–3",
      },
      {
        name: "Wash Coach & Alerts Console",
        details:
          "Load tagging by fabric, cycle, and temperature (unlocking habit comparisons after 3+ tagged washes across 2+ habits) alongside real-time clog, sudden flow drop, and offline alerts.",
        scope: "Screens 4–5",
      },
      {
        name: "5-Step Cleaning Guide & Fibre Bank",
        details:
          "Safety-guided filter rinsing checklist, dry-fibre logging, pouch QR code generation, drop-off partner verification, and reward points ledger.",
        scope: "Screens 6–7",
      },
      {
        name: "Fibre Traceability, Impact Card & Manager Fleet",
        details:
          "4-stage chain from collection to composite tile crafting, downloadable PNG impact cards with strict Measured/Estimated/User-entered labels, and multi-filter block leaderboard.",
        scope: "Screens 8–10",
      },
    ],
  },
  {
    id: "sec-4",
    number: "04",
    title: "Chamber Maintenance, Escalating Reminders & Email Alerts",
    subtitle: "Automated cycle counting, 4-stage escalation, and Brevo alert dispatch",
    items: [
      {
        name: "Filter vs Chamber Cleaning Separation",
        details:
          "Tracks cumulative filter cleaning cycles against unit chamber capacity thresholds, raising chamber-cleaning alerts without confusing routine screen rinsing with chamber emptying.",
        scope: "Maintenance Engine",
      },
      {
        name: "4-Stage Reminder Escalation Schedule",
        details:
          "Configurable 24h, 48h, 72h, and 168h escalation cadence with user postpone/dismiss controls and in-dashboard + Brevo email delivery tracking.",
        scope: "Reminders API",
      },
      {
        name: "Photo-Verified Chamber Reset",
        details:
          "Guided ChamberCleaningModal capturing confirmation check, collected wet/dry weight entry, and optional photographic proof to reset cycle counters safely.",
        scope: "Maintenance UI",
      },
    ],
  },
  {
    id: "sec-5",
    number: "05",
    title: "Manufacturer Partner & Government Environmental Portals",
    subtitle: "Industrial fleet management, chain-of-custody ledgers, and non-PII public oversight",
    items: [
      {
        name: "Manufacturer Fleet, Factories & QR Generation",
        details:
          "Multi-factory site setup, industrial unit registration with flow_only default, instant Company QR JSON sticker rendering, and one-time ESP8266 device key issuance.",
        scope: "Manufacturer Portal",
      },
      {
        name: "Collection Ledger, Lab Samples & Team RBAC",
        details:
          "Batch chain-of-custody tracking (measured vs estimated weights), certified lab microplastic sample records, service ticket dispatch, and 5 granular employee RBAC roles.",
        scope: "Industrial Operations",
      },
      {
        name: "Government Sewage & Compliance Oversight",
        details:
          "Strict non-PII municipal visibility over opt-in verified manufacturers, aggregate recovered microfibre kg, and compliance/manufacturer verification actions.",
        scope: "Government Portal",
      },
    ],
  },
  {
    id: "sec-6",
    number: "06",
    title: "Backend PostgreSQL Pipeline, ESP8266 Firmware & n8n Automation",
    subtitle: "Zero-cost telemetry ingestion, Drizzle schema, and 9 Self-Hosted n8n workflows",
    items: [
      {
        name: "ESP8266 -> n8n Webhook -> PostgreSQL Dataflow",
        details:
          "YF-S201 Hall flow packets from ESP8266 route through n8n Webhook 09 into /api/esp32/telemetry with x-device-key and N8N_SHARED_SECRET verification, persisted in PostgreSQL via Drizzle ORM.",
        scope: "Telemetry Pipeline",
      },
      {
        name: "Flow-Only Database Schema & Calculation Engine",
        details:
          "Nullable turbidity/pressure columns and filters.sensor_mode ('flow_only' default) ensure flow-only sensors compute load deterministically without raising false NTU/kPa sensor faults.",
        scope: "Drizzle & Logic",
      },
      {
        name: "9 Exportable n8n Workflows & Supabase SQL Pack",
        details:
          "Pre-built JSON workflows for cleaning reminders, collection requests, collector assignment, pickup scheduling, weight verification, facility handover, government reporting, error alerts, and ESP8266 ingest.",
        scope: "microtrap-n8n-workflows",
      },
    ],
  },
];
