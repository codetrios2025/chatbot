const axios = require("axios");
const cheerio = require("cheerio");
const https = require("https");
const { URL } = require("url");

class WebsiteScraper {
  constructor(baseUrl, maxPages = 3) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.maxPages = Math.min(Number(maxPages) || 3, 4); // Cap at 4 pages for shared hosting speed
    this.visitedUrls = new Set();
    this.extractedArticles = [];
    this.errors = [];

    try {
      const parsed = new URL(this.baseUrl);
      this.rootDomain = parsed.hostname.replace(/^www\./i, "");
      this.origin = parsed.origin;
    } catch {
      this.rootDomain = "";
      this.origin = this.baseUrl;
    }
  }

  normalizeUrl(rawLink, currentOrigin) {
    try {
      const fullUrl = new URL(rawLink, currentOrigin || this.origin);
      fullUrl.hash = "";
      fullUrl.search = "";

      const cleanUrl = fullUrl.toString().replace(/\/+$/, "");
      const linkHost = fullUrl.hostname.replace(/^www\./i, "");

      if (
        linkHost === this.rootDomain ||
        linkHost.endsWith(`.${this.rootDomain}`)
      ) {
        return cleanUrl;
      }
      return null;
    } catch {
      return null;
    }
  }

  parseHtmlContent($, pageUrl) {
    const pageTitle =
      $('meta[property="og:title"]').attr("content") ||
      $("title").text().trim() ||
      $("h1").first().text().trim() ||
      pageUrl;

    const metaDesc =
      $('meta[name="description"]').attr("content") ||
      $('meta[property="og:description"]').attr("content") ||
      "";

    const sections = [];
    $("h1, h2, h3, h4").each((_, element) => {
      const heading = $(element).text().replace(/\s+/g, " ").trim();
      if (!heading || heading.length < 3) return;

      let textContent = "";
      let nextElem = $(element).next();
      let steps = 0;

      while (nextElem.length && !nextElem.is("h1, h2, h3, h4") && steps < 6) {
        const text = nextElem.text().replace(/\s+/g, " ").trim();
        if (text.length > 20) textContent += " " + text;
        nextElem = nextElem.next();
        steps++;
      }

      if (textContent.trim().length > 30) {
        sections.push({ heading, content: textContent.trim() });
      }
    });

    $("script, style, noscript, svg, iframe").remove();

    const paragraphs = [];
    if (metaDesc && metaDesc.length > 20) {
      paragraphs.push(`Page Overview: ${metaDesc.trim()}`);
    }

    $("p, li, article, section, div").each((_, el) => {
      if ($(el).children("p, div, section, article").length === 0) {
        const t = $(el).text().replace(/\s+/g, " ").trim();
        if (t.length > 30 && !paragraphs.includes(t)) {
          paragraphs.push(t);
        }
      }
    });

    return {
      url: pageUrl,
      title: pageTitle,
      sections,
      fallbackText: paragraphs.join("\n\n").slice(0, 8000),
    };
  }

  async fetchRenderedViaProxy(targetUrl) {
    const readerUrl = `https://r.jina.ai/${targetUrl}`;
    const response = await axios.get(readerUrl, {
      timeout: 14000, // Strict 14s cap so Hostinger never hits 120s
      headers: {
        Accept: "text/plain",
        "X-Return-Format": "markdown",
      },
    });

    const markdown = typeof response.data === "string" ? response.data : "";
    if (!markdown || markdown.trim().length < 80) return null;

    const titleMatch = markdown.match(/^Title:\s*(.+)$/m);
    const pageTitle = titleMatch ? titleMatch[1].trim() : targetUrl;

    const linkRegex = /\[[^\]]+\]\((https?:\/\/[^\s)]+)\)/g;
    const discoveredLinks = [];
    let match;
    while ((match = linkRegex.exec(markdown)) !== null) {
      const normalized = this.normalizeUrl(match[1]);
      if (normalized) discoveredLinks.push(normalized);
    }

    const cleanedContent = markdown
      .replace(/^Title:.*$/m, "")
      .replace(/^URL Source:.*$/m, "")
      .replace(/^Markdown Content:\s*/m, "")
      .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
      .trim()
      .slice(0, 8500);

    return {
      pageData: {
        url: targetUrl,
        title: pageTitle,
        sections: [],
        fallbackText: cleanedContent,
      },
      discoveredLinks,
    };
  }

  async scrapeSingleUrl(targetUrl, httpsAgent) {
    const normalized = this.normalizeUrl(targetUrl);
    if (!normalized || this.visitedUrls.has(normalized)) return [];
    this.visitedUrls.add(normalized);

    // 1. Try fast static HTML fetch (6s timeout)
    try {
      const response = await axios.get(normalized, {
        httpsAgent,
        maxRedirects: 3,
        timeout: 6000,
        decompress: true,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Encoding": "gzip, deflate",
        },
      });

      const contentType = response.headers["content-type"] || "";
      if (
        contentType.includes("text/html") &&
        typeof response.data === "string"
      ) {
        const $ = cheerio.load(response.data);
        const resolvedUrl = response.request?.res?.responseUrl || normalized;
        const currentOrigin = new URL(resolvedUrl).origin;

        const links = [];
        $("a[href]").each((_, el) => {
          const href = $(el).attr("href");
          const link = href ? this.normalizeUrl(href, currentOrigin) : null;
          if (
            link &&
            !link.match(
              /\.(pdf|zip|jpg|jpeg|png|webp|svg|css|js|mp4|ico|doc|docx)$/i,
            )
          ) {
            links.push(link);
          }
        });

        const pageData = this.parseHtmlContent($, resolvedUrl);
        if (
          pageData.sections.length > 0 ||
          pageData.fallbackText.length > 150
        ) {
          this.extractedArticles.push(pageData);
          return links;
        }
      }
    } catch {
      // Fall through to Jina JS renderer
    }

    // 2. Fallback to Headless JS Renderer (14s timeout)
    try {
      const rendered = await this.fetchRenderedViaProxy(normalized);
      if (rendered && rendered.pageData.fallbackText.length > 80) {
        this.extractedArticles.push(rendered.pageData);
        return rendered.discoveredLinks.filter(
          (l) =>
            !l.match(
              /\.(pdf|zip|jpg|jpeg|png|webp|svg|css|js|mp4|ico|doc|docx)$/i,
            ),
        );
      }
    } catch (proxyErr) {
      this.errors.push(`${normalized}: ${proxyErr.message}`);
    }

    return [];
  }

  async crawl(startUrl) {
    const httpsAgent = new https.Agent({ rejectUnauthorized: false });

    // Step 1: Scrape the landing page first to discover internal links
    const discoveredLinks = await this.scrapeSingleUrl(startUrl, httpsAgent);

    // Step 2: Pick unique internal subpages up to maxPages - 1 and scrape IN PARALLEL
    const subPages = [...new Set(discoveredLinks)]
      .filter((url) => !this.visitedUrls.has(url))
      .slice(0, Math.max(0, this.maxPages - 1));

    if (subPages.length > 0) {
      await Promise.allSettled(
        subPages.map((url) => this.scrapeSingleUrl(url, httpsAgent)),
      );
    }
  }
}

module.exports = WebsiteScraper;
