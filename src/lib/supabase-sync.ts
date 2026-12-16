export interface SupabaseIntegrationStatus {
  configured: boolean;
  status: "connected" | "pending_configuration";
  missingEnvVars: string[];
  schemas: string[];
  projectUrlHost: string | null;
}

export function getSupabaseStatus(): SupabaseIntegrationStatus {
  const url = process.env["SUPABASE_URL"]?.trim() ?? "";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim() ?? "";
  const anonKey = process.env["SUPABASE_ANON_KEY"]?.trim() ?? "";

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
  };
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
