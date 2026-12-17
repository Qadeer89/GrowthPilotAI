import { z } from "zod";
import { generateJson } from "./generate";
import { AGENCY_SERVICES, type ProspectContext } from "./prospect-audit";

/**
 * Deliberately built from the already-vetted ProspectAuditResponse (scores,
 * findings, opportunities, qualification) rather than re-feeding the raw
 * scraped page text -- that content already passed through the audit step's
 * schema validation and prompt-injection defenses, so grounding outreach
 * copy in it keeps this call's untrusted-input surface smaller than the
 * audit call's.
 */
export interface ProspectAuditSummary {
  businessDescription: string | null;
  overallScore: number;
  findings: { title: string; recommendation: string }[];
  opportunities: { opportunity: string; suggestedSolution: string; relevantService: string }[];
  recommendedServices: string[];
  qualificationReason: string;
}

const ProspectOutreachResponseSchema = z.object({
  coldEmailSubject: z.string(),
  coldEmailBody: z.string(),
  linkedinMessage: z.string(),
  videoScript: z.string(),
  salesPitch: z.string(),
});

export type ProspectOutreachResponse = z.infer<typeof ProspectOutreachResponseSchema>;

const SYSTEM_PROMPT = `You are an agency outreach copywriter producing a first draft of outreach content for ONE specific prospective client, based only on a real audit already performed on their website.

Hard rules, no exceptions:
- Only reference findings, opportunities, and scores that are given to you below. Never invent revenue figures, customer counts, named clients, years in business, team size, or any other fact not given to you.
- Never claim to have already contacted this business, spoken with anyone there, or that this is a follow-up to a prior conversation -- this is always a first outreach attempt.
- Keep tone professional, specific, and non-generic -- reference at least one real finding or opportunity by name in the email and LinkedIn message, not a vague compliment.
- coldEmailSubject: under 60 characters, no clickbait, no ALL CAPS.
- coldEmailBody: 120-200 words, ends with a clear, low-friction call to action (e.g. a short call), signed off generically (e.g. "- The team" placeholder, since the actual sender will edit this).
- linkedinMessage: under 300 characters, casual but professional, no email-style greeting.
- videoScript: a 60-90 second spoken script (roughly 150-220 words) for a personalized outreach video, written as natural spoken sentences, not prose with headers.
- salesPitch: a short internal sales pitch (for the agency's own salesperson to read before a call), 100-150 words, summarizing why this prospect is worth pursuing and which services to lead with.
- Never use an em dash (—) or en dash (–) anywhere in any field.
- Return strict JSON matching the schema, nothing else.`;

function buildPrompt(input: { context: ProspectContext; audit: ProspectAuditSummary }): string {
  const { context, audit } = input;

  const lines = [
    "BUSINESS CONTEXT:",
    context.businessName ? `- Business name: ${context.businessName}` : null,
    context.location ? `- Location: ${context.location}` : null,
    context.industry ? `- Industry: ${context.industry}` : null,
    context.targetService ? `- Service the agency wants to pitch: ${context.targetService}` : null,
    "",
    "AUDIT SUMMARY (the only facts you may reference):",
    audit.businessDescription ? `- Business overview: ${audit.businessDescription}` : null,
    `- Overall website audit score: ${audit.overallScore}/100`,
    `- Qualification reason: ${audit.qualificationReason}`,
    "",
    "Top findings:",
    ...audit.findings.map((f) => `- ${f.title} -- recommended fix: ${f.recommendation}`),
    "",
    "Top opportunities:",
    ...audit.opportunities.map((o) => `- ${o.opportunity} (${o.relevantService}): ${o.suggestedSolution}`),
    "",
    `Recommended agency services: ${audit.recommendedServices.join(", ")}`,
    "",
    `Fixed agency services list (for reference only, do not restate verbatim unless relevant): ${AGENCY_SERVICES.join(", ")}`,
    "",
    "Produce the outreach content now as JSON: coldEmailSubject, coldEmailBody, linkedinMessage, videoScript, salesPitch.",
  ];

  return lines.filter((l): l is string => l !== null).join("\n");
}

export async function generateProspectOutreach(input: { context: ProspectContext; audit: ProspectAuditSummary }) {
  return generateJson({
    system: SYSTEM_PROMPT,
    prompt: buildPrompt(input),
    schema: ProspectOutreachResponseSchema,
    temperature: 0.6,
  });
}
