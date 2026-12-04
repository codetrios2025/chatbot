const axios = require("axios");
const cheerio = require("cheerio");
const https = require("https");
const { URL } = require("url");

class WebsiteScraper {
  constructor(baseUrl, maxPages = 15) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.maxPages = maxPages;
    this.visitedUrls = new Set();
    this.extractedArticles = [];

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

  parseContent($, pageUrl) {
    const pageTitle =
      $('meta[property="og:title"]').attr("content") ||
      $("title").text().trim() ||
      $("h1").first().text().trim() ||
      pageUrl;

    // Collect headings & text blocks BEFORE stripping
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

    // Strip noise for fallback text
    $("script, style, noscript, svg, iframe").remove();

    // Collect all paragraph and div text
    const paragraphs = [];
    $("p, li, article, section").each((_, el) => {
      const t = $(el).text().replace(/\s+/g, " ").trim();
      if (t.length > 35 && !paragraphs.includes(t)) {
        paragraphs.push(t);
      }
    });

    const fallbackText =
      paragraphs.join("\n\n").slice(0, 7000) ||
      $("body").text().replace(/\s+/g, " ").trim().slice(0, 6000);

    return {
      url: pageUrl,
      title: pageTitle,
      sections,
      fallbackText,
    };
  }

  async crawl(startUrl) {
    const queue = [startUrl];

    // Agent that prevents SSL handshake blocks on corporate sites
    const httpsAgent = new https.Agent({
      rejectUnauthorized: false,
    });

    while (queue.length > 0 && this.visitedUrls.size < this.maxPages) {
      const currentUrl = queue.shift();
      const normalizedCurrent = this.normalizeUrl(currentUrl);

      if (!normalizedCurrent || this.visitedUrls.has(normalizedCurrent)) {
        continue;
      }

      this.visitedUrls.add(normalizedCurrent);

      try {
        console.log(`[Crawler] Fetching: ${normalizedCurrent}`);
        const response = await axios.get(normalizedCurrent, {
          httpsAgent,
          maxRedirects: 5,
          timeout: 15000,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            Accept:
              "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Accept-Encoding": "gzip, deflate, br",
            Referer: "https://www.google.com/",
            "Sec-Ch-Ua":
              '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
            "Sec-Ch-Ua-Mobile": "?0",
            "Sec-Ch-Ua-Platform": '"Windows"',
            "Sec-Fetch-Dest": "document",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Site": "cross-site",
            "Sec-Fetch-User": "?1",
            "Upgrade-Insecure-Requests": "1",
          },
        });

        const contentType = response.headers["content-type"] || "";
        if (!contentType.includes("text/html")) continue;

        const $ = cheerio.load(response.data);
        const resolvedUrl =
          response.request?.res?.responseUrl || normalizedCurrent;
        const currentOrigin = new URL(resolvedUrl).origin;

        // Collect internal links for crawling next pages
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

        const pageData = this.parseContent($, resolvedUrl);

        // Accept page if it has sections or meaningful fallback text
        if (pageData.sections.length > 0 || pageData.fallbackText.length > 50) {
          this.extractedArticles.push(pageData);
        }
      } catch (err) {
        console.warn(
          `[Crawler Warning] Failed on ${normalizedCurrent}:`,
          err.message,
        );
      }
    }
  }
}

module.exports = WebsiteScraper;
