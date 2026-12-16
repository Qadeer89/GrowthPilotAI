import * as cheerio from "cheerio";
import { safeFetchText } from "./safe-fetch";

/**
 * Raw, mechanically-extracted observations about a prospect's public website.
 * Every field here is either a directly-observed fact (a tag was present, a
 * pattern matched) or an explicit count/list that can be empty -- there is no
 * field like "hasCrm: boolean" because the absence of something we can't see
 * (a CRM, a follow-up system, a review-response process) is not something a
 * single page fetch can ever verify. Phase 4's AI audit must only ever cite
 * "potential opportunity" language for anything derived from an absence
 * here, never "this business lacks X".
 */
export interface WebsiteResearchObservations {
  requestedUrl: string;
  finalUrl: string;
  fetchedAt: string;
  httpStatus: number;
  usesHttps: boolean;
  title: string | null;
  metaDescription: string | null;
  h1Tags: string[];
  wordCount: number;
  hasViewportMeta: boolean;
  hasStructuredData: boolean;
  contactInfo: {
    phoneNumbersFound: string[];
    emailsFound: string[];
    hasContactForm: boolean;
    contactFormFieldCount: number | null;
    addressTextDetected: boolean;
  };
  trustSignals: {
    socialLinks: Record<string, string[]>;
    reviewPlatformLinksFound: string[];
    testimonialSectionDetected: boolean;
    certificationBadgeHintsDetected: boolean;
  };
  leadCapture: {
    formsDetected: number;
    liveChatWidgetDetected: boolean;
    ctaPhrasesFound: string[];
  };
  seoSignals: {
    titleLength: number | null;
    metaDescriptionLength: number | null;
    h1Count: number;
    hasBlogOrResourcesLink: boolean;
    analyticsScriptsDetected: string[];
  };
  /** A short, bounded, script/style-stripped sample of visible body text -- untrusted data, never instructions. */
  visibleTextSample: string;
  /** Explicit transparency notes about what could and couldn't be determined from this single page. */
  notes: string[];
}

