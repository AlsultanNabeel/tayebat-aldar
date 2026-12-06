// ============================================================================
// Everything that identifies this store lives here.
//
// Texts, WhatsApp, payment, delivery areas, offers, the daily strip and the FAQ
// are all edited from the admin panel (Settings) and stored in Firestore. The
// values below are only fallbacks shown if the database doesn't answer.
// ============================================================================

window.SITE = {
  // Identity
  name: "طيبات الدار",
  latin: "Tayebat Al Dar",
  brand: "طيبات الدار",      // shown instead of a photo when a product has none
  emoji: "🫒",               // first line of WhatsApp messages
  tagline: "خبز حبة كاملة صحي، وأفوكادو وفواكه مختارة — توصيل لحد بابك في 6 أكتوبر.",

  // Google / WhatsApp preview texts. The store name is prefixed at build time.
  headline: "خبز صحي وفواكه طازة — توصيل في 6 أكتوبر",
  ogHeadline: "خبز حبة كاملة وأفوكادو وفواكه طازة",
  description: "خبز حبة كاملة صحي، أفوكادو بجودة عالية وسعر منافس، تفاح وجوافة ورمان. توصيل لكل 6 أكتوبر من 30 لـ 50 جنيه حسب المنطقة. الدفع كاش عند الاستلام، أو محفظة إلكترونية، أو إنستا باي.",
  ogDescription: "خبز حبة كاملة صحي وفواكه طازة، توصيل في 6 أكتوبر والدفع عند الاستلام.",
  about: "خبز صحي وفواكه طازة في 6 أكتوبر",
  city: "6th of October City",

  // Links
  url: "https://alsultannabeel.github.io/tayebat-aldar",
  base: "/tayebat-aldar",
  fonts: "https://fonts.googleapis.com/css2?family=Readex+Pro:wght@300;400;500;600;700&family=Aref+Ruqaa:wght@700&display=swap",

  // Contact (fallbacks — real values come from the admin panel)
  whatsapp: "201096945066",
  group: "https://chat.whatsapp.com/LZlMZZ9vn4F37nZmiqexP9",   // WhatsApp group invite (Settings → التواصل)
  vodafone: "01096945066",
  currency: "EGP",

  // Order number prefix — must differ from the other stores on this Firebase
  orderPrefix: "TD",

  // All stores share one Firebase project; each has its own collections
  col: {
    products: "elite_products",
    offers: "elite_offers",
    settings: "elite_settings",
    orders: "elite_orders",
    private: "elite_private"   // admin-only: purchase prices, order costs
  }
};

// Fallback delivery areas (real list + fees come from Settings → Delivery)
window.AREAS_FALLBACK = "غرب سوميد=30\nالمتميز=30\nالحي الأول=40\nالحي الثاني=40\nالحي الثالث=40\nالحي الرابع=40\nالحي الخامس=40\nالحي السادس=50\nالحي السابع=50\nالحي الثامن=50\nالحي التاسع=50\nالحي العاشر=50\nالحي الحادي عشر=50\nالحي الثاني عشر=50";

window.orderNumber = function (id) {
  return (window.SITE.orderPrefix || "TD") + "-" + String(id || "").slice(-6).toUpperCase();
};

// The build script reads this file too, so the browser and the build share one slugify
window.slugify = function (name, id) {
  const base = String(name || "")
    .trim()
    .replace(/[ً-ْٰ]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  const suffix = String(id || "").slice(0, 6);
  return (base ? base + "-" + suffix : suffix) || "product";
};

// "3 كيلو", "5 رغيف" — unit text comes from the product
window.qtyLabel = function (qty, unit) {
  return Number(qty || 0).toLocaleString("en-US") + (unit ? " " + unit : "");
};

// Parse "name=fee" lines into { name: fee }
window.parseAreas = function (text) {
  const out = [];
  String(text || "").split(/\n+/).forEach(function (line) {
    const m = /^\s*(.+?)\s*(?:[=:]\s*(\d+))?\s*$/.exec(line);
    if (m && m[1]) out.push({ name: m[1].trim(), fee: m[2] ? Number(m[2]) : null });
  });
  return out;
};

// Is an offer live right now? (startsAt/endsAt are millis or null)
window.offerLive = function (o, now) {
  now = now || Date.now();
  if (!o || o.published === false) return false;
  if (o.startsAt && now < o.startsAt) return false;
  if (o.endsAt && now >= o.endsAt) return false;
  return true;
};

// Daily strip: today's dated items; otherwise undated items; otherwise the latest past dated one
window.pickTips = function (tips, today) {
  const list = (Array.isArray(tips) ? tips : []).filter(function (t) { return t && t.text; });
  today = today || new Date().toISOString().slice(0, 10);
  const dated = list.filter(function (t) { return t.date; });
  const todays = dated.filter(function (t) { return t.date === today; });
  if (todays.length) return todays;
  const undated = list.filter(function (t) { return !t.date; });
  if (undated.length) return undated;
  const past = dated.filter(function (t) { return t.date < today; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  return past.length ? [past[0]] : [];
};
