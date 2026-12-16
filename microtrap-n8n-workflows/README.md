# MicroTrap n8n Automation & Supabase Integration Guide

## Overview
This package provides a zero-cost automation suite connecting the MicroTrap application and Supabase Cloud database with self-hosted n8n Community Edition.

## Setup Instructions

### 1. Supabase Database Schema
1. Open your Supabase project SQL Editor.
2. Run the SQL statements provided in `supabase-schemas.sql`.
3. Verify that schemas (`user_data`, `manufacturer_data`, `government_data`, `shared_registry`, `automation_data`) and RLS policies are created successfully.

### 2. Deploying Supabase Edge Functions
1. Install Supabase CLI (`npm i -g supabase`).
2. Link your project: `supabase link --project-ref your-project-ref`
3. Deploy the event queue function:
   ```bash
   supabase functions deploy process-event
   ```

### 3. Running n8n Locally via Docker Compose
1. Open terminal in `microtrap-n8n-workflows/`.
2. Start n8n:
   ```bash
   docker-compose up -d
   ```
3. Access n8n at `http://localhost:5678`. Set up your owner login.

### 4. Importing Workflows
1. In n8n, click **Workflows** -> **Import from File**.
2. Select files `01-cleaning-reminders.json` through `08-error-handler.json`.
3. Configure your Supabase Service Role credential in n8n (`httpHeaderAuth` with header `Authorization: Bearer <service_role_key>` and `apikey: <service_role_key>`).
4. Workflow `01-cleaning-reminders.json` creates in-app notification rows in `user_data.in_app_notifications` (no email, SMTP, Brevo, or WhatsApp delivery).
5. To push background AI clogging predictions or notifications from n8n into the MicroTrap backend, call `POST /api/webhooks/n8n` with header `x-n8n-shared-secret: <N8N_SHARED_SECRET>`.

### 5. Environment Variables
Ensure your deployment environment has:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `VITE_SUPABASE_URL` (optional for client build-time config)
- `VITE_SUPABASE_ANON_KEY` (optional for client build-time config; never put service role key in `VITE_*`)
- `N8N_WEBHOOK_URL`
- `N8N_SHARED_SECRET`
- `GEMINI_API_KEY`

