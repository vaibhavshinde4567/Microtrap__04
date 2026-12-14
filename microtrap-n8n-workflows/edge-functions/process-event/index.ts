import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

serve(async (req) => {
  try {
    const authHeader = req.headers.get("Authorization");
    const sharedSecret = req.headers.get("x-n8n-shared-secret");
    const expectedSecret = Deno.env.get("N8N_SHARED_SECRET") ?? "microtrap-secure-secret-2026";

    if (sharedSecret !== expectedSecret && !authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized automation request" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const body = await req.json();
    const { event_type, account_id, organisation_id, filter_id, batch_id, event_payload } = body;

    const { data, error } = await supabase
      .schema("automation_data")
      .from("automation_events")
      .insert({
        event_type: event_type ?? "general_event",
        account_id: account_id || null,
        organisation_id: organisation_id || null,
        filter_id: filter_id || null,
        batch_id: batch_id || null,
        event_payload: event_payload ?? {},
        processing_status: "pending",
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    return new Response(JSON.stringify({ success: true, event: data }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : "Internal server error";
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
