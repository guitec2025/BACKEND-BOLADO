import { createClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const payload = req.body;

    console.log("📩 Webhook recebido:", payload);

    // 🔐 Validação do secret da Cakto
    if (payload.secret !== process.env.CAKTO_WEBHOOK_SECRET) {
      console.error("❌ Secret inválido");
      return res.status(401).json({ error: "Invalid secret" });
    }

    const event = payload.event;
    const data = payload.data;

    const email = data?.customer?.email;
    const status = data?.status;

    if (!email || !event) {
      console.error("❌ Email ou evento ausente");
      return res.status(400).json({ error: "Invalid payload" });
    }

    // ✅ COMPRA APROVADA
    if (event === "purchase_approved" && status === "paid") {
      console.log("✅ Compra aprovada para:", email);

      const { data: invite, error } =
        await supabase.auth.admin.inviteUserByEmail(email, {
          redirectTo: "https://acessobolsaslucrativas.netlify.app/dashboard.html",
        });

      if (error) {
        console.error("🔥 Erro ao enviar magic link:", error);
        return res.status(500).json({ error: "Failed to send magic link" });
      }

      // Atualiza ou cria perfil
      await supabase.from("profiles").upsert({
        id: invite.user.id,
        email,
        active: true,
        updated_at: new Date().toISOString(),
      });

      console.log("📧 Magic link enviado com sucesso");
      return res.status(200).json({ success: true });
    }

    // ❌ REEMBOLSO / CHARGEBACK
    if (event === "refund" || event === "chargeback") {
      console.log("🚫 Acesso removido:", email);

      const { data: userData } = await supabase
        .from("profiles")
        .select("id")
        .eq("email", email)
        .single();

      if (!userData?.id) {
        console.warn("Usuário não encontrado");
        return res.status(200).json({ ok: true });
      }

      await supabase
        .from("profiles")
        .update({
          active: false,
          updated_at: new Date().toISOString(),
        })
        .eq("id", userData.id);

      console.log("💥 Usuário desativado com sucesso");
      return res.status(200).json({ success: true });
    }

    return res.status(200).json({ ignored: true });
  } catch (err) {
    console.error("🔥 Erro geral:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}
