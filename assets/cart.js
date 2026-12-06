/* Cart — kept in the browser (localStorage), works on every page.
   A line is a product (type "p") or an offer (type "o"). */
(function () {
  "use strict";

  var KEY = "elite.cart.v1";
  var items = [];

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || "[]");
      items = Array.isArray(raw) ? raw.filter(function (i) { return i && i.id && i.qty > 0; }) : [];
    } catch (e) { items = []; }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {}
    paint();
    document.dispatchEvent(new CustomEvent("cart:change"));
  }

  window.cartItems = function () { return items.slice(); };
  window.cartCount = function () { return items.length; };
  window.cartSubtotal = function () {
    return items.reduce(function (n, i) { return n + (Number(i.price) || 0) * i.qty; }, 0);
  };
  window.cartClear = function () { items = []; save(); };
  // Replace lines after re-checking prices against the database (checkout)
  window.cartReplace = function (list) { items = list.filter(function (i) { return i && i.qty > 0; }); save(); };

  function find(type, id) {
    for (var i = 0; i < items.length; i++) if (items[i].type === type && items[i].id === id) return items[i];
    return null;
  }

  window.cartAdd = function (p, qty) {
    var type = p.type === "o" ? "o" : "p";
    var min = Math.max(1, Number(p.minQty) || 1);
    var max = typeof p.max === "number" && p.max >= 0 ? p.max : null;
    var found = find(type, p.id);
    var want = (found ? found.qty : 0) + Math.max(qty || min, found ? 1 : min);
    if (max !== null && want > max) want = max;
    if (want < min) return false;

    if (found) { found.qty = want; found.max = max; found.price = Number(p.price) || found.price; }
    else items.push({
      type: type, id: p.id, name: p.name, price: Number(p.price) || 0,
      unit: p.unit || "", minQty: min, max: max,
      thumb: p.thumb || "", emoji: p.emoji || "", slug: p.slug || "", schedule: p.schedule || "", qty: want
    });
    save();
    toast(p.name);
    return true;
  };

  function setQty(idx, qty) {
    var it = items[idx];
    if (!it) return;
    if (typeof it.max === "number" && it.max >= 0 && qty > it.max) qty = it.max;
    if (qty < (it.minQty || 1)) items.splice(idx, 1);
    else it.qty = qty;
    save();
  }

  /* ---------------- drawer ---------------- */

  var el = {};

  function ensureDom() {
    if (el.root) return;
    var wrap = document.createElement("div");
    wrap.innerHTML =
      '<div class="cart" id="cartDrawer" hidden>' +
        '<div class="cart__scrim" data-cart-close></div>' +
        '<aside class="cart__panel" role="dialog" aria-label="السلة">' +
          '<header class="cart__head"><h2>السلة</h2>' +
          '<button type="button" class="cart__x" data-cart-close aria-label="إغلاق">✕</button></header>' +
          '<div class="cart__body" id="cartBody"></div>' +
          '<footer class="cart__foot" id="cartFoot"></footer>' +
        "</aside>" +
      "</div>";
    el.root = wrap.firstChild;
    document.body.appendChild(el.root);
    el.body = document.getElementById("cartBody");
    el.foot = document.getElementById("cartFoot");

    el.root.addEventListener("click", function (e) {
      if (e.target.closest("[data-cart-close]")) { close(); return; }
      var minus = e.target.closest("[data-minus]");
      var plus = e.target.closest("[data-plus]");
      var rm = e.target.closest("[data-rm]");
      if (minus) setQty(Number(minus.dataset.minus), items[Number(minus.dataset.minus)].qty - 1);
      else if (plus) setQty(Number(plus.dataset.plus), items[Number(plus.dataset.plus)].qty + 1);
      else if (rm) setQty(Number(rm.dataset.rm), 0);
    });
  }

  function open() { ensureDom(); paint(); el.root.hidden = false; document.body.classList.add("cart-open"); hideToast(); }
  function close() { if (el.root) el.root.hidden = true; document.body.classList.remove("cart-open"); }
  window.cartOpen = open;

  function media(i) {
    if (i.thumb) return '<img src="' + esc(i.thumb) + '" alt="">';
    if (i.emoji) return esc(i.emoji);
    return '<span class="cart__ph">' + esc(brandName()) + "</span>";
  }
  window.cartMedia = media;

  /* Bottom bar while the cart has items: big, clear "complete order" button
     (people often don't know where to go after adding — especially older customers) */
  var bar = null;
  function paintBar(n) {
    var onCheckout = /checkout\.html/.test(location.pathname);
    if (!bar && n && !onCheckout) {
      bar = document.createElement("div");
      bar.className = "cartbar";
      document.body.appendChild(bar);
      bar.addEventListener("click", function (e) { if (e.target.closest("[data-bar-cart]")) { e.preventDefault(); open(); } });
    }
    if (!bar) return;
    var show = n > 0 && !onCheckout;
    bar.hidden = !show;
    document.body.classList.toggle("has-cartbar", show);
    if (!show) return;
    bar.innerHTML =
      '<button type="button" class="cartbar__info" data-bar-cart>🛒 <b>' + n + (n === 1 ? " صنف" : " أصناف") + "</b> · " + esc(formatPrice(cartSubtotal())) + "</button>" +
      '<a class="cartbar__go" href="' + rootPrefix() + 'checkout.html">إتمام الطلب ←</a>';
  }

  function paint() {
    var n = cartCount();
    paintBar(n);
    document.querySelectorAll("[data-cart-count]").forEach(function (b) {
      b.textContent = n ? String(n) : "";
      b.hidden = !n;
    });
    if (!el.body) return;
    var base = rootPrefix();

    if (!items.length) {
      el.body.innerHTML = '<p class="cart__empty">السلة فاضية.</p>';
      el.foot.innerHTML = '<a class="btn btn--ghost btn--block" href="' + base + '#catalog" data-cart-close>تسوّق المنتجات</a>';
      return;
    }

    el.body.innerHTML = items.map(function (i, idx) {
      var atMax = typeof i.max === "number" && i.max >= 0 && i.qty >= i.max;
      return '<div class="cart__item">' +
        '<div class="cart__media">' + media(i) + "</div>" +
        '<div class="cart__info">' +
          '<div class="cart__name">' + esc(i.name) + "</div>" +
          '<div class="cart__price">' + esc(formatPrice(i.price * i.qty)) +
            (i.unit ? ' <small class="cart__size">(' + esc(formatPrice(i.price)) + " / " + esc(i.unit) + ")</small>" : "") + "</div>" +
          '<div class="cart__qty">' +
            '<span class="stepper"><button type="button" data-minus="' + idx + '" aria-label="أقل">−</button>' +
            "<span>" + esc(qtyLabel(i.qty, "")) + "</span>" +
            '<button type="button" data-plus="' + idx + '" aria-label="أكتر"' + (atMax ? " disabled" : "") + ">+</button></span>" +
            (i.unit ? '<small class="cart__size">' + esc(i.unit) + "</small>" : "") +
            '<button type="button" class="cart__rm" data-rm="' + idx + '">حذف</button>' +
          "</div>" +
        "</div>" +
      "</div>";
    }).join("");

    el.foot.innerHTML =
      '<div class="cart__sum"><span>المجموع</span><b>' + esc(formatPrice(cartSubtotal())) + "</b></div>" +
      '<small class="cart__hint">التوصيل بيتحسب حسب المنطقة في الخطوة الجاية.</small>' +
      '<a class="btn btn--solid btn--block" href="' + base + 'checkout.html">إتمام الطلب</a>';
  }

  /* ---------------- "added" toast ---------------- */

  var toastEl = null, toastT = null;
  function toast(name) {
    if (document.body.classList.contains("cart-open")) return;
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "cart__toast";
      toastEl.setAttribute("role", "status");
      document.body.appendChild(toastEl);
      toastEl.addEventListener("click", function (e) { if (e.target.closest("button")) open(); });
    }
    toastEl.innerHTML = "<span>اتضاف " + esc(name) + " ✓</span><button type=\"button\">عرض السلة</button>";
    toastEl.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(hideToast, 3200);
  }
  function hideToast() { if (toastEl) toastEl.hidden = true; }

  /* ---------------- quantity steppers + add buttons ----------------
     Markup: <div data-buy data-min="1" data-max=""> .stepper [data-step=-1|1] span[data-q] ... [data-add] </div> */

  function buyQty(box) {
    var q = box.querySelector("[data-q]");
    return q ? Number(q.dataset.q) || 1 : Number(box.dataset.min) || 1;
  }

  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-cart-open]")) { e.preventDefault(); open(); return; }

    var step = e.target.closest("[data-step]");
    if (step) {
      var box = step.closest("[data-buy]");
      var q = box && box.querySelector("[data-q]");
      if (!q) return;
      var min = Number(box.dataset.min) || 1;
      var max = box.dataset.max === "" || box.dataset.max == null ? 99 : Number(box.dataset.max);
      var v = Math.min(max, Math.max(min, (Number(q.dataset.q) || min) + Number(step.dataset.step)));
      q.dataset.q = v;
      q.textContent = qtyLabel(v, "");
      box.querySelectorAll("[data-step]").forEach(function (b) {
        b.disabled = Number(b.dataset.step) < 0 ? v <= min : v >= max;
      });
      return;
    }

    var add = e.target.closest("[data-add]");
    if (!add) return;
    e.preventDefault();
    var b = add.closest("[data-buy]") || add;
    var ok = cartAdd({
      type: add.dataset.type || "p",
      id: add.dataset.add,
      name: add.dataset.name,
      price: add.dataset.price,
      unit: add.dataset.unit || "",
      minQty: Number(b.dataset.min) || 1,
      max: b.dataset.max === "" || b.dataset.max == null ? null : Number(b.dataset.max),
      thumb: add.dataset.thumb || "",
      emoji: add.dataset.emoji || "",
      slug: add.dataset.slug || "",
      schedule: add.dataset.schedule || ""
    }, buyQty(b));

    if (!ok) {
      add.textContent = "الكمية المتاحة خلصت";
      add.disabled = true;
      return;
    }
    var was = add.innerHTML;
    add.classList.add("done");
    add.textContent = "اتضاف ✓";
    setTimeout(function () { add.classList.remove("done"); add.innerHTML = was; }, 1400);
  });

  document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });

  load();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paint);
  else paint();
})();
