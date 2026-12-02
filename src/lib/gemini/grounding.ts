import type { GroundingMetadata } from "@google/genai";
import type {
  CitedClaim,
  GroundedSource,
  PrepChecklistItem,
  ResearchBrief,
  SourceCoverage,
  SourceType,
} from "@/lib/types/interview";

const CANDIDATE_REPORT_DOMAINS = [
  "reddit.com",
  "old.reddit.com",
  "glassdoor.com",
  "teamblind.com",
  "blind.com",
  "leetcode.com",
  "levels.fyi",
  "medium.com",
  "substack.com",
  "quora.com",
  "youtube.com",
  "youtu.be",
  "interviewing.io",
  "tryexponent.com",
  "exponent.com",
  "igotanoffer.com",
  "interviewquery.com",
  "prepfully.com",
  "careercup.com",
  "geeksforgeeks.org",
  "dev.to",
  "hackernews.com",
  "news.ycombinator.com",
  "fishbowlapp.com",
  "wallstreetoasis.com",
  "linkedin.com",
  "indeed.com",
  "github.com",
  "towardsdatascience.com",
  "blog.pragmaticengineer.com",
];

const OFFICIAL_COMPANY_ALIASES: Record<string, string[]> = {
  meta: ["metacareers.com", "meta.com", "fb.com", "facebook.com"],
  facebook: ["metacareers.com", "meta.com", "fb.com", "facebook.com"],
  google: ["google.com", "abc.xyz", "deepmind.google", "about.google"],
  alphabet: ["google.com", "abc.xyz", "about.google"],
  amazon: ["amazon.jobs", "aboutamazon.com", "amazon.com", "aws.amazon.com"],
  aws: ["amazon.jobs", "aboutamazon.com", "aws.amazon.com", "amazon.com"],
  microsoft: ["microsoft.com", "careers.microsoft.com"],
  apple: ["apple.com", "jobs.apple.com"],
  netflix: ["netflix.com", "jobs.netflix.com", "netflixtechblog.com"],
  stripe: ["stripe.com"],
  airbnb: ["airbnb.com", "careers.airbnb.com"],
  uber: ["uber.com"],
  lyft: ["lyft.com"],
  openai: ["openai.com"],
  anthropic: ["anthropic.com"],
  databricks: ["databricks.com"],
  snowflake: ["snowflake.com"],
  palantir: ["palantir.com"],
  salesforce: ["salesforce.com"],
  nvidia: ["nvidia.com"],
  goldmansachs: ["goldmansachs.com"],
  jpmorgan: ["jpmorgan.com", "jpmorganchase.com"],
  mckinsey: ["mckinsey.com"],
  bain: ["bain.com"],
  bcg: ["bcg.com"],
};

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function extractDomainFromUrlOrTitle(
  url: string,
  title: string,
  explicitDomain?: string
): string {
  if (explicitDomain?.trim()) {
    return explicitDomain.trim().toLowerCase().replace(/^www\./, "");
  }

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");

    // Gemini Search grounding frequently wraps links in a Google redirect URL
    // and places the source domain in `chunk.web.title` (e.g., "reddit.com").
    if (
      host.includes("vertexaisearch.cloud.google.com") ||
      host.includes("grounding-api-redirect")
    ) {
      const domainMatch = title
        .toLowerCase()
        .match(/\b((?:[a-z0-9-]+\.)+(?:com|org|io|net|jobs|dev|ai|co|edu|gov|xyz|google|app))\b/);
      if (domainMatch?.[1]) {
        return domainMatch[1].replace(/^www\./, "");
      }
      return title.trim() || host;
    }

    return host;
  } catch {
    return title.trim() || "web";
  }
}

