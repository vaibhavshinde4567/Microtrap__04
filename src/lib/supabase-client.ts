import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = "";

export interface ClientSupabaseConfig {
  url: string | null;
  anonKey: string | null;
}

function isServiceRoleTokenBrowser(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const json = atob(padded);
    const parsed = JSON.parse(json) as { role?: string };
    return parsed.role === "service_role";
  } catch {
    return false;
  }
}

export function resolvePublicSupabaseConfig(override?: ClientSupabaseConfig | null): {
  configured: boolean;
  url: string | null;
  anonKey: string | null;
} {
  const envUrl =
    (typeof import.meta !== "undefined" &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[
        "VITE_SUPABASE_URL"
      ]?.trim()) ||
    "";
  const envAnon =
    (typeof import.meta !== "undefined" &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[
        "VITE_SUPABASE_ANON_KEY"
      ]?.trim()) ||
    "";

  const url = override?.url?.trim() || envUrl || "";
  const anonKey = override?.anonKey?.trim() || envAnon || "";

  if (!url || !anonKey || isServiceRoleTokenBrowser(anonKey)) {
    return { configured: false, url: null, anonKey: null };
  }

  return { configured: true, url, anonKey };
}

export function getSupabaseBrowserClient(
  override?: ClientSupabaseConfig | null,
): SupabaseClient | null {
  if (typeof window === "undefined") return null;

  const resolved = resolvePublicSupabaseConfig(override);
  if (!resolved.configured || !resolved.url || !resolved.anonKey) {
    return null;
  }

  const nextKey = `${resolved.url}|${resolved.anonKey}`;
  if (cachedClient && cachedConfigKey === nextKey) {
    return cachedClient;
  }

  cachedConfigKey = nextKey;
  cachedClient = createClient(resolved.url, resolved.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 5,
      },
    },
  });

  return cachedClient;
}

export interface RealtimeTableWatch {
  schema: "user_data" | "automation_data" | "shared_registry" | "public";
  table: string;
}

export const MICROTRAP_REALTIME_WATCHES: RealtimeTableWatch[] = [
  { schema: "user_data", table: "flow_readings" },
  { schema: "user_data", table: "filter_alerts" },
  { schema: "user_data", table: "in_app_notifications" },
  { schema: "user_data", table: "filter_maintenance_status" },
  { schema: "user_data", table: "cleanings" },
  { schema: "user_data", table: "chamber_maintenances" },
  { schema: "automation_data", table: "ai_analyses" },
  { schema: "automation_data", table: "collection_batches" },
  { schema: "automation_data", table: "automation_events" },
];

export type RealtimeTransportStatus = "SUBSCRIBED" | "TIMED_OUT" | "CLOSED" | "CHANNEL_ERROR";

export function subscribeMicrotrapRealtime(params: {
  client: SupabaseClient;
  channelName: string;
  onChange: (info: { schema: string; table: string; eventType: string }) => void;
  onStatusChange: (status: RealtimeTransportStatus) => void;
}): () => void {
  // Remove any stale channel with the same name first to prevent duplicate listeners
  const existing = params.client
    .getChannels()
    .filter((ch) => ch.topic === `realtime:${params.channelName}`);
  for (const ch of existing) {
    void params.client.removeChannel(ch);
  }

  let channel: RealtimeChannel = params.client.channel(params.channelName);

  for (const watch of MICROTRAP_REALTIME_WATCHES) {
    channel = channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: watch.schema,
        table: watch.table,
      },
      (payload) => {
        params.onChange({
          schema: watch.schema,
          table: watch.table,
          eventType: payload.eventType,
        });
      },
    );
  }

  channel.subscribe((status) => {
    if (
      status === "SUBSCRIBED" ||
      status === "TIMED_OUT" ||
      status === "CLOSED" ||
      status === "CHANNEL_ERROR"
    ) {
      params.onStatusChange(status);
    }
  });

  return () => {
    void params.client.removeChannel(channel);
  };
}
