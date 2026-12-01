import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const expectedSecret = Deno.env.get("DISCORD_NOTIFY_SECRET");
  const receivedSecret = req.headers.get("x-webhook-secret");
  if (!expectedSecret || receivedSecret !== expectedSecret) {
    return new Response("Unauthorized", { status: 401 });
  }

  const discordWebhook = Deno.env.get("DISCORD_WEBHOOK_URL");
  if (!discordWebhook) {
    return new Response("DISCORD_WEBHOOK_URL is not configured", { status: 500 });
  }

  try {
    const payload = await req.json();
    const eventType = String(payload.type ?? "").toUpperCase();
    const table = String(payload.table ?? "");
    const record = payload.record ?? {};
    const oldRecord = payload.old_record ?? {};

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response("Supabase server environment is missing", { status: 500 });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    let content = "";

    if (table === "duty_reports" && eventType === "INSERT") {
      const { data: profile } = await admin
        .from("profiles")
        .select("nama, jabatan")
        .eq("id", record.employee_id)
        .maybeSingle();

      content = [
        "📋 **LAPORAN DUTY BARU**",
        `Nama: ${profile?.nama ?? "Tidak diketahui"}`,
        `Jabatan: ${profile?.jabatan ?? "Tidak diketahui"}`,
        `Tanggal: ${record.tanggal ?? "-"}`,
        `Jam: ${record.jam_mulai ?? "-"} – ${record.jam_selesai ?? "-"}`,
        `Total: ${record.total_jam ?? 0} jam`,
        `Keterangan: ${record.keterangan ?? "-"}`,
        "Status: ⏳ MENUNGGU APPROVAL",
      ].join("\n");
    } else if (
      table === "duty_reports" &&
      eventType === "UPDATE" &&
      String(record.status ?? "").toLowerCase() === "approved" &&
      String(oldRecord.status ?? "").toLowerCase() !== "approved"
    ) {
      const { data: profile } = await admin
        .from("profiles")
        .select("nama, jabatan")
        .eq("id", record.employee_id)
        .maybeSingle();

      content = [
        "✅ **DUTY DISETUJUI**",
        `Nama: ${profile?.nama ?? "Tidak diketahui"}`,
        `Jabatan: ${profile?.jabatan ?? "Tidak diketahui"}`,
        `Tanggal: ${record.tanggal ?? "-"}`,
        `Total Jam: ${record.total_jam ?? 0} jam`,
        "Status: APPROVED",
      ].join("\n");
    } else if (table === "package_redemptions" && eventType === "INSERT") {
      content = [
        "🍱 **PENEBUSAN PAKET BARU**",
        `Nama Anggota: ${record.employee_name ?? "-"}`,
        `Tanggal & Waktu: ${record.redeemed_at ?? "-"}`,
        `Paket: ${record.package_type ?? "-"}`,
        `Jumlah: ${record.quantity ?? 0}`,
        `Total Harga: Rp${Number(record.total_price ?? 0).toLocaleString("id-ID")}`,
        `Manager: ${record.manager_name ?? "-"}`,
      ].join("\n");
    } else {
      return new Response(JSON.stringify({ ok: true, skipped: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const discordResponse = await fetch(discordWebhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });

    if (!discordResponse.ok) {
      const details = await discordResponse.text();
      return new Response(`Discord webhook failed: ${details}`, { status: 502 });
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(`Invalid webhook payload: ${String(error)}`, { status: 400 });
  }
});
