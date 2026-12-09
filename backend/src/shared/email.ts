import nodemailer, { type Transporter } from "nodemailer";
import { logger } from "./logger";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/** A link into the frontend (APP_URL), for use in emails. */
export function appUrl(path: string): string {
  const base = (process.env.APP_URL ?? "http://localhost:5173").replace(/\/+$/, "");
  return `${base}${path}`;
}

/**
 * Sends through Gmail SMTP when GMAIL_USER is set, otherwise through Resend when RESEND_API_KEY is set.
 * With neither, development prints the email here and production logs that it wasn't sent.
 */
export async function sendEmail(message: EmailMessage): Promise<void> {
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return sendViaGmail(message);
  if (process.env.RESEND_API_KEY) return sendViaResend(message);

  if (process.env.NODE_ENV === "production") {
    logger.warn("Email not sent: no email service is configured", { subject: message.subject });
  } else {
    console.info(`[email] Not sent (no email service configured)
To: ${message.to}
Subject: ${message.subject}

${message.text}
`);
  }
}

let gmail: Transporter | undefined;

async function sendViaGmail(message: EmailMessage): Promise<void> {
  gmail ??= nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  await gmail.sendMail({
    from: process.env.EMAIL_FROM ?? `HireMind <${process.env.GMAIL_USER}>`,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

async function sendViaResend(message: EmailMessage): Promise<void> {
  const response = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "HireMind <onboarding@resend.dev>",
      to: [message.to],
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Resend rejected the email (${response.status}): ${(await response.text()).slice(0, 300)}`);
  }
}

/** Sends without waiting and never throws: an email failure must not fail the request that triggered it. */
export function sendEmailInBackground(message: EmailMessage): void {
  sendEmail(message).catch((err) => {
    logger.error("Email could not be sent", {
      subject: message.subject,
      error: err instanceof Error ? err.message : String(err),
    });
  });
}
