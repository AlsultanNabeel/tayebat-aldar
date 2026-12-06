/* Admin: add / update products (and offers) from a JSON file.
   Offers: { "offers": [ { "title": "2 كيلو جوافة", "price": 45, "items": [ { "product": "جوافة", "qty": 2 } ] } ] }
   matched by title; items refer to products by name (can be new products in the same file).
   File format: { "products": [ { "name": "...", "price": 150, ... } ] } or a bare array.
   Products are matched by name. Only the fields present in the file change. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var A = window.ADMIN;
  var COL = A.db.collection(SITE.col.products);
  var setMsg = A.setMsgOf("impMsg");
  var plan = [];
  var offerPlan = [];

  // file key → product field, with a cleaner for each
  var int = function (v) { var n = Math.round(Number(v)); return isFinite(n) ? n : undefined; };
  var str = function (v) { return v == null ? "" : String(v).trim(); };
  var FIELDS = {
    price: function (v) { var n = int(v); return n > 0 ? n : undefined; },
    unit: str,
    minQty: function (v) { var n = int(v); return n >= 1 ? n : 1; },
    compareAt: function (v) { var n = int(v); return n > 0 ? n : null; },
    note: str,
    schedule: str,
    emoji: str,
    category: str,
    desc: str,
    order: int,
    qty: function (v) { if (v === null || v === "") return null; var n = int(v); return n >= 0 ? n : undefined; },
    published: function (v) { return v !== false; },
    out: function (v) { return v === true; },
    featured: function (v) { return v === true; },
    cost: function (v) { if (v === null || v === "") return null; var n = int(v); return n >= 0 ? n : undefined; }
  };
  var LABEL = {
    price: "السعر", unit: "الوحدة", minQty: "أقل كمية", compareAt: "السعر قبل الخصم", note: "السطر الصغير", schedule: "أيام التوصيل",
    emoji: "الرمز", category: "القسم", desc: "الوصف", order: "الترتيب", qty: "الكمية", published: "الظهور", out: "خلصت الكمية", featured: "صورة الواجهة", cost: "سعر الشرا"
  };

  function current(p, k) {
    if (k === "out") return p.stock === "out";
    if (k === "featured") return p.featured === true;
    if (k === "compareAt") return p.compareAt || null;
    if (k === "cost") { var c = A.costs()[p.id]; return typeof c === "number" ? c : null; }
    return p[k];
  }

  function show(v, k) {
    if (k === "published") return v ? "ظاهر" : "مخفي";
    if (k === "out" || k === "featured") return v ? "آه" : "لأ";
    if (v === null || v === "" || v === undefined) return "—";
    if (k === "price" || k === "compareAt" || k === "cost") return formatPrice(v);
    return String(v).length > 40 ? String(v).slice(0, 40) + "…" : String(v);
  }

  function build(list) {
    var byName = {};
    A.products().forEach(function (p) { byName[p.name.trim()] = p; });
    return list.map(function (row) {
      var name = str(row && row.name);
      if (!name) return { kind: "bad", name: "(من غير اسم)", why: "كل منتج لازم يكون له اسم" };
      // "was": the product's old name — renames it instead of adding a new one
      var old = byName[name] || (row.was ? byName[str(row.was)] : null);
      var renamed = !byName[name] && old;
      var patch = {}, changes = [];
      Object.keys(FIELDS).forEach(function (k) {
        if (!(k in row)) return;
        var v = FIELDS[k](row[k]);
        if (v === undefined) return;
        if (old && current(old, k) === v) return;
        patch[k] = v;
        changes.push(LABEL[k] + ": " + (old ? show(current(old, k), k) + " ← " : "") + show(v, k));
      });
      var imgs = Array.isArray(row.images)
        ? row.images.filter(function (d) { return /^data:image\/(jpeg|jpg|png|webp);base64,/.test(String(d)); }).slice(0, 5)
        : null;
      if (imgs && imgs.length) changes.push("الصور: " + imgs.length);
      if (renamed) { patch.name = name; changes.unshift("الاسم: " + old.name + " ← " + name); }
      if (!old) {
        if (!patch.price) return { kind: "bad", name: name, why: "منتج جديد من غير سعر" };
        if (!patch.unit) patch.unit = "كيلو";
        return { kind: "new", name: name, patch: patch, changes: changes, images: imgs };
      }
      return { kind: changes.length ? "upd" : "same", name: name, id: old.id, patch: patch, changes: changes, images: imgs };
    });
  }

  function buildOffers(list, productRows) {
    var offers = (window.ADMIN && window.ADMIN.offers) || [];
    var byTitle = {};
    offers.forEach(function (o) { byTitle[o.title.trim()] = o; });
    var known = {};
    A.products().forEach(function (p) { known[p.name.trim()] = { id: p.id, price: p.compareAt > p.price ? p.compareAt : p.price }; });
    productRows.forEach(function (r) {
      var base = function (pt, fallback) { return pt.compareAt > (pt.price || 0) ? pt.compareAt : (pt.price || fallback); };
      if (r.kind === "new") known[r.name] = { row: r, price: base(r.patch, 0) };
      else if (r.kind !== "bad" && known[r.name] && (r.patch.price || r.patch.compareAt)) known[r.name].price = base(r.patch, known[r.name].price);
    });
    return (list || []).map(function (o) {
      var title = str(o && o.title);
      var price = int(o && o.price);
      if (!title || !(price > 0)) return { kind: "bad", name: title || "(عرض من غير اسم)", why: "العرض لازم يكون له اسم وسعر" };
      var items = [], missing = [];
      (Array.isArray(o.items) ? o.items : []).forEach(function (it) {
        var k = known[str(it.product)];
        var q = Math.max(1, int(it.qty) || 1);
        if (k) items.push({ ref: k, qty: q }); else missing.push(str(it.product));
      });
      if (missing.length) return { kind: "bad", name: title, why: "منتج مش موجود: " + missing.join("، ") };
      var worth = items.reduce(function (t, it) { return t + (it.ref.price || 0) * it.qty; }, 0);
      var old = byTitle[title];
      var d = {
        title: title, price: price, compareAt: worth > price ? worth : null,
        badge: str(o.badge), desc: str(o.desc), emoji: str(o.emoji),
        published: o.published !== false,
        maxQty: int(o.maxQty) > 0 ? int(o.maxQty) : null,
        endsAt: o.endsAt ? Date.parse(o.endsAt) || null : null
      };
      var changes = ["السعر: " + formatPrice(price) + (worth > price ? " بدل " + formatPrice(worth) : "")];
      var same = old && old.price === price && old.published === d.published &&
        JSON.stringify(old.items.map(function (x) { return x.qty; })) === JSON.stringify(items.map(function (x) { return x.qty; }));
      return { kind: !old ? "new" : (same ? "same" : "upd"), name: "عرض: " + title, id: old && old.id, data: d, items: items, changes: changes };
    });
  }

  // Site texts the file may change (no numbers, no payment/WhatsApp — those stay in Settings)
  var SET_KEYS = { storeName: "اسم المتجر", storeLatin: "الاسم بالإنجليزي", deliveryText: "مواعيد التوصيل", heroKicker: "السطر فوق العنوان", heroTitle: "العنوان الكبير",
    heroTagline: "الجملة تحت العنوان", offersTitle: "عنوان العروض", offersText: "جملة العروض",
    catalogTitle: "عنوان المنتجات", catalogText: "جملة المنتجات", aboutTitle: "عنوان «عن طيبات الدار»", aboutText: "نص «عن طيبات الدار»", footText: "جملة الفوتر",
    shippingRates: "مناطق التوصيل", vodafone: "رقم المحفظة", instapay: "إنستا باي", payNote: "ملاحظة الدفع", groupLink: "جروب الواتساب" };
  var SET_NUMS = { shippingDefault: "سعر التوصيل لأي منطقة تانية", freeShipOver: "توصيل مجاني فوق" };
  var fileSettings = null;
  function buildSettings() {
    if (!fileSettings) return null;
    var cur = (window.ADMIN && window.ADMIN.settings) || {};
    var out = {}, any = false;
    Object.keys(SET_KEYS).forEach(function (k) {
      if (typeof fileSettings[k] === "string" && fileSettings[k].trim() && fileSettings[k].trim() !== cur[k]) { out[k] = fileSettings[k].trim(); any = true; }
    });
    Object.keys(SET_NUMS).forEach(function (k) {
      if (!(k in fileSettings)) return;
      var v = Math.max(0, int(fileSettings[k]) || 0);
      if (v !== cur[k]) { out[k] = v; any = true; }
    });
    // Delivery fees changed → rebuild the { area: fee } map the rules check orders against
    if ("shippingRates" in out || "shippingDefault" in out) {
      var rates = out.shippingRates != null ? out.shippingRates : (cur.shippingRates || "");
      var def = "shippingDefault" in out ? out.shippingDefault : Number(cur.shippingDefault || 0);
      out.shippingRates = rates;
      out.shippingDefault = def;
      out.shippingMap = {};
      parseAreas(rates).forEach(function (a) { out.shippingMap[a.name] = a.fee == null ? def : a.fee; });
    }
    return any ? out : null;
  }

  function render() {
    var n = { new: 0, upd: 0, same: 0, bad: 0 };
    var sp = buildSettings();
    var rows = plan.concat(offerPlan);
    if (sp) rows = rows.concat([{ kind: "upd", name: "إعدادات الموقع", changes: Object.keys(sp).filter(function (k) { return k !== "shippingMap"; }).map(function (k) {
      return (SET_KEYS[k] || SET_NUMS[k]) + ": " + String(sp[k]).replace(/\n/g, "، ");
    }) }]);
    rows.forEach(function (r) { n[r.kind]++; });
    var KIND = { new: ["جديد", "imp__new"], upd: ["تعديل", "imp__upd"], same: ["زي ما هو", "imp__same"], bad: ["مش صالح", "imp__bad"] };
    $("impPreview").innerHTML =
      '<div class="imp__list">' + rows.map(function (r) {
        return '<div class="imp__row"><b class="' + KIND[r.kind][1] + '">' + KIND[r.kind][0] + "</b><span>" + esc(r.name) +
          (r.changes && r.changes.length ? "<br><small>" + esc(r.changes.join(" · ")) + "</small>" : "") +
          (r.why ? "<br><small>" + esc(r.why) + "</small>" : "") + "</span></div>";
      }).join("") + "</div>";
    setMsg(n.new + " جديد · " + n.upd + " تعديل · " + n.same + " زي ما هو" + (n.bad ? " · " + n.bad + " مش صالح" : ""), n.bad ? "err" : "");
    $("impApply").disabled = !(n.new + n.upd);
  }

  function open() {
    var u = firebase.auth().currentUser;
    $("impWho").textContent = "الحساب المفتوح: " + (u && u.email ? u.email : "—");
    $("impPreview").innerHTML = "";
    $("impApply").disabled = true;
    plan = []; offerPlan = []; fileSettings = null;
    setMsg("");
    $("impSheet").classList.add("open");
  }
  function close() { $("impSheet").classList.remove("open"); }

  $("importBtn").addEventListener("click", open);
  $("impCancel").addEventListener("click", close);
  $("impSheet").addEventListener("click", function (e) { if (e.target === $("impSheet")) close(); });
  $("impDrop").addEventListener("click", function () { $("impFile").click(); });

  $("impFile").addEventListener("change", function (e) {
    var f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    f.text().then(function (txt) {
      var data = JSON.parse(txt);
      var list = Array.isArray(data) ? data : ((data && data.products) || []);
      if (!list.length && !(data && Array.isArray(data.offers) && data.offers.length) && !(data && data.settings)) throw new Error("الملف ما فيه منتجات ولا عروض");
      plan = build(list);
      offerPlan = buildOffers(Array.isArray(data) ? [] : data.offers, plan);
      fileSettings = !Array.isArray(data) && data.settings && typeof data.settings === "object" ? data.settings : null;
      render();
    }).catch(function (err) {
      plan = []; offerPlan = []; fileSettings = null;
      $("impPreview").innerHTML = "";
      $("impApply").disabled = true;
      setMsg("الملف مش مظبوط: " + err.message, "err");
    });
  });

  $("impApply").addEventListener("click", async function () {
    var todo = plan.filter(function (r) { return r.kind === "new" || r.kind === "upd"; });
    var offTodo = offerPlan.filter(function (r) { return r.kind === "new" || r.kind === "upd"; });
    var setPatch = buildSettings();
    if (!todo.length && !offTodo.length && !setPatch) return;
    $("impApply").disabled = true;
    setMsg("جاري التطبيق…", "busy");
    var TS = firebase.firestore.FieldValue.serverTimestamp();
    try {
      var batch = A.db.batch();
      var costPatch = {}, anyCost = false;
      todo.forEach(function (r) {
        var d = Object.assign({}, r.patch);
        var cost = "cost" in d ? d.cost : undefined;
        delete d.cost;
        var id = r.id;
        if ("out" in d) { d.stock = d.out ? "out" : "in"; delete d.out; }
        if (d.qty === 0) d.stock = "out";
        d.updatedAt = TS;
        if (r.kind === "new") {
          var ref = COL.doc();
          id = ref.id;
          r.newId = id;
          batch.set(ref, Object.assign({
            name: r.name, minQty: 1, compareAt: null, note: "", emoji: "", category: "", desc: "",
            qty: null, stock: "in", published: true, thumb: "", imageCount: 0, order: 0,
            slug: window.slugify(r.name, ref.id), createdAt: TS
          }, d));
        } else if (Object.keys(d).length > 1) {
          batch.update(COL.doc(r.id), d);
        }
        if (cost !== undefined) {
          costPatch[id] = cost === null ? firebase.firestore.FieldValue.delete() : cost;
          anyCost = true;
        }
      });
      // Purchase prices go to the admin-only doc, never onto the public product
      if (anyCost) batch.set(A.costsRef, costPatch, { merge: true });
      await batch.commit();

      var covers = {};   // product id → card image, reused by offers below
      A.products().forEach(function (p) { if (p.thumb) covers[p.id] = p.thumb; });
      var withImgs = todo.filter(function (r) { return r.images && r.images.length; });
      for (var k = 0; k < withImgs.length; k++) {
        var r = withImgs[k];
        setMsg("جاري رفع الصور… (" + (k + 1) + " من " + withImgs.length + ")", "busy");
        var ref = COL.doc(r.newId || r.id);
        var cover = await A.compress(r.images[0], 520, 0.62);
        var old = await ref.collection("assets").get();
        await Promise.all(old.docs.map(function (d) { return d.ref.delete(); }));
        for (var i = 0; i < r.images.length; i++) {
          await ref.collection("assets").doc(String(i + 1)).set({ data: r.images[i], order: i });
        }
        await ref.update({ thumb: cover, imageCount: r.images.length, updatedAt: TS });
        covers[ref.id] = cover;
      }
      // Offers last: new products in this file now have ids
      if (offTodo.length) {
        var OFF = A.db.collection(SITE.col.offers);
        var ob = A.db.batch();
        offTodo.forEach(function (r) {
          var d = Object.assign({}, r.data);
          d.items = r.items.map(function (it) { return { id: it.ref.id || it.ref.row.newId, qty: it.qty }; });
          if (d.items[0] && covers[d.items[0].id]) d.thumb = covers[d.items[0].id];
          d.endsAt = d.endsAt ? firebase.firestore.Timestamp.fromMillis(d.endsAt) : null;
          d.updatedAt = TS;
          if (r.id) ob.update(OFF.doc(r.id), d);
          else ob.set(OFF.doc(), Object.assign({ thumb: "", startsAt: null, order: 0, createdAt: TS }, d));
        });
        await ob.commit();
      }
      // mergeFields: the area map is replaced whole, so removed areas really go away
      if (setPatch) await A.db.collection(SITE.col.settings).doc("store").set(setPatch, { mergeFields: Object.keys(setPatch) });
      setMsg("اتطبّق ✓ (" + todo.length + " منتج، " + offTodo.length + " عرض" + (setPatch ? "، والإعدادات" : "") + ")", "ok");
      plan = []; offerPlan = []; fileSettings = null;
      setTimeout(close, 900);
    } catch (err) {
      setMsg("خطأ: " + err.message, "err");
      $("impApply").disabled = false;
    }
  });
})();
