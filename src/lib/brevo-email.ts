export interface BrevoConfig {
  apiKey: string;
  senderEmail: string;
  senderName: string;
}

export type EmailDeliveryMode = "brevo" | "dev_preview";

export interface SendBrevoEmailResult {
  ok: boolean;
  deliveryMode: EmailDeliveryMode;
  messageId?: string;
  error?: string;
}

export function getBrevoConfig(): BrevoConfig | null {
  const apiKey = process.env["BREVO_API_KEY"]?.trim() ?? "";
  const senderEmail = process.env["BREVO_SENDER_EMAIL"]?.trim() ?? "";
  const senderName = process.env["BREVO_SENDER_NAME"]?.trim() || "MicroTrap Alerts";
  if (!apiKey || !senderEmail) {
    return null;
  }
  return { apiKey, senderEmail, senderName };
}

export function isBrevoConfigured(): boolean {
  return getBrevoConfig() !== null;
}

export function buildBrevoTransactionalPayload(params: {
  senderEmail: string;
  senderName: string;
  toEmail: string;
  toName?: string | undefined;
  subject: string;
  htmlContent: string;
  textContent: string;
  tags?: string[] | undefined;
}) {
  return {
    sender: {
      name: params.senderName,
      email: params.senderEmail,
    },
    to: [
      {
        email: params.toEmail.trim(),
        ...(params.toName?.trim() ? { name: params.toName.trim() } : {}),
      },
    ],
    subject: params.subject,
    htmlContent: params.htmlContent,
    textContent: params.textContent,
    ...(params.tags && params.tags.length > 0 ? { tags: params.tags } : {}),
  };
}

export async function sendBrevoEmail(params: {
  toEmail: string;
  toName?: string | undefined;
  subject: string;
  htmlContent: string;
  textContent: string;
  tags?: string[] | undefined;
}): Promise<SendBrevoEmailResult> {
  const config = getBrevoConfig();
  if (!config) {
    return {
      ok: false,
      deliveryMode: "dev_preview",
      error: "BREVO_API_KEY / BREVO_SENDER_EMAIL not configured; using sandbox preview.",
    };
  }

  try {
    const payload = buildBrevoTransactionalPayload({
      senderEmail: config.senderEmail,
      senderName: config.senderName,
      toEmail: params.toEmail,
      toName: params.toName,
      subject: params.subject,
      htmlContent: params.htmlContent,
      textContent: params.textContent,
      tags: params.tags,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res: Response;
    try {
      res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "api-key": config.apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(`Brevo SMTP API failed (${res.status}):`, errText.slice(0, 240));
      return {
        ok: false,
        deliveryMode: "brevo",
        error: `Brevo API error (${res.status})`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as { messageId?: string };
    return {
      ok: true,
      deliveryMode: "brevo",
      ...(data.messageId ? { messageId: data.messageId } : {}),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Brevo network failure";
    console.error("Brevo email delivery exception:", msg);
    return {
      ok: false,
      deliveryMode: "brevo",
      error: msg,
    };
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendOtpEmail(params: {
  toEmail: string;
  toName?: string | null | undefined;
  otp: string;
  purpose: "verification" | "login" | "recovery";
  accountCode?: string | null | undefined;
}): Promise<SendBrevoEmailResult> {
  const titleMap: Record<typeof params.purpose, string> = {
    verification: "Verify your MicroTrap email address",
    login: "Your MicroTrap sign-in verification code",
    recovery: "MicroTrap account recovery code",
  };
  const introMap: Record<typeof params.purpose, string> = {
    verification:
      "Enter this 6-digit verification code in MicroTrap to activate your account and link your filter.",
    login:
      "Use this one-time 6-digit code to sign in to your MicroTrap dashboard without entering a password.",
    recovery:
      "Use this 6-digit OTP to reset your password and recover access to your MicroTrap ID and linked units.",
  };

  const subject = `${params.otp} — ${titleMap[params.purpose]}`;
  const safeName = params.toName?.trim() ? escapeHtml(params.toName.trim()) : "MicroTrap User";
  const safeAccount = params.accountCode ? escapeHtml(params.accountCode) : "";

  const htmlContent = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f1f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #d5e6e8;border-radius:16px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#082032,#0d7377);padding:20px 24px;color:#ffffff;">
        <p style="margin:0;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#8ee4e8;font-weight:700;">MicroTrap · Catch it. Track it. Reuse it.</p>
        <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;">${escapeHtml(titleMap[params.purpose])}</h1>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Hello ${safeName}${safeAccount ? ` (<span style="font-family:monospace;font-weight:700;">${safeAccount}</span>)` : ""},</p>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#334155;">${escapeHtml(introMap[params.purpose])}</p>
        <div style="text-align:center;margin:20px 0;padding:16px;border-radius:12px;background:#f0fdfa;border:1px dashed #0d9488;">
          <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#0f766e;">${escapeHtml(params.otp)}</span>
          <p style="margin:8px 0 0;font-size:12px;color:#475569;">Expires in 15 minutes. Never share this code with anyone.</p>
        </div>
        <p style="margin:16px 0 0;font-size:12px;color:#64748b;">If you did not request this email, you can safely ignore it.</p>
      </div>
    </div>
  </body>
</html>`;

  const textContent = `MicroTrap — ${titleMap[params.purpose]}\n\nHello ${params.toName?.trim() || "MicroTrap User"},\n${introMap[params.purpose]}\n\nYour 6-digit code: ${params.otp}\nExpires in 15 minutes. Never share this code.\n`;

  return sendBrevoEmail({
    toEmail: params.toEmail,
    toName: params.toName ?? undefined,
    subject,
    htmlContent,
    textContent,
    tags: ["microtrap", `otp_${params.purpose}`],
  });
}

export async function sendMaintenanceAlertEmail(params: {
  toEmail: string;
  title: string;
  message: string;
  stage?: number | undefined;
}): Promise<SendBrevoEmailResult> {
  const safeTitle = escapeHtml(params.title);
  const safeMessage = escapeHtml(params.message);
  const stageBadge =
    typeof params.stage === "number" && params.stage >= 3 ? "URGENT REMINDER" : "MAINTENANCE ALERT";

  const htmlContent = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f1f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #d5e6e8;border-radius:16px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#082032,#0d7377);padding:18px 24px;color:#ffffff;">
        <p style="margin:0;font-size:11px;letter-spacing:0.15em;text-transform:uppercase;color:#fde68a;font-weight:700;">${stageBadge}</p>
        <h1 style="margin:6px 0 0;font-size:19px;font-weight:700;">${safeTitle}</h1>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#1e293b;">${safeMessage}</p>
        <p style="margin:0;font-size:12px;color:#64748b;">Sign in to your MicroTrap dashboard to confirm chamber cleaning once emptied and keep your maintenance record accurate.</p>
      </div>
    </div>
  </body>
</html>`;

  return sendBrevoEmail({
    toEmail: params.toEmail,
    subject: `[MicroTrap] ${params.title}`,
    htmlContent,
    textContent: `${params.title}\n\n${params.message}\n\nSign in to your MicroTrap dashboard to confirm chamber cleaning.`,
    tags: ["microtrap", "maintenance"],
  });
}
