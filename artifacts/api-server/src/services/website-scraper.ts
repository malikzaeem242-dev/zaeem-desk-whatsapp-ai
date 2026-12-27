const MAX_KNOWLEDGE_CHARS = 18000;
const FETCH_TIMEOUT_MS = 12000;

export interface WebsiteSyncResult {
  normalizedUrl: string;
  title: string;
  knowledge: string;
  pagesScanned: number;
  productsFound: number;
  syncedAt: string;
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /\.local$/i,
  /\.internal$/i,
];

export function normalizePublicWebsiteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("Website URL cannot be empty.");
  }
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error("Please enter a valid website URL (e.g. https://yourstore.com).");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// website URLs are supported.");
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
    throw new Error("Local or private network addresses cannot be scanned.");
  }

  parsed.hash = "";
  return parsed.toString();
}

export function extractFirstPublicUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"')\]}]+/i);
  if (!match) return null;
  const candidate = match[0].replace(/[.,;:!?]+$/, "");
  try {
    return normalizePublicWebsiteUrl(candidate);
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ");
}

function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
      .replace(/<\/?(p|div|li|tr|h[1-6]|br|section|article|header|footer)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t\r]+/g, " ")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}

function extractMetaAndTitle(html: string): { title: string; description: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim()) : "";

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
  const description = descMatch ? decodeHtmlEntities(descMatch[1].trim()) : "";
  return { title, description };
}

function extractJsonLdProducts(html: string): string[] {
  const lines: string[] = [];
  const scriptRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = scriptRegex.exec(html)) !== null) {
    try {
      const data = JSON.parse(m[1].trim());
      const items = Array.isArray(data) ? data : data?.["@graph"] ? data["@graph"] : [data];
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const t = String(item["@type"] || "");
        if (/product/i.test(t) && item.name) {
          const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          const price = offer?.price
            ? `${offer.priceCurrency || ""} ${offer.price}`.trim()
            : "";
          const desc = item.description ? ` — ${String(item.description).slice(0, 140)}` : "";
          lines.push(`- ${item.name}${price ? ` (${price})` : ""}${desc}`);
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks on third-party sites
    }
  }
  return lines.slice(0, 25);
}

function extractStoreLinks(html: string, baseUrl: URL): string[] {
  const hrefRegex = /href=["']([^"'#]+)["']/gi;
  const keywordRegex = /\/(shop|products?|collections?|catalog|store|menu|services?|pricing|packages?|about|contact|faq|shipping|delivery|returns?|polic)/i;
  const discovered = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = hrefRegex.exec(html)) !== null) {
    const rawHref = match[1].trim();
    if (!rawHref || /^(mailto:|tel:|javascript:)/i.test(rawHref)) continue;
    try {
      const abs = new URL(rawHref, baseUrl);
      if (abs.origin !== baseUrl.origin) continue;
      abs.hash = "";
      if (/\.(png|jpe?g|gif|webp|svg|css|js|pdf|ico|woff2?)$/i.test(abs.pathname)) continue;
      if (abs.href === baseUrl.href) continue;
      if (keywordRegex.test(abs.pathname)) {
        discovered.add(abs.toString());
      }
    } catch {
      // Ignore invalid hrefs
    }
    if (discovered.size >= 8) break;
  }
  return Array.from(discovered).slice(0, 5);
}

async function fetchWithTimeout(url: string, accept = "text/html,application/xhtml+xml,application/json"): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: accept,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function tryFetchShopifyCatalog(origin: string): Promise<{ lines: string[]; count: number }> {
  try {
    const res = await fetchWithTimeout(`${origin}/products.json?limit=40`, "application/json");
    if (!res.ok) return { lines: [], count: 0 };
    const data = (await res.json()) as { products?: Array<Record<string, any>> };
    if (!Array.isArray(data?.products) || data.products.length === 0) {
      return { lines: [], count: 0 };
    }
    const lines = data.products.slice(0, 40).map((p) => {
      const variants = Array.isArray(p.variants) ? p.variants : [];
      const firstPrice = variants[0]?.price || "";
      const available = variants.some((v) => v?.available !== false);
      const variantNames = variants
        .map((v) => v?.title)
        .filter((t) => t && t !== "Default Title")
        .slice(0, 6)
        .join(", ");
      const desc = stripHtmlTags(String(p.body_html || "")).slice(0, 140);
      const link = p.handle ? `${origin}/products/${p.handle}` : "";
      return `- ${p.title}${firstPrice ? ` | Price: ${firstPrice}` : ""}${available ? " | In Stock" : " | Out of Stock"}${variantNames ? ` | Options: ${variantNames}` : ""}${link ? ` | Link: ${link}` : ""}${desc ? ` | ${desc}` : ""}`;
    });
    return { lines, count: data.products.length };
  } catch {
    return { lines: [], count: 0 };
  }
}

