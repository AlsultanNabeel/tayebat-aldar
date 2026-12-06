/**
 * Builds a static copy of the catalog so Google (and WhatsApp previews) can read it:
 *   - one HTML page per product under /p/<slug>/
 *   - base64 images → real .jpg files under /assets/products/
 *   - product cards injected into index.html between BUILD:PRODUCTS markers
 *   - sitemap.xml
 *
 * Reads Firestore through the REST API with the public web key (reads are public
 * by the rules), so GitHub needs no secret.
 *
 *   node scripts/prerender.mjs
 */

import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_PRODUCTS = path.join(ROOT, "p");
const OUT_IMAGES = path.join(ROOT, "assets", "products");

/* site-config.js + render.js run here too, so the build and the browser share
   the same slugify and the same card markup. */
const W = {};
for (const f of ["site-config.js", "assets/render.js"]) {
  new Function("window", await readFile(path.join(ROOT, f), "utf8"))(W);
}
const SITE = W.SITE;
const R = W.render;
const { esc, money, num, t } = R;

let STORE = {
  whatsapp: SITE.whatsapp,
  storeName: SITE.name,
  storeLatin: SITE.latin,
  tagline: SITE.tagline,
  deliveryText: "كل الطلبات بتوصل تاني يوم. اطلب النهارده وتستلم بكرة طازة.",
  areas: W.parseAreas(W.AREAS_FALLBACK).map((a) => a.name)
};

/* ------------------------------------------------------------------ firestore */

function decodeValue(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue) || 0;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields || {});
  return null;
}
function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = decodeValue(v);
  return out;
}