export function classifySourceType(
  company: string,
  domain: string,
  title: string,
  url: string
): SourceType {
  const lowerDomain = domain.toLowerCase();
  const lowerTitle = title.toLowerCase();
  const lowerUrl = url.toLowerCase();

  if (
    CANDIDATE_REPORT_DOMAINS.some(
      (d) =>
        lowerDomain === d ||
        lowerDomain.endsWith(`.${d}`) ||
        lowerTitle.includes(d) ||
        lowerUrl.includes(d)
    )
  ) {
    return "candidate reports";
  }

  const normalizedCompany = normalizeToken(company);
  if (!normalizedCompany) {
    return "candidate reports";
  }

  const aliases = OFFICIAL_COMPANY_ALIASES[normalizedCompany] ?? [];
  if (
    aliases.some(
      (alias) =>
        lowerDomain === alias ||
        lowerDomain.endsWith(`.${alias}`) ||
        lowerTitle.includes(alias)
    )
  ) {
    return "official source";
  }

  // Match root domain token against normalized company name (e.g., "stripe" in "stripe.com")
  const domainParts = lowerDomain.split(".");
  const primaryLabel =
    domainParts.length >= 2
      ? domainParts[domainParts.length - 2]
      : domainParts[0] || "";
  const normalizedDomainLabel = normalizeToken(primaryLabel);

  if (
    normalizedDomainLabel.length >= 3 &&
    (normalizedDomainLabel === normalizedCompany ||
      normalizedDomainLabel.includes(normalizedCompany) ||
      (normalizedCompany.length >= 4 &&
        normalizedCompany.includes(normalizedDomainLabel) &&
        normalizedDomainLabel.length >= 4))
  ) {
    return "official source";
  }

  // Check if company words appear as an official careers/jobs subdomain
  const companyWords = company
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !["corp", "inc", "labs", "tech", "group", "llc"].includes(w));

  if (
    companyWords.length > 0 &&
    companyWords.some(
      (word) =>
        normalizedDomainLabel === word ||
        lowerDomain.includes(`${word}careers.`) ||
        lowerDomain.includes(`careers.${word}.`) ||
        lowerDomain.includes(`jobs.${word}.`)
    )
  ) {
    return "official source";
  }

  return "candidate reports";
}

export interface ExtractedGrounding {
  sources: GroundedSource[];
  searchQueries: string[];
  attributedSegments: Array<{ text: string; sourceIds: number[] }>;
}

/**
 * Extracts verified web sources and segment attributions directly from Gemini's
 * Google Search groundingMetadata. Never trusts ungrounded URLs.
 */
export function extractGroundingMetadata(
  metadata: GroundingMetadata | undefined,
  company: string
): ExtractedGrounding {
  const chunks = metadata?.groundingChunks ?? [];
  const rawIndexToSourceId = new Map<number, number>();
  const urlToSourceId = new Map<string, number>();
  const sources: GroundedSource[] = [];

  chunks.forEach((chunk, rawIndex) => {
    const uri = chunk.web?.uri?.trim();
    if (!uri) return;
    try {
      const parsed = new URL(uri);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return;
      }
    } catch {
      return;
    }

    const existingId = urlToSourceId.get(uri);
    if (existingId !== undefined) {
      rawIndexToSourceId.set(rawIndex, existingId);
      return;
    }

    const title = chunk.web?.title?.trim() || uri;
    const domain = extractDomainFromUrlOrTitle(uri, title, chunk.web?.domain);
    const sourceType = classifySourceType(company, domain, title, uri);

    const id = sources.length;
    sources.push({
      id,
      title,
      url: uri,
      domain,
      sourceType,
    });
    urlToSourceId.set(uri, id);
    rawIndexToSourceId.set(rawIndex, id);
  });

  const attributedSegments: Array<{ text: string; sourceIds: number[] }> = [];
  for (const support of metadata?.groundingSupports ?? []) {
    const text = support.segment?.text?.trim();
    if (!text) continue;
    const mappedIds = Array.from(
      new Set(
        (support.groundingChunkIndices ?? [])
          .map((idx) => rawIndexToSourceId.get(idx))
          .filter((id): id is number => id !== undefined)
      )
    );
    if (mappedIds.length > 0) {
      attributedSegments.push({ text, sourceIds: mappedIds });
    }
  }

  const searchQueries = Array.from(
    new Set(
      (metadata?.webSearchQueries ?? [])
        .map((q) => q.trim())
        .filter(Boolean)
    )
  );

  return { sources, searchQueries, attributedSegments };
}

