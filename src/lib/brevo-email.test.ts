// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildBrevoTransactionalPayload,
  getBrevoConfig,
  isBrevoConfigured,
  sendBrevoEmail,
  sendOtpEmail,
} from "./brevo-email";

describe("brevo-email transactional helpers", () => {
  const origApiKey = process.env["BREVO_API_KEY"];
  const origSenderEmail = process.env["BREVO_SENDER_EMAIL"];
  const origSenderName = process.env["BREVO_SENDER_NAME"];

  afterEach(() => {
    if (origApiKey === undefined) delete process.env["BREVO_API_KEY"];
    else process.env["BREVO_API_KEY"] = origApiKey;

    if (origSenderEmail === undefined) delete process.env["BREVO_SENDER_EMAIL"];
    else process.env["BREVO_SENDER_EMAIL"] = origSenderEmail;

    if (origSenderName === undefined) delete process.env["BREVO_SENDER_NAME"];
    else process.env["BREVO_SENDER_NAME"] = origSenderName;

    vi.restoreAllMocks();
  });

  it("detects unconfigured state and falls back to dev_preview without calling fetch", async () => {
    delete process.env["BREVO_API_KEY"];
    delete process.env["BREVO_SENDER_EMAIL"];
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    expect(getBrevoConfig()).toBeNull();
    expect(isBrevoConfigured()).toBe(false);

    const res = await sendOtpEmail({
      toEmail: "user@example.com",
      toName: "Asha",
      otp: "482910",
      purpose: "login",
      accountCode: "MT-U-001",
    });

    expect(res.ok).toBe(false);
    expect(res.deliveryMode).toBe("dev_preview");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reads BREVO env config with default sender name when configured", () => {
    process.env["BREVO_API_KEY"] = "xkeysib-test-123";
    process.env["BREVO_SENDER_EMAIL"] = "noreply@microtrap.org";
    delete process.env["BREVO_SENDER_NAME"];

    expect(isBrevoConfigured()).toBe(true);
    expect(getBrevoConfig()).toEqual({
      apiKey: "xkeysib-test-123",
      senderEmail: "noreply@microtrap.org",
      senderName: "MicroTrap Alerts",
    });
  });

  it("builds valid Brevo v3 SMTP JSON payload", () => {
    const payload = buildBrevoTransactionalPayload({
      senderEmail: "noreply@microtrap.org",
      senderName: "MicroTrap Alerts",
      toEmail: "  resident@example.com ",
      toName: " Resident ",
      subject: "123456 — Verify email",
      htmlContent: "<p>123456</p>",
      textContent: "123456",
      tags: ["microtrap", "otp_verification"],
    });

    expect(payload).toEqual({
      sender: { name: "MicroTrap Alerts", email: "noreply@microtrap.org" },
      to: [{ email: "resident@example.com", name: "Resident" }],
      subject: "123456 — Verify email",
      htmlContent: "<p>123456</p>",
      textContent: "123456",
      tags: ["microtrap", "otp_verification"],
    });
  });

  it("dispatches via Brevo API when configured and returns messageId", async () => {
    process.env["BREVO_API_KEY"] = "xkeysib-test-123";
    process.env["BREVO_SENDER_EMAIL"] = "noreply@microtrap.org";

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ messageId: "<msg-123@brevo>" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );

    const res = await sendBrevoEmail({
      toEmail: "resident@example.com",
      subject: "Test",
      htmlContent: "<p>Hello</p>",
      textContent: "Hello",
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(res).toEqual({
      ok: true,
      deliveryMode: "brevo",
      messageId: "<msg-123@brevo>",
    });
  });
});