async function getJson(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

let BASE = "", KEY = "";

async function fetchCollection(collectionPath) {
  const docs = [];
  let token = "";
  do {
    const data = await getJson(`${BASE}/${collectionPath}?key=${KEY}&pageSize=300${token ? `&pageToken=${token}` : ""}`);
    for (const doc of data.documents || []) docs.push({ id: doc.name.split("/").pop(), ...decodeFields(doc.fields) });
    token = data.nextPageToken || "";
  } while (token);
  return docs;
}

// Hidden docs are unreadable by the rules, so the query must filter published itself
async function fetchPublished(collectionId) {
  const docs = [];
  const PAGE = 200;
  for (let offset = 0; ; offset += PAGE) {
    const rows = await getJson(`${BASE}:runQuery?key=${KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: { fieldFilter: { field: { fieldPath: "published" }, op: "EQUAL", value: { booleanValue: true } } },
          orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
          offset, limit: PAGE
        }
      })
    });
    let got = 0;
    for (const row of rows) {
      if (!row.document) continue;
      got++;
      docs.push({ id: row.document.name.split("/").pop(), ...decodeFields(row.document.fields) });
    }
    if (got < PAGE) break;
  }
  return docs;
}

async function writeImage(dataUrl, filename) {
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(String(dataUrl || ""));
  if (!m) return null;
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length) return null;
  await writeFile(path.join(OUT_IMAGES, filename), buf);
  return `assets/products/${filename}`;
}

/* ------------------------------------------------------------------ templates */

const WA_SVG = (await readFile(path.join(ROOT, "index.html"), "utf8")).match(/<svg viewBox="0 0 24 24"[\s\S]*?<\/svg>/)?.[0] || "";

function head({ title, desc, url, image, prefix, extra = "" }) {
  return `<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#F6F1E6">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="${esc(STORE.storeName)}">
<meta property="og:locale" content="ar_EG">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
${extra}
<link rel="icon" href="${prefix}assets/favicon.png" type="image/png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${esc(SITE.fonts)}" rel="stylesheet">
<link rel="stylesheet" href="${prefix}assets/style.css">`;
}

function nav(prefix) {
  return `<nav class="nav is-stuck" id="nav">
  <a href="${prefix}" class="nav__brand"><img src="${prefix}assets/logo.png" alt="" width="46" height="46"><span data-brand>${esc(STORE.storeName)}</span></a>
  <div class="nav__links" id="navLinks">
    <a href="${prefix}#offers">العروض</a>
    <a href="${prefix}#catalog">المنتجات</a>
    <a href="${prefix}#delivery">التوصيل والدفع</a>
    <a href="${prefix}order.html">تتبّع طلبك</a>
  </div>
  <button type="button" class="nav__cart" data-cart-open>السلة <b data-cart-count hidden></b></button>
  <button class="nav__burger" id="burger" aria-label="القائمة" aria-expanded="false"><i></i><i></i><i></i></button>
</nav>`;
}

function foot(prefix) {
  return `<footer class="foot">
  <div class="wrap">
    <div class="foot__top">
      <div>
        <div class="foot__brand"><img src="${prefix}assets/logo.png" alt="" width="54" height="54"><span data-brand>${esc(STORE.storeName)}</span></div>
        <p>${esc(STORE.tagline)}</p>
      </div>
      <div><h4>روابط</h4><ul>
        <li><a href="${prefix}#catalog">المنتجات</a></li>
        <li><a href="${prefix}#delivery">التوصيل والدفع</a></li>
        <li><a href="${prefix}order.html">تتبّع طلبك</a></li>
      </ul></div>
      <div><h4>تواصل</h4><ul><li><a data-wa href="https://wa.me/${STORE.whatsapp}" target="_blank" rel="noopener">واتساب</a></li>
        <li><a data-group href="${esc(SITE.group || "#")}" target="_blank" rel="noopener">💬 جروب الواتساب</a></li></ul></div>
    </div>
    <div class="foot__bottom"><span>© <span data-year></span> <span data-store-name>${esc(STORE.storeName)}</span></span><span>6 أكتوبر، مصر</span></div>
  </div>
</footer>
<a class="wa-float" data-wa href="https://wa.me/${STORE.whatsapp}" target="_blank" rel="noopener" aria-label="واتساب">${WA_SVG}</a>`;
}

/* Product detail — shared by the build and 404.html (live fallback) via window.productDetail */
function detail(p, images, prefix) {
  const gallery = images.length
    ? `<div class="pd__main"><img id="pdMain" src="${prefix}${images[0]}" alt="${esc(p.name)}" width="900" height="900" fetchpriority="high"></div>` +
      (images.length > 1
        ? `<div class="pd__thumbs">${images.map((src, i) =>
            `<button type="button" data-src="${prefix}${src}" aria-current="${i === 0}" aria-label="صورة ${i + 1}"><img src="${prefix}${src}" alt="" loading="lazy"></button>`).join("")}</div>`
        : "")
    : `<div class="pd__main"><span class="card__empty">${esc(p.emoji || SITE.brand)}</span></div>`;

  const meta = [
    p.category ? `<div><dt>القسم</dt><dd>${esc(p.category)}</dd></div>` : "",
    `<div><dt>التوفّر</dt><dd>${p.stock === "out" ? "خلصت الكمية" : "متوفّر"}</dd></div>`,
    p.schedule ? `<div><dt>مواعيد التوصيل</dt><dd>${t(p.schedule)}</dd></div>` : "",
    p.minQty > 1 ? `<div><dt>أقل طلب</dt><dd>${num(p.minQty)} ${t(p.unit)}</dd></div>` : "",
    `<div><dt>التوصيل</dt><dd>${esc(STORE.areas.join("، "))} — 6 أكتوبر</dd></div>`,
    `<div><dt>الدفع</dt><dd>كاش عند الاستلام، محفظة إلكترونية، أو إنستا باي</dd></div>`
  ].join("");

  const url = `${SITE.url}/p/${encodeURIComponent(p.slug)}/`;
  const buy = R.buyBox({
    id: p.id, type: "p", name: p.name, price: p.price, unit: p.unit, min: p.minQty,
    max: typeof p.qty === "number" ? p.qty : null, out: p.stock === "out",
    thumb: images[0] ? prefix + images[0] : "", emoji: p.emoji, slug: p.slug, schedule: p.schedule
  }).replace('class="card__actions"', 'class="card__actions pd__buy"');
  const ask = `السلام عليكم، استفسار عن ${p.name}\n${url}`;

  return `<article class="pd">
    <div class="pd__gallery">${gallery}</div>
    <div>
      <nav class="pd__crumb"><a href="${prefix}">الرئيسية</a> ← <a href="${prefix}#catalog">المنتجات</a>${p.category ? ` ← ${esc(p.category)}` : ""}</nav>
      <h1>${t(p.name)}</h1>
      <div class="pd__price"><span class="price__now">${money(p.price)}</span>${p.compareAt > p.price ? `<del class="price__was">${money(p.compareAt)}</del>` : ""}${p.unit ? `<span class="price__unit">لكل ${t(p.unit)}</span>` : ""}</div>
      ${p.note ? `<p class="pd__note">${t(p.note)}</p>` : ""}
      ${p.desc ? `<p class="pd__desc">${t(p.desc)}</p>` : ""}
      ${buy}
      <a class="btn btn--wa btn--block" style="margin-top:10px;" data-wa data-wa-text="${esc(ask)}" href="https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(ask)}" target="_blank" rel="noopener">استفسار على واتساب</a>
      <dl class="pd__meta" style="margin-top:22px;">${meta}</dl>
    </div>
  </article>`;
}

function productPage(p, all) {
  const prefix = "../../";
  const url = `${SITE.url}/p/${encodeURIComponent(p.slug)}/`;
  const image = p.images[0] ? `${SITE.url}/${p.images[0]}` : `${SITE.url}/assets/og-cover.jpg`;
  const desc = (p.desc || `${p.name} من ${STORE.storeName} — ${money(p.price)}${p.unit ? " / " + p.unit : ""}. توصيل في 6 أكتوبر والدفع عند الاستلام.`)
    .replace(/\s+/g, " ").slice(0, 170);

  const related = all.filter((o) => o.id !== p.id).slice(0, 4);
  const relatedHtml = related.length
    ? `<section class="section section--cream section--tight"><div class="wrap">
        <div class="shead"><span class="eyebrow">كمان من عندنا</span><h2>ممكن يعجبك كمان</h2></div>
        <div class="grid">${related.map((o, i) => R.cardHtml(o, i, prefix)).join("")}</div>
      </div></section>`
    : "";

  const jsonld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product", "@id": `${url}#product`, name: p.name, description: desc,
        image: p.images.length ? p.images.map((s) => `${SITE.url}/${s}`) : [image],
        ...(p.category ? { category: p.category } : {}),
        brand: { "@type": "Brand", name: STORE.storeLatin },
        offers: {
          "@type": "Offer", url, price: String(p.price), priceCurrency: SITE.currency,
          availability: p.stock === "out" ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
          seller: { "@type": "Organization", name: STORE.storeName },
          areaServed: { "@type": "City", name: SITE.city }
        }
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "الرئيسية", item: `${SITE.url}/` },
          { "@type": "ListItem", position: 2, name: "المنتجات", item: `${SITE.url}/#catalog` },
          { "@type": "ListItem", position: 3, name: p.name, item: url }
        ]
      }
    ]
  };

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
${head({
  title: `${p.name} | ${STORE.storeName}`, desc, url, image, prefix,
  extra: `<meta property="product:price:amount" content="${p.price}">\n<meta property="product:price:currency" content="${SITE.currency}">\n<script type="application/ld+json">${JSON.stringify(jsonld)}</script>`
})}
</head>
<body>
${nav(prefix)}
<main class="wrap">
  ${detail(p, p.images, prefix)}