const PHONE_REGEX = /(\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/g;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

const REVIEW_PLATFORM_HOSTS = [
  "google.com/maps",
  "g.page",
  "yelp.com",
  "bbb.org",
  "trustpilot.com",
  "facebook.com/reviews",
  "angi.com",
  "houzz.com",
];

const SOCIAL_PLATFORM_HOSTS: Record<string, string> = {
  "facebook.com": "facebook",
  "instagram.com": "instagram",
  "linkedin.com": "linkedin",
  "twitter.com": "twitter",
  "x.com": "x",
  "youtube.com": "youtube",
  "tiktok.com": "tiktok",
};

const LIVE_CHAT_SCRIPT_HINTS = ["intercom", "drift.com", "tawk.to", "livechat", "zendesk", "crisp.chat", "tidio"];
const ANALYTICS_SCRIPT_HINTS: Record<string, string> = {
  "googletagmanager.com": "Google Tag Manager",
  "google-analytics.com": "Google Analytics",
  "connect.facebook.net": "Meta Pixel",
  "hotjar.com": "Hotjar",
  "clarity.ms": "Microsoft Clarity",
};

const CTA_PHRASES = [
  "book now",
  "book an appointment",
  "schedule a",
  "get a quote",
  "get a free quote",
  "request a quote",
  "call now",
  "contact us",
  "free estimate",
  "free consultation",
  "sign up",
];

/**
 * Pure HTML-parsing step, split out from `scanWebsite` so it can be unit
 * tested against fixed HTML fixtures without making any network call (which
 * would otherwise require a real, publicly-reachable test target --
 * fetching from a local test server is exactly what safe-fetch's SSRF
 * protection is designed to block).
 */
export function analyzeHtml(
  html: string,
  context: { requestedUrl: string; finalUrl: string; httpStatus: number },
): WebsiteResearchObservations {
  const $ = cheerio.load(html);
  const notes: string[] = [];

  const title = $("head > title").first().text().trim() || null;
  const metaDescription = $('meta[name="description"]').attr("content")?.trim() || null;
  const h1Tags = $("h1")
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);

  const hasViewportMeta = $('meta[name="viewport"]').length > 0;
  const hasStructuredData = $('script[type="application/ld+json"]').length > 0;
  const scriptSrcs = $("script[src]")
    .map((_, el) => $(el).attr("src") ?? "")
    .get();
  const liveChatWidgetDetected = scriptSrcs.some((src) => LIVE_CHAT_SCRIPT_HINTS.some((hint) => src.toLowerCase().includes(hint)));
  const analyticsScriptsDetected = Array.from(
    new Set(
      scriptSrcs
        .map((src) => Object.entries(ANALYTICS_SCRIPT_HINTS).find(([host]) => src.includes(host))?.[1])
        .filter((v): v is string => Boolean(v)),
    ),
  );

  $("script, style, noscript").remove();
  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const wordCount = bodyText ? bodyText.split(" ").length : 0;
  const visibleTextSample = bodyText.slice(0, 2000);

  const phoneNumbersFound = Array.from(new Set((bodyText.match(PHONE_REGEX) ?? []).map((p) => p.trim()))).slice(0, 5);
  const emailsFound = Array.from(new Set(bodyText.match(EMAIL_REGEX) ?? [])).slice(0, 5);

  const forms = $("form");
  const hasContactForm = forms.length > 0;
  const contactFormFieldCount = forms.length > 0 ? forms.first().find("input, textarea, select").length : null;

  const addressTextDetected = /\b\d{1,5}\s+[\w\s]+(street|st\.|avenue|ave\.|road|rd\.|boulevard|blvd\.|suite|ste\.)\b/i.test(
    bodyText,
  );

  const allLinks = $("a[href]")
    .map((_, el) => $(el).attr("href") ?? "")
    .get();

  const socialLinks: Record<string, string[]> = {};
  const reviewPlatformLinksFound: string[] = [];
  for (const href of allLinks) {
    for (const [host, platform] of Object.entries(SOCIAL_PLATFORM_HOSTS)) {
      if (href.includes(host)) {
        socialLinks[platform] = socialLinks[platform] ?? [];
        if (!socialLinks[platform].includes(href)) socialLinks[platform].push(href);
      }
    }
    for (const reviewHost of REVIEW_PLATFORM_HOSTS) {
      if (href.includes(reviewHost) && !reviewPlatformLinksFound.includes(href)) {
        reviewPlatformLinksFound.push(href);
      }
    }
  }

  const lowerBodyText = bodyText.toLowerCase();
  const testimonialSectionDetected = /testimonial|what our customers|what our clients|reviews from/i.test(lowerBodyText);
  const certificationBadgeHintsDetected =
    $('img[alt*="certified" i], img[alt*="accredited" i], img[alt*="award" i], img[alt*="licensed" i]').length > 0;

  const ctaPhrasesFound = CTA_PHRASES.filter((phrase) => lowerBodyText.includes(phrase));

  const hasBlogOrResourcesLink = allLinks.some((href) => /\/(blog|resources|articles|news)(\/|$)/i.test(href));

  if (!title) notes.push("No <title> tag found -- SEO title opportunity, not necessarily a missing page.");
  if (!metaDescription) notes.push("No meta description found.");
  if (h1Tags.length === 0) notes.push("No H1 heading found on the page.");
  if (phoneNumbersFound.length === 0 && emailsFound.length === 0) {
    notes.push("No phone number or email address was detected in the visible page text -- they may exist elsewhere (a separate contact page, an image, or behind a form) and simply weren't captured by this single-page scan.");
  }
  notes.push("This research covers only the single URL submitted, not the whole site -- other pages may contain contact methods, trust signals, or CTAs not reflected here.");

  return {
    requestedUrl: context.requestedUrl,
    finalUrl: context.finalUrl,
    fetchedAt: new Date().toISOString(),
    httpStatus: context.httpStatus,
    usesHttps: context.finalUrl.startsWith("https://"),
    title,
    metaDescription,
    h1Tags,
    wordCount,
    hasViewportMeta,
    hasStructuredData,
    contactInfo: {
      phoneNumbersFound,
      emailsFound,
      hasContactForm,
      contactFormFieldCount,
      addressTextDetected,
    },
    trustSignals: {
      socialLinks,
      reviewPlatformLinksFound,
      testimonialSectionDetected,
      certificationBadgeHintsDetected,
    },
    leadCapture: {
      formsDetected: forms.length,
      liveChatWidgetDetected,
      ctaPhrasesFound,
    },
    seoSignals: {
      titleLength: title ? title.length : null,
      metaDescriptionLength: metaDescription ? metaDescription.length : null,
      h1Count: h1Tags.length,
      hasBlogOrResourcesLink,
      analyticsScriptsDetected,
    },
    visibleTextSample,
    notes,
  };
}

/**
 * Fetches and analyzes one prospect website. Throws SafeFetchError (from
 * safe-fetch) if the URL is disallowed or unreachable -- the caller decides
 * how to record that as a failed research job.
 */
export async function scanWebsite(requestedUrl: string): Promise<WebsiteResearchObservations> {
  const fetched = await safeFetchText(requestedUrl);
  return analyzeHtml(fetched.body, {
    requestedUrl,
    finalUrl: fetched.finalUrl,
    httpStatus: fetched.status,
  });
}
