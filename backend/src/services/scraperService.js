const axios = require("axios");
const cheerio = require("cheerio");
const https = require("https");
const { URL } = require("url");

class WebsiteScraper {
  constructor(baseUrl, maxPages = 10) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.maxPages = maxPages;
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
        if (text.length > 20) {
          textContent += " " + text;
        }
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

    const fallbackText = paragraphs.join("\n\n").slice(0, 8000);

    return {
      url: pageUrl,
      title: pageTitle,
      sections,
      fallbackText,
    };
  }

  async fetchDirectHtml(targetUrl, httpsAgent) {
    return await axios.get(targetUrl, {
      httpsAgent,
      maxRedirects: 5,
      timeout: 12000,
      decompress: true,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "gzip, deflate",
      },
    });
  }

  // Renders JavaScript / React SPAs and bypasses Hostinger loopback or anti-bot blocks
  async fetchRenderedViaProxy(targetUrl) {
    console.log(`[Crawler] Rendering JS/SPA via headless proxy: ${targetUrl}`);
    const readerUrl = `https://r.jina.ai/${targetUrl}`;
    const response = await axios.get(readerUrl, {
      timeout: 25000,
      headers: {
        Accept: "text/plain",
        "X-Return-Format": "markdown",
      },
    });

    const markdown = typeof response.data === "string" ? response.data : "";
    if (!markdown || markdown.trim().length < 80) {
      return null;
    }

    // Extract Title from Jina Markdown header ("Title: ...")
    const titleMatch = markdown.match(/^Title:\s*(.+)$/m);
    const pageTitle = titleMatch ? titleMatch[1].trim() : targetUrl;

    // Extract internal Markdown links: [Label](https://codetrios.com/about)
    const linkRegex = /\[[^\]]+\]\((https?:\/\/[^\s)]+)\)/g;
    const discoveredLinks = [];
    let match;
    while ((match = linkRegex.exec(markdown)) !== null) {
      const normalized = this.normalizeUrl(match[1]);
      if (normalized) {
        discoveredLinks.push(normalized);
      }
    }

    // Strip Jina metadata headers and raw image URLs to keep clean content
    const cleanedContent = markdown
      .replace(/^Title:.*$/m, "")
      .replace(/^URL Source:.*$/m, "")
      .replace(/^Markdown Content:\s*/m, "")
      .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
      .trim()
      .slice(0, 9000);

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

  async crawl(startUrl) {
    const queue = [startUrl];
    const httpsAgent = new https.Agent({ rejectUnauthorized: false });

    while (queue.length > 0 && this.visitedUrls.size < this.maxPages) {
      const currentUrl = queue.shift();
      const normalizedCurrent = this.normalizeUrl(currentUrl);

      if (!normalizedCurrent || this.visitedUrls.has(normalizedCurrent)) {
        continue;
      }

      this.visitedUrls.add(normalizedCurrent);
      let extracted = false;

      // 1. Try fast static HTML crawl first
      try {
        console.log(`[Crawler] Fetching: ${normalizedCurrent}`);
        const response = await this.fetchDirectHtml(
          normalizedCurrent,
          httpsAgent,
        );
        const contentType = response.headers["content-type"] || "";

        if (
          contentType.includes("text/html") &&
          typeof response.data === "string"
        ) {
          const $ = cheerio.load(response.data);
          const resolvedUrl =
            response.request?.res?.responseUrl || normalizedCurrent;
          const currentOrigin = new URL(resolvedUrl).origin;

          // Collect static links
          $("a[href]").each((_, el) => {
            const href = $(el).attr("href");
            if (!href) return;
            const link = this.normalizeUrl(href, currentOrigin);
            if (
              link &&
              !this.visitedUrls.has(link) &&
              !queue.includes(link) &&
              !link.match(
                /\.(pdf|zip|jpg|jpeg|png|webp|svg|css|js|mp4|ico|doc|docx)$/i,
              )
            ) {
              queue.push(link);
            }
          });

          const pageData = this.parseHtmlContent($, resolvedUrl);

          // Only accept direct HTML if it contains real body copy (not an empty React shell)
          if (
            pageData.sections.length > 0 ||
            pageData.fallbackText.length > 150
          ) {
            this.extractedArticles.push(pageData);
            extracted = true;
          }
        }
      } catch (err) {
        const reason = err.response
          ? `HTTP ${err.response.status}`
          : err.code || err.message;
        console.warn(
          `[Crawler] Direct fetch skipped (${reason}), trying JS renderer...`,
        );
      }

      // 2. Fallback to Headless JS Renderer if direct fetch was blocked or returned an empty SPA
      if (!extracted) {
        try {
          const rendered = await this.fetchRenderedViaProxy(normalizedCurrent);
          if (rendered && rendered.pageData.fallbackText.length > 80) {
            this.extractedArticles.push(rendered.pageData);
            for (const link of rendered.discoveredLinks) {
              if (
                !this.visitedUrls.has(link) &&
                !queue.includes(link) &&
                !link.match(
                  /\.(pdf|zip|jpg|jpeg|png|webp|svg|css|js|mp4|ico|doc|docx)$/i,
                )
              ) {
                queue.push(link);
              }
            }
          } else {
            this.errors.push(
              `No readable text rendered for ${normalizedCurrent}`,
            );
          }
        } catch (proxyErr) {
          console.warn(
            `[Crawler Proxy Warning] Failed on ${normalizedCurrent}:`,
            proxyErr.message,
          );
          this.errors.push(`${normalizedCurrent}: ${proxyErr.message}`);
        }
      }
    }
  }
}

module.exports = WebsiteScraper;
