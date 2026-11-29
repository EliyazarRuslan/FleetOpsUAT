import nodemailer, { type Transporter } from 'nodemailer';

/**
 * Outbound mailer. Single source of truth for SMTP config + send.
 *
 * Config comes from server env only (see .env.example). Sensitive values
 * (SMTP_PASS) never leave the server. The transporter is created lazily and
 * cached for the process lifetime.
 */

export interface MailerStatus {
  enabled: boolean;
  transport: string;
  transportConfigured: boolean;
  fromAddress: string | null;
  replyTo: string | null;
  smtp: {
    host: string | null;
    port: string | null;
    user: string | null;
    secure: boolean;
    passwordConfigured: boolean;
  };
}

export interface SendMailInput {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  cc?: string | string[];
  bcc?: string | string[];
  attachments?: MailAttachment[];
}

export interface MailAttachment {
  filename: string;
  content: Buffer | Uint8Array;
  contentType: string;
}

/** Combined attachment ceiling — well under typical relay limits (base64 adds ~33%). */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export class MailAttachmentTooLarge extends Error {
  constructor() {
    super('Attachments exceed 10 MB');
    this.name = 'MailAttachmentTooLarge';
  }
}

/** Validate size and normalise for nodemailer (no CR/LF or quotes in names). */
export function toNodemailerAttachments(attachments: readonly MailAttachment[] | undefined) {
  if (!attachments || attachments.length === 0) return undefined;
  const total = attachments.reduce((sum, a) => sum + a.content.byteLength, 0);
  if (total > MAX_ATTACHMENT_BYTES) throw new MailAttachmentTooLarge();
  return attachments.map((a) => ({
    filename: a.filename.replace(/[\r\n"\\/]+/g, '_').slice(0, 150) || 'attachment',
    content: Buffer.isBuffer(a.content) ? a.content : Buffer.from(a.content),
    contentType: /^[\w.+-]+\/[\w.+-]+$/.test(a.contentType) ? a.contentType : 'application/octet-stream',
  }));
}

function present(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function readConfig() {
  const transport = (process.env.MAIL_TRANSPORT || 'SMTP').toUpperCase();
  const host = process.env.SMTP_HOST ?? '';
  const port = process.env.SMTP_PORT ?? '';
  const user = process.env.SMTP_USER ?? '';
  const pass = process.env.SMTP_PASS ?? '';
  const fromAddress = process.env.MAIL_FROM ?? process.env.SMTP_USER ?? '';
  const replyTo = process.env.MAIL_REPLY_TO ?? fromAddress;
  const secure = /^(1|true|yes|on)$/i.test(process.env.SMTP_SECURE ?? '');
  return { transport, host, port, user, pass, fromAddress, replyTo, secure };
}

export function getMailerStatus(): MailerStatus {
  const c = readConfig();
  const passwordConfigured = present(c.pass);
  const transportConfigured = present(c.host) && present(c.user);
  return {
    enabled: transportConfigured && passwordConfigured,
    transport: c.transport,
    transportConfigured,
    fromAddress: c.fromAddress || null,
    replyTo: c.replyTo || null,
    smtp: {
      host: c.host || null,
      port: c.port || null,
      user: c.user || null,
      secure: c.secure,
      passwordConfigured,
    },
  };
}

const SMTP_CONNECT_TIMEOUT_MS = 10_000;
const SMTP_GREETING_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 30_000;

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (cachedTransporter) return cachedTransporter;
  const c = readConfig();
  if (!present(c.host)) {
    throw new Error('SMTP_HOST is not configured');
  }
  cachedTransporter = nodemailer.createTransport({
    host: c.host,
    port: c.port ? Number(c.port) : 25,
    secure: c.secure,
    // Only attach auth when a user is set — some relays accept anonymous send.
    auth: present(c.user) ? { user: c.user, pass: c.pass } : undefined,
    // nodemailer defaults are 2 min to connect and 10 min of socket silence —
    // a dead relay would hold the request (and the person) that long.
    connectionTimeout: SMTP_CONNECT_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
  });
  return cachedTransporter;
}

/** Verify SMTP connectivity + auth without sending mail. */
export async function verifyMailer(): Promise<void> {
  await getTransporter().verify();
}

export interface SendMailResult {
  messageId: string;
  accepted: string[];
  rejected: string[];
}

export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  const c = readConfig();
  const attachments = toNodemailerAttachments(input.attachments);
  if (!present(c.fromAddress)) {
    throw new Error('MAIL_FROM (or SMTP_USER) is not configured');
  }
  const info = await getTransporter().sendMail({
    from: c.fromAddress,
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    replyTo: input.replyTo ?? (c.replyTo || undefined),
    subject: input.subject,
    text: input.text,
    html: input.html,
    attachments,
  });
  return {
    messageId: info.messageId,
    accepted: (info.accepted ?? []).map(String),
    rejected: (info.rejected ?? []).map(String),
  };
}
