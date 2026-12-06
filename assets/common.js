/* Shared by every page: menu, WhatsApp links, reveal-on-scroll, live settings */
(function () {
  "use strict";

  var S = window.SITE || {};
  var BUILT_NAME = S.name || "";

  /* ---------- helpers ---------- */

  // Every escaped text also gets English digits (٢ → 2), so the whole site uses one style
  window.esc = function (v) {
    return String(v == null ? "" : v)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x660); })
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };

  window.formatPrice = function (v) {
    if (v == null || v === "") return "";
    var n = typeof v === "number" ? v : Number(String(v).replace(/[^\d.]/g, ""));
    if (!isFinite(n)) return String(v);
    return n.toLocaleString("en-US") + " جنيه";
  };

  window.priceNumber = function (v) {
    var n = typeof v === "number" ? v : Number(String(v || "").replace(/[^\d.]/g, ""));
    return isFinite(n) && n > 0 ? n : null;
  };

  window.brandName = function () { return S.brand || S.latin || ""; };
  window.storeName = function () {
    return (window.SETTINGS && window.SETTINGS.storeName) || S.name || "";
  };

  window.waLink = function (text) {
    var msg = text || ("السلام عليكم، استفسار عن منتجات " + storeName());
    return "https://wa.me/" + (S.whatsapp || "") + "?text=" + encodeURIComponent(msg);
  };

  window.orderText = function (p, url) {
    var lines = ["السلام عليكم " + (S.emoji || ""), "استفسار عن: " + (p.name || "")];
    if (url) lines.push(url);
    return lines.join("\n");
  };
  window.orderLink = function (p, url) { return waLink(orderText(p, url)); };

  // Relative prefix back to the site root (product pages live under /p/<slug>/)
  window.rootPrefix = function () {
    return /\/p\/[^/]+\/?$/.test(location.pathname) ? "../../" : "";
  };

  /* ---------- UI bindings ---------- */

  function bindWhatsApp(root) {
    (root || document).querySelectorAll("a[data-wa]").forEach(function (a) {
      a.href = waLink(a.dataset.waText || "");
    });
  }
  window.bindWhatsApp = bindWhatsApp;

  // WhatsApp group invite links; a whole invite box hides when there's no link
  function bindGroup(link) {
    var url = link || S.group || "";
    document.querySelectorAll("[data-group]").forEach(function (a) {
      a.href = url || "#";
      var holder = a.closest("li") || (a.classList.contains("join") ? a : a.closest(".join")) || a;
      holder.hidden = !url;
    });
  }

  function bindYear() {
    document.querySelectorAll("[data-year]").forEach(function (el) {
      el.textContent = new Date().getFullYear();
    });
  }

  function bindNav() {
    var nav = document.getElementById("nav");
    var burger = document.getElementById("burger");
    var links = document.getElementById("navLinks");
    if (nav && !nav.classList.contains("is-stuck-fixed")) {
      var onScroll = function () { nav.classList.toggle("is-stuck", window.scrollY > 10); };
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
    }
    if (burger && links) {
      burger.addEventListener("click", function () {
        var open = document.body.classList.toggle("menu-open");
        burger.setAttribute("aria-expanded", String(open));
      });
      links.addEventListener("click", function (e) {
        if (e.target.closest("a")) {
          document.body.classList.remove("menu-open");
          burger.setAttribute("aria-expanded", "false");
        }
      });
    }
  }

  var io = null;
  window.observeReveal = function (root) {
    var items = (root || document).querySelectorAll(".reveal:not(.in)");
    if (!("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("in"); });
      return;
    }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var el = entry.target;
          setTimeout(function () { el.classList.add("in"); }, Number(el.dataset.delay || 0));
          io.unobserve(el);
        });
      }, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 });
    }
    items.forEach(function (el) { io.observe(el); });
  };

  /* ---------- store settings (elite_settings/store) ---------- */

  function decode(v) {
    if (!v || typeof v !== "object") return null;
    if ("stringValue" in v) return v.stringValue;
    if ("integerValue" in v) return Number(v.integerValue);
    if ("doubleValue" in v) return Number(v.doubleValue);
    if ("booleanValue" in v) return v.booleanValue;
    if ("timestampValue" in v) return Date.parse(v.timestampValue) || 0;
    if ("nullValue" in v) return null;
    if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode);
    if ("mapValue" in v) {
      var out = {}, f = v.mapValue.fields || {};
      for (var k in f) out[k] = decode(f[k]);
      return out;
    }
    return null;
  }

  function paragraphs(el, text) {
    el.innerHTML = String(text).split(/\n\s*\n/).map(function (p) {
      return "<p>" + esc(p.trim()).replace(/\n/g, "<br>") + "</p>";
    }).join("");
  }

  function renderStrip(s) {
    var el = document.getElementById("strip");
    if (!el) return;
    var tips = pickTips(s.tips);
    if (!tips.length) return;   // keep the built-in default line
    var spans = tips.map(function (t) { return "<span>" + esc(t.text) + "</span>"; }).join("");
    var track = el.querySelector(".strip__track");
    // One short line stays still; several lines scroll
    var still = tips.length === 1 && tips[0].text.length < 70;
    el.classList.toggle("strip--still", still);
    track.innerHTML = still ? spans : spans + spans + spans + spans;
  }

  function renderFaq(s) {
    var el = document.getElementById("faqList");
    if (!el || !Array.isArray(s.faq)) return;
    var list = s.faq.filter(function (f) { return f && f.q; });
    var sec = document.getElementById("faq");
    if (!list.length) { if (sec) sec.hidden = true; return; }
    if (sec) sec.hidden = false;
    el.innerHTML = list.map(function (f) {
      return "<details><summary>" + esc(f.q) + "</summary><p>" + esc(f.a || "").replace(/\n/g, "<br>") + "</p></details>";
    }).join("");
  }

  function renderAreas(s) {
    var areas = parseAreas(s.shippingRates || window.AREAS_FALLBACK);
    document.querySelectorAll("[data-areas]").forEach(function (ul) {
      ul.innerHTML = areas.map(function (a) {
        var fee = a.fee == null ? Number(s.shippingDefault || 0) : a.fee;
        return "<li><span>" + esc(a.name) + "</span><b>" + (fee > 0 ? esc(formatPrice(fee)) : "توصيل مجاني") + "</b></li>";
      }).join("");
    });
    var free = Number(s.freeShipOver || 0);
    document.querySelectorAll("[data-free-ship]").forEach(function (el) {
      el.textContent = free > 0 ? "توصيل مجاني للطلبات فوق " + formatPrice(free) : "";
      el.hidden = !(free > 0);
    });
  }

  window.applySettings = function (s) {
    if (!s) return;
    if (s.whatsapp) S.whatsapp = String(s.whatsapp).replace(/\D/g, "");
    if (!s.storeName && s.storeLatin) s.storeName = s.storeLatin;

    document.querySelectorAll("[data-txt]").forEach(function (el) {
      var v = s[el.dataset.txt];
      if (!v) return;
      if (el.hasAttribute("data-txt-html")) paragraphs(el, v);
      else el.textContent = v;
    });

    if (s.storeName) {
      document.querySelectorAll("[data-brand]").forEach(function (el) { el.textContent = s.storeName; });
    }
    if (s.storeName) {
      document.querySelectorAll("[data-about-link]").forEach(function (a) { a.textContent = "عن " + s.storeName; });
      document.querySelectorAll("[data-store-name]").forEach(function (el) { el.textContent = s.storeName; });
      if (BUILT_NAME && document.title.indexOf(BUILT_NAME) > -1) {
        document.title = document.title.split(BUILT_NAME).join(s.storeName);
      }
      S.name = s.storeName;
    }

    [["instagram", s.instagram], ["facebook", s.facebook], ["tiktok", s.tiktok]].forEach(function (pair) {
      document.querySelectorAll("[data-social=" + pair[0] + "]").forEach(function (a) {
        a.href = pair[1] || "#";
        (a.closest("li") || a).hidden = !pair[1];
      });
    });

    // Payment: cash on delivery (on unless switched off) + Vodafone Cash number
    var cod = s.codEnabled !== false;
    var voda = s.vodafone == null ? (S.vodafone || "") : s.vodafone;
    document.querySelectorAll("[data-pay-row=cod]").forEach(function (r) { r.hidden = !cod; });
    document.querySelectorAll("[data-pay-vodafone]").forEach(function (b) {
      b.textContent = voda;
      (b.closest("[data-pay-row]") || b).hidden = !voda;
    });
    // InstaPay: shown while enabled, even before its number is set
    var insta = s.instapayEnabled !== false;
    document.querySelectorAll("[data-pay-row=instapay]").forEach(function (r) { r.hidden = !insta; });
    document.querySelectorAll("[data-pay-instapay]").forEach(function (b) {
      b.textContent = s.instapay ? s.instapay : (b.closest("label") ? "" : "الرقم بنبعتهولك على واتساب");
    });
    document.querySelectorAll("[data-copy-instapay]").forEach(function (c) { c.hidden = !s.instapay; });
    document.querySelectorAll("[data-pay-note]").forEach(function (n) {
      if (s.payNote) n.textContent = s.payNote;
      n.hidden = !n.textContent.trim();
    });

    bindGroup(s.groupLink);
    renderStrip(s);
    renderFaq(s);
    renderAreas(s);
    bindWhatsApp();
    document.dispatchEvent(new CustomEvent("settings:ready", { detail: s }));
  };

  function loadSettings() {
    var cfg = window.firebaseConfig;
    if (!cfg || !cfg.projectId || !cfg.apiKey || !window.fetch) return;
    var url = "https://firestore.googleapis.com/v1/projects/" + cfg.projectId +
      "/databases/(default)/documents/" + S.col.settings + "/store?key=" + cfg.apiKey;

    fetch(url)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (doc) {
        var out = {};
        if (doc && doc.fields) for (var k in doc.fields) out[k] = decode(doc.fields[k]);
        window.SETTINGS = out;
        applySettings(out);
      })
      .catch(function () {
        window.SETTINGS = {};
        applySettings({});
      });
  }

  function bindCopy() {
    document.addEventListener("click", function (e) {
      var btn = e.target.closest(".pay__copy");
      if (!btn) return;
      var target = btn.parentElement.querySelector("b");
      var text = target ? target.textContent.trim() : "";
      var digits = text.match(/\+?\d[\d\s]{7,}\d/);
      var value = digits ? digits[0].replace(/\s/g, "") : text;
      if (!value || !navigator.clipboard) return;
      navigator.clipboard.writeText(value).then(function () {
        var was = btn.textContent;
        btn.textContent = "اتنسخ ✓";
        btn.classList.add("done");
        setTimeout(function () { btn.textContent = was; btn.classList.remove("done"); }, 1600);
      });
    });
  }

  function boot() {
    bindWhatsApp();
    bindGroup();
    bindYear();
    bindNav();
    bindCopy();
    observeReveal();
    loadSettings();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