</main>
${relatedHtml}
${foot(prefix)}
<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js"></script>
<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js"></script>
<script src="${prefix}firebase-config.js"></script>
<script src="${prefix}site-config.js"></script>
<script src="${prefix}assets/common.js"></script>
<script src="${prefix}assets/render.js"></script>
<script src="${prefix}assets/cart.js"></script>
<script src="${prefix}assets/product.js"></script>
</body>
</html>
`;
}

function normProduct(d) {
  return {
    id: d.id,
    name: d.name || "",
    price: Number(d.price) || 0,
    compareAt: Number(d.compareAt) || 0,
    unit: d.unit || "",
    minQty: Math.max(1, Number(d.minQty) || 1),
    note: d.note || "",
    schedule: d.schedule || "",
    emoji: d.emoji || "",
    desc: d.desc || "",
    category: (d.category || "").trim(),
    stock: d.stock === "out" ? "out" : "in",
    qty: typeof d.qty === "number" ? d.qty : null,
    slug: (d.slug || "").trim(),
    thumb: d.thumb || "",
    imageCount: typeof d.imageCount === "number" ? d.imageCount : 0,
    order: typeof d.order === "number" ? d.order : 9999,
    featured: d.featured === true,
    createdAt: d.createdAt || 0,
    updatedAt: d.updatedAt || 0
  };
}

/* ------------------------------------------------------------------ main */

async function main() {
  const cfg = await readFile(path.join(ROOT, "firebase-config.js"), "utf8");
  const projectId = /projectId:\s*"([^"]+)"/.exec(cfg)?.[1];
  KEY = /apiKey:\s*"([^"]+)"/.exec(cfg)?.[1];
  if (!projectId || !KEY) throw new Error("firebase-config.js: projectId/apiKey not found");
  BASE = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;

  try {
    const s = decodeFields((await getJson(`${BASE}/${SITE.col.settings}/store?key=${KEY}`)).fields);
    STORE = {
      whatsapp: String(s.whatsapp || STORE.whatsapp).replace(/\D/g, ""),
      storeName: s.storeName || s.storeLatin || STORE.storeName,
      storeLatin: s.storeLatin || STORE.storeLatin,
      tagline: s.heroTagline || STORE.tagline,
      deliveryText: s.deliveryText || STORE.deliveryText,
      areas: s.shippingRates ? W.parseAreas(s.shippingRates).map((a) => a.name) : STORE.areas
    };
  } catch {
    console.warn("! no settings document yet — using fallbacks");
  }

  const products = (await fetchPublished(SITE.col.products))
    .map(normProduct)
    .filter((p) => p.name)
    .sort((a, b) => (a.order !== b.order ? a.order - b.order : b.createdAt - a.createdAt));
  console.log(`→ ${products.length} published products`);

  await rm(OUT_PRODUCTS, { recursive: true, force: true });
  await rm(OUT_IMAGES, { recursive: true, force: true });
  await mkdir(OUT_PRODUCTS, { recursive: true });
  await mkdir(OUT_IMAGES, { recursive: true });

  for (const p of products) {
    p.slug = p.slug || W.slugify(p.name, p.id);
    p.images = [];
    if (p.imageCount > 0) {
      try {
        const assets = await fetchCollection(`${SITE.col.products}/${p.id}/assets`);
        assets.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        let n = 0;
        for (const a of assets) {
          const w = await writeImage(a.data, `${p.id}-${++n}.jpg`);
          if (w) p.images.push(w);
        }
      } catch (err) {
        console.warn(`  ! images for ${p.id}: ${err.message}`);
      }
    }
    if (!p.images.length) {
      const c = await writeImage(p.thumb, `${p.id}.jpg`);
      if (c) p.images.push(c);
    }
    // Cards use the small cover; the page uses the full images
    p.cover = (await writeImage(p.thumb, `${p.id}-card.jpg`)) || p.images[0] || "";
  }

  for (const p of products) {
    const dir = path.join(OUT_PRODUCTS, p.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "index.html"), productPage(p, products), "utf8");
  }

  let index = await readFile(path.join(ROOT, "index.html"), "utf8");
  const cards = products.length
    ? products.map((p, i) => R.cardHtml(p, i, "")).join("\n        ")
    : `<p class="state">المنتجات جاية قريب.</p>`;
  index = index.replace(/(<!-- BUILD:PRODUCTS -->)[\s\S]*?(<!-- \/BUILD:PRODUCTS -->)/, `$1\n        ${cards}\n        $2`);
  const hero = R.heroHtml(products, "");
  if (hero) index = index.replace(/(<!-- BUILD:HERO -->)[\s\S]*?(<!-- \/BUILD:HERO -->)/, `$1<div class="hero__grid">${hero}</div>$2`);
  const sig = products.map((p) => `${p.id}:${p.updatedAt || p.createdAt}`).join(",");
  index = index.replace(/<div class="grid" id="grid"[^>]*>/, `<div class="grid" id="grid" data-sig="${esc(sig)}">`);

  const NAME = STORE.storeName;
  const seo =
    `<!-- BUILD:SEO -->\n` +
    `<title>${esc(NAME)} | ${esc(SITE.headline)}</title>\n` +
    `<meta name="description" content="${esc(NAME)} — ${esc(SITE.description)}">\n` +
    `<meta property="og:site_name" content="${esc(NAME)}">\n` +
    `<meta property="og:title" content="${esc(NAME)} | ${esc(SITE.ogHeadline)}">\n` +
    `<meta property="og:description" content="${esc(SITE.ogDescription)}">\n` +
    `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": ["LocalBusiness", "Bakery"], "@id": `${SITE.url}/#org`, name: NAME, alternateName: STORE.storeLatin,
          url: `${SITE.url}/`, description: SITE.about, image: `${SITE.url}/assets/logo.png`,
          telephone: `+${STORE.whatsapp}`, priceRange: "EGP",
          address: { "@type": "PostalAddress", addressLocality: SITE.city, addressCountry: "EG" },
          areaServed: STORE.areas.map((a) => ({ "@type": "Place", name: `${a}، 6 أكتوبر` }))
        },
        { "@type": "WebSite", "@id": `${SITE.url}/#site`, url: `${SITE.url}/`, name: NAME, inLanguage: "ar", publisher: { "@id": `${SITE.url}/#org` } }
      ]
    })}</script>\n` +
    `<!-- /BUILD:SEO -->`;
  index = index.replace(/<!-- BUILD:SEO -->[\s\S]*?<!-- \/BUILD:SEO -->/, seo);

  const itemList = {
    "@context": "https://schema.org", "@type": "ItemList", name: `منتجات ${NAME}`,
    numberOfItems: products.length,
    itemListElement: products.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE.url}/p/${encodeURIComponent(p.slug)}/`, name: p.name }))
  };
  index = index.replace(/<!-- BUILD:JSONLD -->[\s\S]*?(?=<\/head>)/, `<!-- BUILD:JSONLD -->\n<script type="application/ld+json">${JSON.stringify(itemList)}</script>\n`);
  await writeFile(path.join(ROOT, "index.html"), index, "utf8");

  const today = new Date().toISOString().slice(0, 10);
  const urls = [`${SITE.url}/`, ...products.map((p) => `${SITE.url}/p/${encodeURIComponent(p.slug)}/`)];
  await writeFile(
    path.join(ROOT, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      urls.map((u, i) => `  <url><loc>${u}</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>${i ? "0.8" : "1.0"}</priority></url>`).join("\n") +
      `\n</urlset>\n`,
    "utf8"
  );

  console.log(`✓ built ${products.length} product pages`);
}

main().catch((err) => {
  console.error("✗ build failed:", err.message);
  process.exit(1);
});
