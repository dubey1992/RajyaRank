import { z } from 'zod';

export const submitDemoRequestSchema = z.object({
  institutionName: z.string().min(1).max(160),
  contactName: z.string().min(1).max(120),
  email: z.string().email(),
  phone: z.string().min(6).max(20),
  role: z.string().max(80).optional(),
  city: z.string().max(80).optional(),
  studentCount: z.coerce.number().int().positive().max(1_000_000).optional(),
  message: z.string().max(4000).optional(),
  // First-touch marketing attribution — see apps/web/lib/attribution.ts.
  // All optional: a direct/bookmarked visit has none of these.
  utmSource: z.string().max(120).optional(),
  utmMedium: z.string().max(120).optional(),
  utmCampaign: z.string().max(120).optional(),
  referrerHost: z.string().max(200).optional(),
  landingPath: z.string().max(300).optional(),
  // Honeypot — see submitContactSchema's identical field for why this is
  // deliberately unconstrained here rather than rejected at validation time.
  hp: z.string().max(500).optional(),
});
export type SubmitDemoRequest = z.infer<typeof submitDemoRequestSchema>;

export interface DemoRequestView {
  id: string;
  institutionName: string;
  contactName: string;
  email: string;
  phone: string;
  role: string | null;
  city: string | null;
  studentCount: number | null;
  message: string | null;
  status: 'NEW' | 'CONTACTED' | 'RESOLVED';
  createdAt: string;
  resolvedAt: string | null;
  lastRepliedAt: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  referrerHost: string | null;
  landingPath: string | null;
  replies: DemoRequestReplyView[];
}

// ── Demo request replies ─────────────────────────────────────────────────────
// Up to 5 Cc addresses, any domain — staff pick the right people per reply,
// no fixed allow-list (decided 2026-12-23).
export const demoRequestReplySchema = z.object({
  subject: z.string().min(1).max(200),
  bodyText: z.string().min(1).max(5000),
  ccEmails: z.array(z.string().email()).max(5).optional(),
  markResolved: z.boolean().optional(),
});
export type DemoRequestReplyInput = z.infer<typeof demoRequestReplySchema>;

export interface DemoRequestReplyView {
  id: string;
  authorUserId: string;
  toEmail: string;
  ccEmails: string[];
  subject: string;
  bodyText: string;
  status: 'QUEUED' | 'SENT' | 'FAILED';
  error: string | null;
  createdAt: string;
  sentAt: string | null;
}
