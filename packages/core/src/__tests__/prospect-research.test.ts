import { describe, expect, it } from "vitest";
import { analyzeHtml } from "../prospect-research";

const FULL_SIGNAL_HTML = `
<!DOCTYPE html>
<html>
<head>
  <title>Acme Roofing - Trusted Local Roofers</title>
  <meta name="description" content="Acme Roofing serves the metro area with licensed, insured roof repair and replacement.">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <script type="application/ld+json">{"@type":"LocalBusiness"}</script>
  <script src="https://www.googletagmanager.com/gtm.js"></script>
  <script src="https://widget.intercom.io/widget/abc123"></script>
</head>
<body>
  <h1>Acme Roofing</h1>
  <p>Call now for a free estimate! We offer free consultation and free quote for every roof.</p>
  <p>Contact us at (555) 123-4567 or sales@acme-roofing.example</p>
  <p>123 Main Street, Suite 400</p>
  <p>What our customers say: testimonials from happy homeowners.</p>
  <img alt="BBB Accredited Business badge" src="/bbb.png">
  <a href="https://www.facebook.com/acmeroofing">Facebook</a>
  <a href="https://www.yelp.com/biz/acme-roofing">Yelp reviews</a>
  <a href="/blog/roof-maintenance-tips">Blog</a>
  <form>
    <input name="name" />
    <input name="email" />
    <textarea name="message"></textarea>
  </form>
</body>
</html>
`;

const MINIMAL_HTML = `<!DOCTYPE html><html><head></head><body><p>Hi.</p></body></html>`;

describe("analyzeHtml", () => {
  it("extracts contact info, trust signals, and lead-capture signals from a content-rich page", () => {
    const result = analyzeHtml(FULL_SIGNAL_HTML, {
      requestedUrl: "https://acme-roofing.example",
      finalUrl: "https://acme-roofing.example/",
      httpStatus: 200,
    });

    expect(result.title).toBe("Acme Roofing - Trusted Local Roofers");
    expect(result.metaDescription).toContain("licensed, insured");
    expect(result.h1Tags).toEqual(["Acme Roofing"]);
    expect(result.hasViewportMeta).toBe(true);
    expect(result.hasStructuredData).toBe(true);
    expect(result.usesHttps).toBe(true);

    expect(result.contactInfo.phoneNumbersFound.length).toBeGreaterThan(0);
    expect(result.contactInfo.emailsFound).toContain("sales@acme-roofing.example");
    expect(result.contactInfo.hasContactForm).toBe(true);
    expect(result.contactInfo.contactFormFieldCount).toBe(3);
    expect(result.contactInfo.addressTextDetected).toBe(true);

    expect(result.trustSignals.socialLinks.facebook?.[0]).toContain("facebook.com/acmeroofing");
    expect(result.trustSignals.reviewPlatformLinksFound.some((l) => l.includes("yelp.com"))).toBe(true);
    expect(result.trustSignals.testimonialSectionDetected).toBe(true);
    expect(result.trustSignals.certificationBadgeHintsDetected).toBe(true);

    expect(result.leadCapture.formsDetected).toBe(1);
    expect(result.leadCapture.liveChatWidgetDetected).toBe(true);
    expect(result.leadCapture.ctaPhrasesFound).toEqual(
      expect.arrayContaining(["call now", "free estimate", "free consultation", "contact us"]),
    );

    expect(result.seoSignals.hasBlogOrResourcesLink).toBe(true);
    expect(result.seoSignals.analyticsScriptsDetected).toContain("Google Tag Manager");
    expect(result.seoSignals.h1Count).toBe(1);

    expect(result.notes.some((n) => n.includes("only the single URL"))).toBe(true);
  });

  it("records absence as explicit empty/false values, never as a false 'confirmed missing' claim, on a near-empty page", () => {
    const result = analyzeHtml(MINIMAL_HTML, {
      requestedUrl: "https://blank.example",
      finalUrl: "https://blank.example/",
      httpStatus: 200,
    });

    expect(result.title).toBeNull();
    expect(result.metaDescription).toBeNull();
    expect(result.h1Tags).toEqual([]);
    expect(result.contactInfo.phoneNumbersFound).toEqual([]);
    expect(result.contactInfo.emailsFound).toEqual([]);
    expect(result.contactInfo.hasContactForm).toBe(false);
    expect(result.contactInfo.contactFormFieldCount).toBeNull();
    expect(result.leadCapture.formsDetected).toBe(0);
    expect(result.trustSignals.socialLinks).toEqual({});

    // Transparency notes flag what couldn't be verified, rather than the
    // structured fields asserting a confirmed absence.
    expect(result.notes.some((n) => n.toLowerCase().includes("no <title> tag"))).toBe(true);
    expect(result.notes.some((n) => n.toLowerCase().includes("no phone number or email"))).toBe(true);
  });

  it("strips script/style content out of the visible text sample", () => {
    const html = `<html><body><script>alert('xss')</script><style>.a{color:red}</style><p>Real visible text</p></body></html>`;
    const result = analyzeHtml(html, { requestedUrl: "https://x.example", finalUrl: "https://x.example/", httpStatus: 200 });
    expect(result.visibleTextSample).toContain("Real visible text");
    expect(result.visibleTextSample).not.toContain("alert(");
    expect(result.visibleTextSample).not.toContain("color:red");
  });
});