async function tryFetchWooCatalog(origin: string): Promise<{ lines: string[]; count: number }> {
  try {
    const res = await fetchWithTimeout(`${origin}/wp-json/wc/store/v1/products?per_page=30`, "application/json");
    if (!res.ok) return { lines: [], count: 0 };
    const products = (await res.json()) as Array<Record<string, any>>;
    if (!Array.isArray(products) || products.length === 0) {
      return { lines: [], count: 0 };
    }
    const lines = products.slice(0, 30).map((p) => {
      const prices = p.prices || {};
      const minor = Number(prices.currency_minor_unit ?? 0);
      const rawPrice = prices.price ? Number(prices.price) / Math.pow(10, minor) : null;
      const priceText = rawPrice !== null && !Number.isNaN(rawPrice)
        ? `${prices.currency_code || ""} ${rawPrice}`.trim()
        : "";
      const desc = stripHtmlTags(String(p.short_description || p.description || "")).slice(0, 140);
      return `- ${p.name}${priceText ? ` | Price: ${priceText}` : ""}${p.is_in_stock === false ? " | Out of Stock" : " | In Stock"}${p.permalink ? ` | Link: ${p.permalink}` : ""}${desc ? ` | ${desc}` : ""}`;
    });
    return { lines, count: products.length };
  } catch {
    return { lines: [], count: 0 };
  }
}

export async function scrapeWebsiteKnowledge(rawUrl: string): Promise<WebsiteSyncResult> {
  const normalizedUrl = normalizePublicWebsiteUrl(rawUrl);
  const parsed = new URL(normalizedUrl);
  const origin = parsed.origin;

  const homeRes = await fetchWithTimeout(normalizedUrl);
  if (!homeRes.ok) {
    throw new Error(`Website returned HTTP ${homeRes.status} (${homeRes.statusText || "Error"}).`);
  }

  const contentType = homeRes.headers.get("content-type") || "";
  const homeBody = await homeRes.text();

  if (contentType.includes("application/json")) {
    const snippet = homeBody.slice(0, MAX_KNOWLEDGE_CHARS);
    return {
      normalizedUrl,
      title: parsed.hostname,
      knowledge: `WEBSITE URL: ${normalizedUrl}\n\nJSON DATA:\n${snippet}`,
      pagesScanned: 1,
      productsFound: 0,
      syncedAt: new Date().toISOString(),
    };
  }

  const { title, description } = extractMetaAndTitle(homeBody);
  const jsonLdProducts = extractJsonLdProducts(homeBody);
  const homeText = stripHtmlTags(homeBody).slice(0, 5000);
  const subLinks = extractStoreLinks(homeBody, parsed);

  const [shopifyCatalog, wooCatalog, subPages] = await Promise.all([
    tryFetchShopifyCatalog(origin),
    tryFetchWooCatalog(origin),
    Promise.all(
      subLinks.map(async (subUrl) => {
        try {
          const r = await fetchWithTimeout(subUrl);
          if (!r.ok) return null;
          const html = await r.text();
          const meta = extractMetaAndTitle(html);
          const text = stripHtmlTags(html).slice(0, 2200);
          const ld = extractJsonLdProducts(html);
          return { url: subUrl, title: meta.title, text, ld };
        } catch {
          return null;
        }
      }),
    ),
  ]);

  const sections: string[] = [];
  sections.push(`STORE / WEBSITE URL: ${normalizedUrl}`);
  if (title) sections.push(`TITLE: ${title}`);
  if (description) sections.push(`DESCRIPTION: ${description}`);

  const catalogLines =
    shopifyCatalog.lines.length > 0
      ? shopifyCatalog.lines
      : wooCatalog.lines.length > 0
        ? wooCatalog.lines
        : jsonLdProducts;
  const productsFound =
    shopifyCatalog.count || wooCatalog.count || jsonLdProducts.length;

  if (catalogLines.length > 0) {
    sections.push(`STORE PRODUCT CATALOG (${catalogLines.length} items):\n${catalogLines.join("\n")}`);
  }

  if (homeText) {
    sections.push(`HOMEPAGE CONTENT (${normalizedUrl}):\n${homeText}`);
  }

  let pagesScanned = 1;
  for (const page of subPages) {
    if (!page) continue;
    pagesScanned += 1;
    const ldBlock = page.ld.length > 0 ? `\nProducts found:\n${page.ld.slice(0, 10).join("\n")}` : "";
    sections.push(`PAGE: ${page.title || page.url} (${page.url})\n${page.text}${ldBlock}`);
  }

  const knowledge = sections.join("\n\n").slice(0, MAX_KNOWLEDGE_CHARS);
  return {
    normalizedUrl,
    title: title || parsed.hostname,
    knowledge,
    pagesScanned,
    productsFound,
    syncedAt: new Date().toISOString(),
  };
}
