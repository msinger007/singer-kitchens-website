import fs from "node:fs";

const images = JSON.parse(fs.readFileSync("src/_data/generated/images.json", "utf8"));

function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy({ "src/images": "images" });
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });
  eleventyConfig.addPassthroughCopy({ "src/wp-content": "wp-content" });
  eleventyConfig.addPassthroughCopy({ "src/embedded-tools": "embedded-tools" });
  eleventyConfig.addPassthroughCopy({ "src/favicon.ico": "favicon.ico" });
  eleventyConfig.addPassthroughCopy({ "src/robots.txt": "robots.txt" });

  eleventyConfig.addCollection("posts", (api) =>
    api.getFilteredByGlob("src/posts/*.md").sort((a, b) => b.date - a.date)
  );
  eleventyConfig.addCollection("sitemapPages", (api) =>
    api.getAll().filter((p) => p.url && !p.data.noindex && !p.data.sitemapExclude && !String(p.url).endsWith(".xml") && !String(p.url).endsWith(".txt"))
  );

  // {{ "2023/02/IMG_0260.jpg" | img("alt override", "hero") | safe }}
  eleventyConfig.addFilter("img", (file, alt, mode, cls) => {
    const im = images[file];
    if (!im) throw new Error("Image not in manifest (run tools/convert_wp.py): " + file);
    const a = [`src="${im.src}"`, `alt="${escapeHtml(alt || im.alt)}"`, `width="${im.w}"`, `height="${im.h}"`];
    if (mode === "hero") a.push('fetchpriority="high"');
    else a.push('loading="lazy"', 'decoding="async"');
    if (cls) a.push(`class="${cls}"`);
    return `<img ${a.join(" ")}>`;
  });
  eleventyConfig.addFilter("imgSrc", (file) => (images[file] || {}).src || "");
  eleventyConfig.addFilter("json", (v) => JSON.stringify(v));
  eleventyConfig.addFilter("values", (o) => Object.values(o || {}));
  eleventyConfig.addFilter("absUrl", (path, base) => new URL(path || "/", base).href);
  eleventyConfig.addFilter("isoDate", (d) => new Date(d).toISOString());

  // Breadcrumb trail for structured data (partials/schema.njk), from the menu in src/_data/nav.json:
  // Home > menu section > page. Blog posts sit under Kitchen Stories, portfolio projects under Design Portfolio.
  const nav = JSON.parse(fs.readFileSync("src/_data/nav.json", "utf8"));
  const sectionHub = { "About": "/about/", "Kitchens": "/remodeling/", "Cabinets & Countertops": "/cabinets/", "Learn": "/blog/" };
  const decode = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&#39;|&#x27;/g, "'");
  eleventyConfig.addFilter("breadcrumbs", (url, title, layout) => {
    const trail = [{ name: "Home", url: "/" }];
    if (!url || url === "/") return trail;
    const add = (name, u) => { if (!trail.some((t) => t.url === u)) trail.push({ name: decode(name), url: u }); };
    if (layout === "layouts/post.njk") add("Kitchen Stories", "/blog/");
    else if (url.startsWith("/portfolio/") && url !== "/portfolio/") add("Design Portfolio", "/portfolio/");
    let label = null;
    for (const item of nav.main) {
      for (const child of item.children || []) {
        if (child.url === url) { label = child.label; if (sectionHub[item.label] && sectionHub[item.label] !== url) add(item.label, sectionHub[item.label]); }
      }
      if (item.url === url) label = item.label;
    }
    add(label || title, url);
    return trail;
  });
  eleventyConfig.addFilter("niceDate", (d) =>
    new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
  );
  // Page speed (see README "Page speed"):
  // 1. Inline the stylesheet so it does not block the first paint.
  const cssPath = "src/assets/css/site.css";
  const inlineCss = () => fs.readFileSync(cssPath, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s*\n\s*/g, "\n").trim();
  eleventyConfig.addShortcode("inlineCss", inlineCss);
  // 2. YouTube embeds become a click-to-play thumbnail (no player, scripts or cookies until a visitor presses play).
  //    Add data-poster="/images/..." right after the class to use a custom cover image instead of YouTube's (e.g. /videos/).
  //    Add the class "video-live" to keep YouTube's own player (its title bar and thumbnail), e.g. on /pro-partners/.
  // 3. Iframes without a loading attribute get loading="lazy".
  // 4. On Netlify, large images get an 800px version for phones from Netlify's image service (local builds are unchanged).
  const onNetlify = !!process.env.NETLIFY;
  // FAQ structured data for pages built with the .sk-faq question list (e.g. /kitchen-remodeling-faqs/),
  // read from the questions and answers on the page so it always matches what visitors see.
  // Pages that already carry FAQPage data (the service-area pages) are left alone.
  eleventyConfig.addTransform("faqSchema", function (content) {
    if (!(this.page.outputPath || "").endsWith(".html") || !content.includes('class="sk-faq-answer"') || content.includes('"FAQPage"')) return content;
    const text = (h) => h
      .replace(/<a [^>]*>\s*Source:[^<]*<\/a>/g, "")
      .replace(/<\/(p|li|div)>|<br\s*\/?>/g, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"')
      .replace(/\s+/g, " ").trim();
    const qa = [...content.matchAll(/<summary>([\s\S]*?)<\/summary>\s*<div class="sk-faq-answer">([\s\S]*?)<\/div><\/details>/g)]
      .map(([, q, a]) => ({ "@type": "Question", name: text(q), acceptedAnswer: { "@type": "Answer", text: text(a) } }))
      .filter((x) => x.name && x.acceptedAnswer.text);
    if (!qa.length) return content;
    const ld = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qa };
    return content.replace("</head>", `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n</head>`);
  });
  // Lay out a featured gallery the way the browser will (CSS grid, dense auto-placement: the first photo
  // 2 columns x 2 rows, tall photos 1 x 2, the rest 1 x 1) and count empty cells above the last row.
  function gridHoles(spans, cols) {
    const occ = new Set(), key = (r, c) => r * 100 + c;
    let rows = 0;
    for (const [cs, rs] of spans) {
      for (let r = 0, placed = false; !placed; r++) {
        for (let c = 0; c + cs <= cols && !placed; c++) {
          let fits = true;
          for (let i = 0; i < rs && fits; i++) for (let j = 0; j < cs && fits; j++) if (occ.has(key(r + i, c + j))) fits = false;
          if (!fits) continue;
          for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) occ.add(key(r + i, c + j));
          rows = Math.max(rows, r + rs);
          placed = true;
        }
      }
    }
    let holes = 0;
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) if (!occ.has(key(r, c))) holes++;
    return holes;
  }
  // Which tall photos may run two rows at this column count: all of them, unless that leaves a gap;
  // then the fewest tall photos (latest first) show as normal tiles instead.
  function featuredTall(tall, cols) {
    const ports = tall.map((t, i) => (t && i > 0 ? i : -1)).filter((i) => i > 0);
    const spans = (set) => tall.map((t, i) => (i === 0 ? [2, 2] : [1, set.has(i) ? 2 : 1]));
    const ok = (set) => gridHoles(spans(set), cols) === 0;
    const all = new Set(ports), rev = [...ports].reverse();
    if (ok(all)) return all;
    for (const a of rev) { const s = new Set(all); s.delete(a); if (ok(s)) return s; }
    for (let x = 0; x < rev.length; x++) for (let y = x + 1; y < rev.length; y++) {
      const s = new Set(all); s.delete(rev[x]); s.delete(rev[y]); if (ok(s)) return s;
    }
    const s = new Set(all);
    for (const a of rev) { s.delete(a); if (ok(s)) return s; }
    return s;
  }
  eleventyConfig.addTransform("speed", function (content) {
    if (!(this.page.outputPath || "").endsWith(".html")) return content;
    // Featured galleries: tall photos run two rows ("tall3" at 3 columns, "tall2" at 2 on phones),
    // except where that would leave a gap in the grid; see featuredTall() below.
    content = content.replace(/<div class="gallery gallery--featured">([\s\S]*?)<\/div>/g, (m, inner) => {
      const items = inner.match(/<a class="gallery-item"[\s\S]*?<\/a>/g) || [];
      const tall = items.map((a) => { const d = a.match(/ width="(\d+)" height="(\d+)"/); return !!d && +d[2] > +d[1]; });
      const t3 = featuredTall(tall, 3), t2 = featuredTall(tall, 2);
      const out = items.map((a, i) => {
        const cls = [t3.has(i) && "tall3", t2.has(i) && "tall2"].filter(Boolean).join(" ");
        return cls ? a.replace('<a class="gallery-item"', `<a class="gallery-item ${cls}"`) : a;
      });
      return `<div class="gallery gallery--featured">${out.join("")}</div>`;
    });
    content = content.replace(
      /(<div class="video[^"]*"(?: data-poster="([^"]*)")?>)<iframe src="https:\/\/www\.youtube\.com\/embed\/([\w-]{11})([^"]*)" title="([^"]*)"[^>]*><\/iframe>/g,
      (m, open, poster, id, params, title) => open.includes("video-live") ? m :
        `${open}<a class="yt" href="https://www.youtube.com/watch?v=${id}" data-yt="${id}" data-params="${params}" target="_blank" rel="noopener">` +
        (poster
          ? `<img src="${poster}" alt="" width="1280" height="720" loading="lazy" decoding="async">`
          : `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="" width="480" height="360" loading="lazy" decoding="async">`) +
        `<span class="yt-play" aria-hidden="true"></span><span class="sr">Play video: ${title}</span></a>`
    );
    // GoHighLevel forms: form_embed.js must be running when the form finishes loading, or the form stays blank.
    // A cached form can load before the script does, so mark any form that loads first; the loader in
    // layouts/base.njk reloads those once the script is ready. They are not lazy-loaded, so their timing stays predictable.
    content = content.replace(/<iframe(?=[^>]*leadconnectorhq\.com\/widget\/form\/)/g,
      '<iframe data-ghl-form onload="if(!window.ghlFormReady)this.setAttribute(\'data-ghl-early\',\'\')"');
    // Booking and other embeds load only as they near the screen (forms at the top of a page still load at once).
    content = content.replace(/<iframe(?![^>]*\sloading=)(?![^>]*googletagmanager)(?![^>]*data-ghl-form)/g, '<iframe loading="lazy"');
    if (onNetlify) {
      content = content.replace(/<img src="(\/images\/[^"]+\.webp)"([^>]*?) width="(\d+)"/g, (m, src, mid, w) => {
        if (+w <= 900 || /srcset=/.test(mid)) return m;
        const resized = (px) => `/.netlify/images?url=${encodeURIComponent(src)}&amp;w=${px}`;
        // Images that carry their own "sizes" (gallery thumbnails) also get a 400px version.
        if (/\ssizes="/.test(mid)) return `<img src="${src}" srcset="${resized(400)} 400w, ${resized(800)} 800w, ${src} ${w}w"${mid} width="${w}"`;
        return `<img src="${src}" srcset="${resized(800)} 800w, ${src} ${w}w" sizes="(max-width: 800px) 100vw, 1200px"${mid} width="${w}"`;
      });
    }
    return content;
  });
  // On a non-production copy (see src/_data/build.js), also send a noindex header on every file,
  // so images and PDFs stay out of search results too. Netlify reads _headers from the publish folder.
  eleventyConfig.on("eleventy.after", async ({ dir, directories }) => {
    const { default: build } = await import("./src/_data/build.js");
    console.log("[noindex] " + (build.noindexSite ? "this copy is noindex; writing _headers" : "indexing allowed"));
    if (build.noindexSite) fs.writeFileSync(`${(directories || dir).output}/_headers`, "/*\n  X-Robots-Tag: noindex, nofollow\n");
  });
  eleventyConfig.addFilter("startsWith", (s, p) => String(s || "").startsWith(p));
  eleventyConfig.addFilter("year", () => String(new Date().getFullYear()));

  return {
    dir: { input: "src", output: "_site", includes: "_includes", data: "_data" },
    templateFormats: ["njk", "md", "11ty.js"],
    markdownTemplateEngine: false,
    htmlTemplateEngine: "njk",
  };
}