export interface RawBriefDraft {
  sourceCoverage: SourceCoverage;
  coverageNote: string;
  summary: string;
  formatAndLength: Array<{
    claim: string;
    sourceIds: number[];
  }>;
  commonQuestionTypes: Array<{
    claim: string;
    sourceIds: number[];
  }>;
  whatInterviewersValue: Array<{
    claim: string;
    sourceIds: number[];
  }>;
  commonMistakes: Array<{
    claim: string;
    sourceIds: number[];
  }>;
  prepChecklist: Array<{
    task: string;
    rationale: string;
    sourceIds: number[];
    tailoredFromIntake?: boolean;
  }>;
}

/**
 * Enforces strict citation verification:
 * - Removes any sourceId not present in the verified Google Search grounding chunks.
 * - Drops any factual claim left with zero verified sources (prevents hallucinated facts).
 * - Derives each claim's `sourceType` directly from the verified cited sources.
 */
export function verifyAndAssembleBrief(
  draft: RawBriefDraft,
  grounding: ExtractedGrounding
): ResearchBrief {
  const sourceById = new Map<number, GroundedSource>(
    grounding.sources.map((s) => [s.id, s])
  );

  const verifyClaimList = (
    items: Array<{ claim: string; sourceIds: number[] }>
  ): CitedClaim[] => {
    const verified: CitedClaim[] = [];
    for (const item of items) {
      const claim = item.claim.trim();
      if (!claim) continue;
      const validIds = Array.from(
        new Set(item.sourceIds.filter((id) => sourceById.has(id)))
      );
      if (validIds.length === 0) {
        continue;
      }
      // Label as "official source" only when at least one official source backs the claim
      // and no unverified third-party source contradicts it; if only candidate reports back it,
      // label "candidate reports". If mixed, default conservatively to "candidate reports"
      // while individual citation pills show each source's exact type.
      const types = validIds.map((id) => sourceById.get(id)!.sourceType);
      const allOfficial = types.every((t) => t === "official source");
      const sourceType: SourceType = allOfficial
        ? "official source"
        : "candidate reports";

      verified.push({
        claim,
        sourceType,
        sourceIds: validIds,
      });
    }
    return verified;
  };

  const formatAndLength = verifyClaimList(draft.formatAndLength);
  const commonQuestionTypes = verifyClaimList(draft.commonQuestionTypes);
  const whatInterviewersValue = verifyClaimList(draft.whatInterviewersValue);
  const commonMistakes = verifyClaimList(draft.commonMistakes);

  const prepChecklist: PrepChecklistItem[] = draft.prepChecklist
    .filter((item) => item.task.trim().length > 0)
    .slice(0, 7)
    .map((item, idx) => {
      const validIds = Array.from(
        new Set(item.sourceIds.filter((id) => sourceById.has(id)))
      );
      return {
        id: `prep-${idx + 1}`,
        task: item.task.trim(),
        rationale: item.rationale.trim() || "Tailored to your interview brief.",
        sourceIds: validIds,
        tailoredFromIntake: item.tailoredFromIntake || validIds.length === 0,
      };
    });

  // Collect only sources actually cited (or keep all retrieved sources if total claims are sparse)
  const totalVerifiedClaims =
    formatAndLength.length +
    commonQuestionTypes.length +
    whatInterviewersValue.length +
    commonMistakes.length;

  let sourceCoverage: SourceCoverage = draft.sourceCoverage;
  let coverageNote = draft.coverageNote.trim();

  if (grounding.sources.length === 0 || totalVerifiedClaims === 0) {
    sourceCoverage = "none";
    coverageNote =
      coverageNote ||
      "Public search returned very little or no verifiable information specifically for this company, role, and round. Review the sources below (if any) or try broadening the role title.";
  } else if (grounding.sources.length <= 2 && sourceCoverage === "strong") {
    sourceCoverage = "limited";
    coverageNote =
      coverageNote ||
      `Only ${grounding.sources.length} public source${grounding.sources.length === 1 ? "" : "s"} were found for this exact role and round, so treat this brief as partial signal.`;
  }

  return {
    generatedAt: new Date().toISOString(),
    sourceCoverage,
    coverageNote,
    summary: draft.summary.trim(),
    formatAndLength,
    commonQuestionTypes,
    whatInterviewersValue,
    commonMistakes,
    prepChecklist,
    sources: grounding.sources,
    searchQueries: grounding.searchQueries,
  };
}
