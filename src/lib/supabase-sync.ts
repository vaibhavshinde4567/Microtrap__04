export interface SupabaseIntegrationStatus {
  configured: boolean;
  status: "connected" | "pending_configuration";
  missingEnvVars: string[];
  schemas: string[];
  projectUrlHost: string | null;
  realtimeEnabled: boolean;
  serviceRoleConfigured: boolean;
}

export interface SupabasePublicConfig {
  configured: boolean;
  url: string | null;
  anonKey: string | null;
  realtimeTables: string[];
}

export function isServiceRoleJwt(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const payloadJson = Buffer.from(parts[1]!, "base64url").toString("utf8");
    const payload = JSON.parse(payloadJson) as { role?: string };
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

export function getSupabaseStatus(): SupabaseIntegrationStatus {
  const url = process.env["SUPABASE_URL"]?.trim() || process.env["VITE_SUPABASE_URL"]?.trim() || "";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim() ?? "";
  const anonKey =
    process.env["SUPABASE_ANON_KEY"]?.trim() || process.env["VITE_SUPABASE_ANON_KEY"]?.trim() || "";

  const missingEnvVars: string[] = [];
  if (!url) missingEnvVars.push("SUPABASE_URL");
  if (!serviceKey) missingEnvVars.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!anonKey) missingEnvVars.push("SUPABASE_ANON_KEY");

  let projectUrlHost: string | null = null;
  if (url) {
    try {
      projectUrlHost = new URL(url).host;
    } catch {
      projectUrlHost = null;
    }
  }

  return {
    configured: Boolean(url && serviceKey),
    status: url && serviceKey ? "connected" : "pending_configuration",
    missingEnvVars,
    schemas: [
      "shared_registry",
      "user_data",
      "manufacturer_data",
      "government_data",
      "automation_data",
    ],
    projectUrlHost,
    realtimeEnabled: Boolean(url && anonKey && !isServiceRoleJwt(anonKey)),
    serviceRoleConfigured: Boolean(serviceKey),
  };
}

/**
 * Returns ONLY public, client-safe Supabase credentials (URL + anon key).
 * Never exposes SUPABASE_SERVICE_ROLE_KEY to the browser.
 */
export function getSupabasePublicConfig(): SupabasePublicConfig {
  const url = process.env["SUPABASE_URL"]?.trim() || process.env["VITE_SUPABASE_URL"]?.trim() || "";
  const anonKey =
    process.env["SUPABASE_ANON_KEY"]?.trim() || process.env["VITE_SUPABASE_ANON_KEY"]?.trim() || "";

  const safeAnon = anonKey && !isServiceRoleJwt(anonKey) ? anonKey : "";
  const configured = Boolean(url && safeAnon);

  return {
    configured,
    url: configured ? url : null,
    anonKey: configured ? safeAnon : null,
    realtimeTables: [
      "flow_readings",
      "filter_alerts",
      "ai_analyses",
      "in_app_notifications",
      "filter_maintenance_status",
      "cleaning_reminders",
      "collection_batches",
      "automation_events",
    ],
  };
}

export async function checkSupabaseRestConnectivity(): Promise<{
  ok: boolean;
  status: "connected" | "pending_configuration" | "error";
  detail: string;
}> {
  const url = process.env["SUPABASE_URL"]?.trim() ?? "";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim() ?? "";

  if (!url || !serviceKey) {
    return {
      ok: false,
      status: "pending_configuration",
      detail: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured.",
    };
  }

  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/`, {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        status: "error",
        detail: `Supabase REST returned HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      status: "connected",
      detail: "Supabase REST API reachable.",
    };
  } catch (err) {
    return {
      ok: false,
      status: "error",
      detail: err instanceof Error ? err.message : "Failed to reach Supabase REST API",
    };
  }
}

export async function syncRecordToSupabaseRest(params: {
  schema:
    "shared_registry" | "user_data" | "manufacturer_data" | "government_data" | "automation_data";
  table: string;
  row: Record<string, unknown>;
}): Promise<{ ok: boolean; status: string; error?: string }> {
  const url = process.env["SUPABASE_URL"]?.trim();
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  if (!url || !serviceKey) {
    return {
      ok: false,
      status: "pending_configuration",
      error: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured.",
    };
  }

  try {
    const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${encodeURIComponent(params.table)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Profile": params.schema,
        Prefer: "return=minimal,resolution=merge-duplicates",
      },
      body: JSON.stringify(params.row),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return {
        ok: false,
        status: "failed",
        error: `Supabase REST ${params.schema}.${params.table} HTTP ${res.status}: ${txt.slice(0, 160)}`,
      };
    }
    return { ok: true, status: "synced" };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      error: err instanceof Error ? err.message : "Supabase REST sync failed",
    };
  }
}

export async function pushAutomationEventToSupabase(params: {
  eventType: string;
  accountCode?: string | null;
  organisationCode?: string | null;
  deviceId?: string | null;
  payload: Record<string, unknown>;
}): Promise<{ ok: boolean; status: string; error?: string }> {
  const url = process.env["SUPABASE_URL"]?.trim();
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  const sharedSecret = process.env["N8N_SHARED_SECRET"]?.trim();

  if (!url || !serviceKey) {
    return {
      ok: false,
      status: "pending_configuration",
      error: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured.",
    };
  }

  try {
    const endpoint = `${url.replace(/\/+$/, "")}/functions/v1/process-event`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${serviceKey}`,
    };
    if (sharedSecret) {
      headers["x-n8n-shared-secret"] = sharedSecret;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        event_type: params.eventType,
        event_payload: {
          ...params.payload,
          device_id: params.deviceId ?? null,
          account_code: params.accountCode ?? null,
          organisation_code: params.organisationCode ?? null,
        },
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return {
        ok: false,
        status: "failed",
        error: `Supabase Edge Function HTTP ${res.status}: ${txt.slice(0, 180)}`,
      };
    }

    return { ok: true, status: "synced" };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      error: err instanceof Error ? err.message : "Supabase sync request failed",
    };
  }
}
