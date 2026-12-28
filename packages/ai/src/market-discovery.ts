import { z } from "zod";
import { generateJson } from "./generate";

// Classifies a Market Discovery candidate only when its source tag is
// ambiguous for the target niche (e.g. a `shop=beauty` POI whose name
// suggests a barbershop). Most OSM-tagged candidates never reach this --
// an unambiguous tag like `shop=barber` for the "barbershop" niche is kept
// as-is. The model must cite which evidence it used; a bare confidence
// number with no reason is not acceptable here.
const ClassificationSchema = z.object({
  isMatch: z.boolean(),
  evidence: z.string().min(1),
  confidence: z.enum(["low", "medium", "high"]),
});

export type NicheClassification = z.infer<typeof ClassificationSchema>;

export async function classifyNicheCandidate(input: {
  nicheKey: string;
  nicheDescription: string;
  businessName: string;
  sourceTags: Record<string, string>;
}) {
  return generateJson({
    system:
      "You classify whether a business, found via an ambiguous map-data tag, actually belongs to a given niche. " +
      "Base your answer only on the name and tags given -- never assume facts not present. " +
      "Your `evidence` field must name the specific tag or words in the name that drove your answer.",
    prompt: [
      `Niche: ${input.nicheKey} (${input.nicheDescription})`,
      `Business name: ${input.businessName}`,
      `Source tags: ${JSON.stringify(input.sourceTags)}`,
      "",
      "Does this business belong to the niche above? Respond as JSON: isMatch, evidence (cite the specific tag/name text you used), confidence (low/medium/high).",
    ].join("\n"),
    schema: ClassificationSchema,
    temperature: 0,
  });
}
