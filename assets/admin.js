/* Admin panel: login, products, settings */
(function () {
  "use strict";

  firebase.initializeApp(window.firebaseConfig);
  var auth = firebase.auth();
  var db = firebase.firestore();
  var COL = db.collection(SITE.col.products);
  var TS = function () { return firebase.firestore.FieldValue.serverTimestamp(); };

  var MAX_SHOTS = 5;
  var COVER_W = 520;
  var FULL_W = 1200;
  var DOC_LIMIT = 900 * 1024;

  var $ = function (id) { return document.getElementById(id); };
  var products = [];
  var costs = {};      // productId → purchase price (admin-only doc)
  var editingId = null;
  var shots = [];

  /* ================================ login ================================ */

  auth.onAuthStateChanged(function (user) {
    document.body.classList.toggle("authed", !!user);
    if (user) { listen(); listenSettings(); listenCosts(); }
  });

  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    $("loginMsg").textContent = "";
    auth.signInWithEmailAndPassword($("email").value.trim(), $("pass").value)
      .catch(function () { $("loginMsg").textContent = "الإيميل أو الباسورد غلط."; });
  });
  $("logoutBtn").addEventListener("click", function () { auth.signOut(); });

  /* ================================ tabs ================================ */

  $("tabs").addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-tab]");
    if (!btn) return;
    $("tabs").querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-selected", String(b === btn)); });
    document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.dataset.panel !== btn.dataset.tab; });
  });

  /* ================================ shared helpers (offers-admin.js uses them) ================================ */

  function compress(src, maxW, quality) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var w = img.width, h = img.height;
        if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
        var c = document.createElement("canvas");
        c.width = w; c.height = h;
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL("image/jpeg", quality));
      };
      img.onerror = function () { reject(new Error("صورة مش صالحة")); };
      img.src = src;
    });
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function (e) { resolve(e.target.result); };
      r.onerror = function () { reject(new Error("تعذّرت قراءة الملف")); };
      r.readAsDataURL(file);
    });
  }

  function setMsgOf(id) {
    return function (text, kind) {
      var el = $(id);
      el.textContent = text || "";
      el.className = "msg" + (kind ? " msg--" + kind : "");
    };
  }

  var COSTS_REF = db.collection(SITE.col.private).doc("costs");
  window.ADMIN = {
    db: db, compress: compress, readFile: readFile, setMsgOf: setMsgOf, costsRef: COSTS_REF,
    products: function () { return products; },
    costs: function () { return costs; }
  };

  var costsOn = false;
  function listenCosts() {
    if (costsOn) return;
    costsOn = true;
    COSTS_REF.onSnapshot(function (doc) {
      costs = (doc.exists && doc.data()) || {};
      renderList();
      document.dispatchEvent(new CustomEvent("admin:costs"));
    }, function () {});
  }

  /* ================================ products ================================ */

  function normalize(doc) {
    var d = doc.data() || {};
    return {
      id: doc.id,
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
      published: d.published !== false,
      slug: (d.slug || "").trim(),
      thumb: d.thumb || "",
      qty: typeof d.qty === "number" ? d.qty : null,
      order: typeof d.order === "number" ? d.order : 9999,
      featured: d.featured === true,
      createdAt: d.createdAt && d.createdAt.toMillis ? d.createdAt.toMillis() : 0
    };
  }

  var listening = false;
  function listen() {
    if (listening) return;
    listening = true;
    COL.onSnapshot(function (snap) {
      products = snap.docs.map(normalize).sort(function (a, b) {
        return a.order !== b.order ? a.order - b.order : b.createdAt - a.createdAt;
      });
      renderStats();
      renderCategories();
      renderList();
      document.dispatchEvent(new CustomEvent("admin:products"));
    }, function (err) {
      $("list").innerHTML = '<div class="empty">تعذّر تحميل المنتجات: ' + esc(err.message) + "</div>";
    });
  }

  function renderStats() {
    var live = products.filter(function (p) { return p.published; }).length;
    var out = products.filter(function (p) { return p.stock === "out"; }).length;
    $("stats").innerHTML =
      "<div><b>" + products.length + "</b><small>كل المنتجات</small></div>" +
      "<div><b>" + live + "</b><small>ظاهر في المتجر</small></div>" +
      "<div><b>" + (products.length - live) + "</b><small>مخفي</small></div>" +
      "<div><b>" + out + "</b><small>خلصت الكمية</small></div>";
  }

  function categories() {
    var out = [];
    products.forEach(function (p) { if (p.category && out.indexOf(p.category) === -1) out.push(p.category); });
    return out.sort();
  }

  function renderCategories() {
    var cats = categories();
    var sel = $("catFilter");
    var cur = sel.value;
    sel.innerHTML = '<option value="">كل الأقسام</option>' +
      cats.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + "</option>"; }).join("");
    sel.value = cur;
    $("catList").innerHTML = cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("");
  }

  function filtered() {
    var q = $("search").value.trim().toLowerCase();
    var cat = $("catFilter").value;
    var st = $("statusFilter").value;
    return products.filter(function (p) {
      if (q && p.name.toLowerCase().indexOf(q) === -1) return false;
      if (cat && p.category !== cat) return false;
      if (st === "live" && !p.published) return false;
      if (st === "hidden" && p.published) return false;
      if (st === "out" && p.stock !== "out") return false;
      return true;
    });
  }

  function renderList() {
    var list = filtered();
    if (!list.length) {
      $("list").innerHTML = '<div class="empty">' +
        (products.length ? "مفيش نتايج." : "لسه مفيش منتجات — اضغط «+ إضافة منتج».") + "</div>";
      return;
    }
    $("list").innerHTML = '<div class="rows">' + list.map(function (p) {
      var badges = p.published ? '<span class="badge badge--live">ظاهر</span>' : '<span class="badge badge--hidden">مخفي</span>';
      if (p.stock === "out") badges += ' <span class="badge badge--out">خلصت</span>';
      if (p.compareAt > p.price) badges += ' <span class="badge badge--new">خصم</span>';
      if (p.featured) badges += ' <span class="badge badge--ship">بالواجهة</span>';
      if (p.category) badges += ' <span class="badge">' + esc(p.category) + "</span>";
      if (p.minQty > 1) badges += ' <span class="badge">أقل ' + p.minQty + "</span>";
      if (typeof p.qty === "number") badges += ' <span class="badge">متبقي ' + p.qty + "</span>";
      if (typeof costs[p.id] === "number") {
        var gain = p.price - costs[p.id];
        badges += ' <span class="badge ' + (gain > 0 ? "badge--live" : "badge--out") + '">شرا ' + costs[p.id] + " · ربح " + gain + "</span>";
      }
      var thumb = p.thumb ? '<img class="row__thumb" src="' + esc(p.thumb) + '" alt="">'
        : '<div class="row__thumb">' + esc(p.emoji || "—") + "</div>";
      return '<div class="row">' + thumb +
        '<div class="row__main"><div class="row__name">' + esc(p.name) + '</div><div class="row__sub">' + badges + "</div></div>" +
        '<div class="row__price">' + esc(formatPrice(p.price)) + (p.unit ? " / " + esc(p.unit) : "") + "</div>" +
        '<div class="row__acts">' +
          '<button class="abtn abtn--quiet" data-price="' + p.id + '" title="تغيير السعر بسرعة">السعر</button>' +
          '<button class="abtn abtn--quiet" data-toggle="' + p.id + '">' + (p.published ? "إخفاء" : "إظهار") + "</button>" +
          '<button class="abtn abtn--quiet" data-edit="' + p.id + '">تعديل</button>' +
          '<button class="abtn abtn--danger" data-del="' + p.id + '">حذف</button>' +
        "</div></div>";
    }).join("") + "</div>";
  }

  ["search", "catFilter", "statusFilter"].forEach(function (id) { $(id).addEventListener("input", renderList); });

  function byId(id) { return products.find(function (x) { return x.id === id; }); }

  $("list").addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-edit],button[data-del],button[data-toggle],button[data-price]");
    if (!btn) return;
    if (btn.dataset.edit) openSheet(btn.dataset.edit);
    else if (btn.dataset.del) removeProduct(btn.dataset.del);
    else if (btn.dataset.toggle) {
      var p = byId(btn.dataset.toggle);
      if (p) COL.doc(p.id).update({ published: !p.published, updatedAt: TS() });
    } else if (btn.dataset.price) quickPrice(btn.dataset.price);
  });

  // Prices like avocado change daily — one prompt, no form
  function quickPrice(id) {
    var p = byId(id);
    if (!p) return;
    var v = prompt("السعر الجديد لـ «" + p.name + "» (جنيه" + (p.unit ? " / " + p.unit : "") + "):", p.price);
    if (v === null) return;
    var n = Math.round(Number(String(v).replace(/[^\d.]/g, "")));
    if (!(n > 0)) { alert("السعر مش مظبوط."); return; }
    COL.doc(id).update({ price: n, updatedAt: TS() }).catch(function (err) { alert("خطأ: " + err.message); });
  }

  /* ---------- images ---------- */

  function renderShots() {
    $("shots").innerHTML = shots.map(function (s, i) {
      return '<div class="shot"><img src="' + esc(s.data) + '" alt="">' +
        '<button type="button" data-rm="' + i + '" aria-label="حذف الصورة">✕</button>' +
        (i === 0 ? "<span>الغلاف</span>" : "") + "</div>";
    }).join("");
    $("drop").style.display = shots.length >= MAX_SHOTS ? "none" : "block";
  }

  $("shots").addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-rm]");
    if (!btn) return;
    shots.splice(Number(btn.dataset.rm), 1);
    renderShots();
  });
  $("drop").addEventListener("click", function () { $("file").click(); });

  var setMsg = setMsgOf("formMsg");

  $("file").addEventListener("change", function (e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setMsg("جاري تجهيز الصور…", "busy");
    var room = MAX_SHOTS - shots.length;
    Promise.all(files.slice(0, room).map(function (f) {
      return readFile(f).then(function (src) { return compress(src, FULL_W, 0.72); });
    })).then(function (list) {
      list.forEach(function (data) { shots.push({ data: data }); });
      renderShots();
      setMsg(files.length > room ? "أقصى حد " + MAX_SHOTS + " صور." : "", files.length > room ? "err" : "");
    }).catch(function (err) { setMsg(err.message, "err"); });
  });

  /* ---------- form ---------- */

  function openSheet(id) {
    editingId = id || null;
    shots = [];
    setMsg("");
    var p = id ? byId(id) : null;
    $("sheetTitle").textContent = p ? "تعديل المنتج" : "إضافة منتج جديد";
    $("fName").value = p ? p.name : "";
    $("fEmoji").value = p ? p.emoji : "";
    $("fPrice").value = p ? p.price : "";
    $("fUnit").value = p ? p.unit : "كيلو";
    $("fMin").value = p && p.minQty > 1 ? p.minQty : "";
    $("fCompare").value = p && p.compareAt ? p.compareAt : "";
    $("fNote").value = p ? p.note : "";
    $("fSchedule").value = p ? p.schedule : "";
    $("fCategory").value = p ? p.category : "";
    $("fOrder").value = p && p.order !== 9999 ? p.order : "";
    $("fQty").value = p && typeof p.qty === "number" ? p.qty : "";
    $("fCost").value = p && typeof costs[p.id] === "number" ? costs[p.id] : "";
    profitHint();
    $("fDesc").value = p ? p.desc : "";
    $("fPublished").checked = p ? p.published : true;
    $("fOut").checked = p ? p.stock === "out" : false;
    $("fFeatured").checked = p ? p.featured : false;
    renderShots();
    $("sheet").classList.add("open");

    if (p) {
      COL.doc(p.id).collection("assets").get().then(function (snap) {
        var loaded = snap.docs.map(function (d) { return d.data() || {}; }).filter(function (d) { return d.data; })
          .sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
        shots = loaded.length ? loaded.map(function (x) { return { data: x.data }; }) : (p.thumb ? [{ data: p.thumb }] : []);
        renderShots();
      }).catch(function () { if (p.thumb) { shots = [{ data: p.thumb }]; renderShots(); } });
    }
  }

  function closeSheet() { $("sheet").classList.remove("open"); shots = []; editingId = null; }

  function profitHint() {
    var c = Number($("fCost").value), pr = Number($("fPrice").value);
    $("fProfit").textContent = c > 0 && pr > 0
      ? "ربحك " + formatPrice(pr - c) + " في كل " + ($("fUnit").value || "وحدة") + " (" + Math.round((pr - c) / c * 100) + "٪) — ما بيظهر للزباين."
      : "ما بيظهر للزباين أبدًا.";
  }
  ["fCost", "fPrice", "fUnit"].forEach(function (id) { $(id).addEventListener("input", profitHint); });

  $("addBtn").addEventListener("click", function () { openSheet(null); });
  $("cancelBtn").addEventListener("click", closeSheet);
  $("sheet").addEventListener("click", function (e) { if (e.target === $("sheet")) closeSheet(); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    document.querySelectorAll(".sheet.open").forEach(function (s) { s.classList.remove("open"); });
  });

  async function replaceAssets(id) {
    var existing = await COL.doc(id).collection("assets").get();
    await Promise.all(existing.docs.map(function (d) { return d.ref.delete(); }));
    await Promise.all(shots.map(function (s, i) {
      return COL.doc(id).collection("assets").doc(String(i + 1)).set({ data: s.data, order: i });
    }));
  }

  $("form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var name = $("fName").value.trim();
    var price = Math.round(Number($("fPrice").value));
    var unit = $("fUnit").value.trim();
    if (!name || !(price > 0) || !unit) { setMsg("لازم الاسم والسعر والوحدة.", "err"); return; }

    $("saveBtn").disabled = true;
    setMsg("جاري الحفظ…", "busy");
    try {
      var cover = shots.length ? await compress(shots[0].data, COVER_W, 0.62) : "";
      if (cover.length > DOC_LIMIT) throw new Error("صورة الغلاف كبيرة — جرّب صورة أصغر.");

      var compare = Math.round(Number($("fCompare").value));
      var order = $("fOrder").value === "" ? 0 : Number($("fOrder").value);
      var qtyRaw = $("fQty").value.trim();
      var qty = qtyRaw === "" ? null : Math.max(0, Math.round(Number(qtyRaw)) || 0);

      var data = {
        name: name,
        price: price,
        unit: unit,
        minQty: Math.max(1, Math.round(Number($("fMin").value)) || 1),
        compareAt: compare > price ? compare : null,
        note: $("fNote").value.trim(),
        schedule: $("fSchedule").value.trim(),
        emoji: $("fEmoji").value.trim(),
        desc: $("fDesc").value.trim(),
        category: $("fCategory").value.trim(),
        stock: $("fOut").checked || qty === 0 ? "out" : "in",
        qty: qty,
        published: $("fPublished").checked,
        featured: $("fFeatured").checked,
        thumb: cover,
        imageCount: shots.length,
        order: isNaN(order) ? 0 : order,
        updatedAt: TS()
      };

      var id = editingId;
      if (id) {
        var old = byId(id);
        // The slug is set once, so editing the name never breaks the link Google has
        if (!old || !old.slug) data.slug = window.slugify(name, id);
        await COL.doc(id).update(data);
      } else {
        var ref = COL.doc();
        id = ref.id;
        data.slug = window.slugify(name, id);
        data.createdAt = TS();
        await ref.set(data);
      }
      await replaceAssets(id);
      var costRaw = $("fCost").value.trim();
      var costPatch = {};
      costPatch[id] = costRaw === "" ? firebase.firestore.FieldValue.delete() : Math.max(0, Math.round(Number(costRaw)) || 0);
      if (costRaw !== "" || typeof costs[id] === "number") await COSTS_REF.set(costPatch, { merge: true });
      setMsg("اتحفظ ✓", "ok");
      setTimeout(closeSheet, 500);
    } catch (err) {
      setMsg("خطأ: " + err.message, "err");
    } finally {
      $("saveBtn").disabled = false;
    }
  });

  async function removeProduct(id) {
    var p = byId(id);
    if (!confirm("حذف «" + (p ? p.name : "") + "»؟ الحذف نهائي.")) return;
    try {
      var assets = await COL.doc(id).collection("assets").get();
      await Promise.all(assets.docs.map(function (d) { return d.ref.delete(); }));
      await COL.doc(id).delete();
    } catch (err) { alert("تعذّر الحذف: " + err.message); }
  }

  /* ================================ settings ================================ */

  var SETTINGS_REF = db.collection(SITE.col.settings).doc("store");
  var settings = {};
  var settingsOn = false;

  function listenSettings() {
    if (settingsOn) return;
    settingsOn = true;
    SETTINGS_REF.onSnapshot(function (doc) {
      settings = (doc.exists && doc.data()) || {};
      window.ADMIN.settings = settings;
      document.dispatchEvent(new CustomEvent("admin:settings"));
    }, function () {});
  }

  var setSetMsg = setMsgOf("setMsg");

  // input id → settings field
  var FIELDS = {
    sName: "storeName", sLatin: "storeLatin", sKicker: "heroKicker", sHeroTitle: "heroTitle", sTagline: "heroTagline",
    sWhatsapp: "whatsapp", sGroup: "groupLink", sInstagram: "instagram", sFacebook: "facebook", sTiktok: "tiktok",
    sVodafone: "vodafone", sInstapay: "instapay", sPayNote: "payNote",
    sShipRates: "shippingRates", sDelivery: "deliveryText",
    sOffersTitle: "offersTitle", sOffersText: "offersText", sCatTitle: "catalogTitle", sCatText: "catalogText",
    sAboutTitle: "aboutTitle", sAbout: "aboutText", sFoot: "footText",
    sSt1v: "stat1Value", sSt1l: "stat1Label", sSt2v: "stat2Value", sSt2l: "stat2Label",
    sSt3v: "stat3Value", sSt3l: "stat3Label", sSt4v: "stat4Value", sSt4l: "stat4Label"
  };
  var NUMBERS = { sShipDefault: "shippingDefault", sFreeOver: "freeShipOver" };

  $("stabs").addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-stab]");
    if (!btn) return;
    $("stabs").querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-selected", String(b === btn)); });
    $("setForm").querySelectorAll("[data-spanel]").forEach(function (p) { p.hidden = p.dataset.spanel !== btn.dataset.stab; });
  });

  /* Row editors for the daily strip and the FAQ */
  function tipRow(t) {
    return '<div class="rowed"><input type="date" data-k="date" value="' + esc(t.date || "") + '" aria-label="التاريخ">' +
      '<input type="text" data-k="text" value="' + esc(t.text || "") + '" placeholder="معلومة اليوم…">' +
      '<button type="button" class="abtn abtn--danger" data-rowrm aria-label="حذف">✕</button></div>';
  }
  function faqRow(f) {
    return '<div class="rowed rowed--faq"><input type="text" data-k="q" value="' + esc(f.q || "") + '" placeholder="السؤال">' +
      '<textarea data-k="a" rows="2" placeholder="الإجابة">' + esc(f.a || "") + "</textarea>" +
      '<button type="button" class="abtn abtn--danger" data-rowrm aria-label="حذف">✕</button></div>';
  }
  function readRows(id) {
    return Array.prototype.map.call($(id).querySelectorAll(".rowed"), function (r) {
      var o = {};
      r.querySelectorAll("[data-k]").forEach(function (i) { o[i.dataset.k] = i.value.trim(); });
      return o;
    });
  }
  ["tipRows", "faqRows"].forEach(function (id) {
    $(id).addEventListener("click", function (e) {
      var b = e.target.closest("[data-rowrm]");
      if (b) b.closest(".rowed").remove();
    });
  });
  $("tipAdd").addEventListener("click", function () {
    // Next empty day after the last dated one — fast to fill a whole month
    var rows = readRows("tipRows").filter(function (t) { return t.date; }).map(function (t) { return t.date; }).sort();
    var d = rows.length ? new Date(rows[rows.length - 1] + "T12:00:00") : new Date();
    if (rows.length) d.setDate(d.getDate() + 1);
    $("tipRows").insertAdjacentHTML("beforeend", tipRow({ date: d.toISOString().slice(0, 10) }));
    var inputs = $("tipRows").querySelectorAll('input[data-k="text"]');
    inputs[inputs.length - 1].focus();
  });
  $("faqAdd").addEventListener("click", function () { $("faqRows").insertAdjacentHTML("beforeend", faqRow({})); });

  $("settingsBtn").addEventListener("click", function () {
    Object.keys(FIELDS).forEach(function (id) { $(id).value = settings[FIELDS[id]] || ""; });
    Object.keys(NUMBERS).forEach(function (id) {
      $(id).value = typeof settings[NUMBERS[id]] === "number" && settings[NUMBERS[id]] > 0 ? settings[NUMBERS[id]] : "";
    });
    if (!$("sWhatsapp").value) $("sWhatsapp").value = SITE.whatsapp || "";
    if (!("vodafone" in settings)) $("sVodafone").value = SITE.vodafone || "";
    if (!$("sShipRates").value) $("sShipRates").value = window.AREAS_FALLBACK;
    $("sCod").checked = settings.codEnabled !== false;
    $("sInstaOn").checked = settings.instapayEnabled !== false;

    var today = new Date().toISOString().slice(0, 10);
    // Old days are cleaned up, except the latest one (it keeps showing until a newer one exists)
    var all = Array.isArray(settings.tips) ? settings.tips : [];
    var past = all.filter(function (t) { return t.date && t.date < today; })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 1);
    var tips = past.concat(all.filter(function (t) { return !t.date || t.date >= today; }))
      .sort(function (a, b) { return (a.date || "") < (b.date || "") ? -1 : 1; });
    $("tipRows").innerHTML = tips.map(tipRow).join("");
    var faq = Array.isArray(settings.faq) ? settings.faq : [
      { q: "الخبز فيه سكر أو مواد حافظة؟", a: "لأ، خبز حبة كاملة طبيعي من غير مواد حافظة." },
      { q: "بتوصلوا فين؟", a: "بنوصل لكل 6 أكتوبر. التوصيل من 30 لـ 50 جنيه حسب المنطقة، وبتشوف السعر قبل ما تأكد الطلب." }
    ];
    $("faqRows").innerHTML = faq.map(faqRow).join("");

    setSetMsg("");
    $("setSheet").classList.add("open");
  });

  function closeSettings() { $("setSheet").classList.remove("open"); }
  $("setCancel").addEventListener("click", closeSettings);
  $("setSheet").addEventListener("click", function (e) { if (e.target === $("setSheet")) closeSettings(); });

  $("setForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var whatsapp = $("sWhatsapp").value.replace(/\D/g, "");
    if (whatsapp.length < 10) { setSetMsg("رقم الواتساب لازم يكون بكود الدولة — مثال: 201096945066", "err"); return; }
    var cod = $("sCod").checked;
    var voda = $("sVodafone").value.trim();
    if (!cod && !voda) { setSetMsg("لازم طريقة دفع واحدة على الأقل.", "err"); return; }

    $("setSave").disabled = true;
    setSetMsg("جاري الحفظ…", "busy");
    try {
      var patch = { updatedAt: TS(), codEnabled: cod, instapayEnabled: $("sInstaOn").checked, whatsapp: whatsapp };
      Object.keys(FIELDS).forEach(function (id) { if (FIELDS[id] !== "whatsapp") patch[FIELDS[id]] = $(id).value.trim(); });
      Object.keys(NUMBERS).forEach(function (id) { patch[NUMBERS[id]] = Math.max(0, Math.round(Number($(id).value)) || 0); });

      // Same areas as a { name: fee } map — the rules compare each order with it
      patch.shippingMap = {};
      parseAreas(patch.shippingRates).forEach(function (a) {
        patch.shippingMap[a.name] = a.fee == null ? patch.shippingDefault : a.fee;
      });

      patch.tips = readRows("tipRows").filter(function (t) { return t.text; });
      patch.faq = readRows("faqRows").filter(function (f) { return f.q; });

      // mergeFields so maps and lists are replaced whole (removed areas really go away)
      await SETTINGS_REF.set(patch, { mergeFields: Object.keys(patch) });
      setSetMsg("اتحفظ ✓", "ok");
      setTimeout(closeSettings, 600);
    } catch (err) {
      setSetMsg("خطأ: " + err.message, "err");
    } finally {
      $("setSave").disabled = false;
    }
  });
})();
