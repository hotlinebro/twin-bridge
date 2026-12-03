/* Twin Bridge — shared pure logic.
   Used by the browser app (classic script, exposes window.TwinLib)
   and by the Node tests (UMD export). No DOM, no network here. */
(function (root) {
  "use strict";

  var ZODIACS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo",
    "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
  var TIMES = ["Morning", "Midday", "Afternoon", "Evening", "Night", "Midnight"];

  function norm(s) { return String(s == null ? "" : s).trim().toLowerCase(); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* "Work Song — Hozier" -> { title: "Work Song", artist: "Hozier" }.
     Also accepts "Work Song - Hozier" and a bare title. */
  function parseSong(str) {
    var parts = String(str || "").split(/\s*[—–-]\s*/);
    if (parts.length >= 2) {
      return { title: parts.slice(0, -1).join(" - ").trim(), artist: parts[parts.length - 1].trim() };
    }
    return { title: String(str || "").trim(), artist: "" };
  }

  /* "18x" / "18" / "18 plays" -> 18, otherwise null */
  function parsePlays(str) {
    var m = String(str || "").match(/(\d+)/);
    return m ? parseInt(m[1], 10) : null;
  }

  /* The 10 twin fields, in form order. */
  var FIELDS = [
    { key: "city", label: "Twin's city" },
    { key: "age", label: "Twin's age" },
    { key: "zodiac", label: "Twin's zodiac" },
    { key: "time", label: "Listening time" },
    { key: "joined", label: "Joined Spotify" },
    { key: "genre", label: "Shared genre" },
    { key: "artist_from", label: "Bridge artist 1" },
    { key: "artist_to", label: "Bridge artist 2" },
    { key: "overlap", label: "Shared artists" },
    { key: "song", label: "Song from your twin" },
    { key: "plays", label: "Twin's song plays" }
  ];

  /* Validate a card / search payload. Returns an array of error strings (empty = ok). */
  function validateCard(d) {
    var errs = [];
    function req(key, label, max) {
      var v = String(d[key] == null ? "" : d[key]).trim();
      if (!v) errs.push(label + " is required.");
      else if (v.length > max) errs.push(label + " is too long (max " + max + " characters).");
    }
    req("city", "City", 60);
    req("zodiac", "Zodiac", 20);
    req("time", "Listening time", 20);
    req("joined", "Joined date", 30);
    req("genre", "Genre", 60);
    req("artist_from", "Bridge artist 1", 80);
    req("artist_to", "Bridge artist 2", 80);
    req("song", "Song", 120);
    req("plays", "Play count", 12);
    var age = parseInt(d.age, 10);
    if (isNaN(age) || age < 10 || age > 99) errs.push("Age must be between 10 and 99.");
    var ov = parseInt(d.overlap, 10);
    if (isNaN(ov) || ov < 0 || ov > 200) errs.push("Shared artists must be between 0 and 200.");
    if (parsePlays(d.plays) == null) errs.push("Play count must be a number (e.g. 18x).");
    if (parseSong(d.song).title === "") errs.push("Song is required.");
    if (ZODIACS.indexOf(d.zodiac) === -1) errs.push("Pick a zodiac from the list.");
    if (TIMES.indexOf(d.time) === -1) errs.push("Pick a listening time from the list.");
    return errs;
  }

  function validateMessage(body) {
    var t = String(body || "").trim();
    if (!t) return "Message can't be empty.";
    if (t.length > 500) return "Message is too long (max 500 characters).";
    return null;
  }

  /* Score a card's twin data against the searcher's own attributes.
     Up to 10 checks; the song + play count are the strongest fingerprint
     (flagged strong in the UI). Only the fields the searcher actually
     filled in are compared — a blank field is skipped, not counted as a
     mismatch — so a partial search ranks on what was entered. Returns
     { score, total, checks } where total is the number of fields compared.
     A fully filled-in search still compares all 10. */
  function scoreCard(card, me) {
    var cs = parseSong(card.song);
    var ms = parseSong(me.song);
    var bridgeMine = [norm(me.artist_from), norm(me.artist_to)];
    var has = function (v) { return norm(v) !== ""; };
    var all = [
      { label: "City", a: card.city, b: me.city, ok: norm(card.city) === norm(me.city), filled: has(me.city) },
      { label: "Age", a: card.age + " years old", b: me.age + " years old", ok: String(card.age) === String(me.age), filled: has(me.age) },
      { label: "Zodiac", a: card.zodiac, b: me.zodiac, ok: norm(card.zodiac) === norm(me.zodiac), filled: has(me.zodiac) },
      { label: "Listening time", a: card.time, b: me.time, ok: norm(card.time) === norm(me.time), filled: has(me.time) },
      { label: "Joined Spotify", a: card.joined, b: me.joined, ok: norm(card.joined) === norm(me.joined), filled: has(me.joined) },
      { label: "Shared genre", a: card.genre, b: me.genre, ok: norm(card.genre) === norm(me.genre), filled: has(me.genre) },
      { label: "Bridge artist — " + card.artist_from, a: card.artist_from, b: me.artist_from + " / " + me.artist_to,
        ok: bridgeMine.indexOf(norm(card.artist_from)) !== -1, filled: has(me.artist_from) || has(me.artist_to) },
      { label: "Bridge artist — " + card.artist_to, a: card.artist_to, b: me.artist_from + " / " + me.artist_to,
        ok: bridgeMine.indexOf(norm(card.artist_to)) !== -1, filled: has(me.artist_from) || has(me.artist_to) },
      { label: "Twin's song", a: card.song, b: me.song,
        ok: norm(cs.title) === norm(ms.title) && norm(cs.artist) === norm(ms.artist) && cs.artist !== "",
        strong: true, filled: has(me.song) },
      { label: "Song plays", a: String(card.plays), b: String(me.plays),
        ok: parsePlays(card.plays) === parsePlays(me.plays) && parsePlays(card.plays) != null,
        strong: true, filled: parsePlays(me.plays) != null }
    ];
    var checks = all.filter(function (c) { return c.filled; });
    checks.forEach(function (c) { delete c.filled; });
    var score = 0;
    checks.forEach(function (c) { if (c.ok) score++; });
    return { score: score, total: checks.length, checks: checks };
  }

  /* Thresholds are ratios, so a partial search is judged on the fields
     it actually compared. Single-arg calls keep the old /10 behaviour. */
  function scoreClass(s, total) {
    var t = total || 10;
    var r = t ? s / t : 0;
    return r >= 0.8 ? "" : (r >= 0.5 ? "mid" : "low");
  }

  function verdict(s, total) {
    var t = total || 10;
    var r = t ? s / t : 0;
    if (r >= 0.8) return "Strongest candidate. Almost every field you filled in connects — this is the one most worth messaging first.";
    if (r >= 0.5) return "Fairly connected, but a few important fields differ. Still reasonable to try, just lower your expectations.";
    return "Low match. Most likely not your twin — the data only looks similar on the surface.";
  }

  function genPublicId(existing) {
    var id;
    do {
      id = "TB-" + String(Math.floor(1000 + Math.random() * 9000));
    } while (existing && existing.indexOf(id) !== -1);
    return id;
  }

  function genOwnerKey() {
    var chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    var out = "";
    for (var i = 0; i < 24; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
    return out;
  }

  /* ---------- sample board cards (fictional) ---------- */
  var SEED_CARDS = [
    { public_id: "TB-1042", city: "Jakarta", age: 24, zodiac: "Scorpio", time: "Night", joined: "March 2020", genre: "Emo Pop", artist_from: "Hozier", artist_to: "Paramore", overlap: 22, song: "Work Song — Hozier", plays: "21x" },
    { public_id: "TB-0773", city: "Jakarta", age: 26, zodiac: "Leo", time: "Morning", joined: "January 2019", genre: "Indie Rock", artist_from: "Paramore", artist_to: "Arctic Monkeys", overlap: 14, song: "Fluorescent Adolescent — Arctic Monkeys", plays: "12x" },
    { public_id: "TB-3310", city: "Barcelona", age: 25, zodiac: "Virgo", time: "Afternoon", joined: "July 2021", genre: "Emo Pop", artist_from: "Paramore", artist_to: "No Pressure", overlap: 19, song: "Levitating — Dua Lipa", plays: "30x" },
    { public_id: "TB-5520", city: "Manchester", age: 22, zodiac: "Cancer", time: "Night", joined: "March 2020", genre: "Emo Pop", artist_from: "Hozier", artist_to: "No Pressure", overlap: 22, song: "Cherry Wine — Hozier", plays: "9x" },
    { public_id: "TB-9018", city: "Busan", age: 21, zodiac: "Virgo", time: "Afternoon", joined: "July 2021", genre: "K-Indie", artist_from: "IU", artist_to: "10cm", overlap: 25, song: "Through the Night — IU", plays: "40x" },
    { public_id: "TB-6644", city: "Surabaya", age: 28, zodiac: "Taurus", time: "Night", joined: "June 2022", genre: "Alt R&B", artist_from: "SZA", artist_to: "Frank Ocean", overlap: 11, song: "Kill Bill — SZA", plays: "15x" }
  ];

  /* ---------- local adapter: same interface as the Supabase adapter ----------
     store: { getItem(k), setItem(k, v), removeItem(k) } — localStorage in the
     browser, an in-memory map in tests. Data never leaves the device;
     the app shows a "demo mode" banner when this adapter is active. */
  function createLocalAdapter(store) {
    var K_CARDS = "tb_cards_v1";
    var K_MSGS = "tb_msgs_v1";

    function read(key, fallback) {
      try {
        var raw = store.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) { return fallback; }
    }
    function write(key, val) {
      try { store.setItem(key, JSON.stringify(val)); } catch (e) { /* storage full/blocked */ }
    }
    function seedIfEmpty() {
      if (!store.getItem(K_CARDS)) {
        var now = Date.now();
        var cards = SEED_CARDS.map(function (c, i) {
          var copy = {};
          Object.keys(c).forEach(function (k) { copy[k] = c[k]; });
          copy.owner_key = "seed";
          copy.reports_count = 0;
          copy.created_at = new Date(now - (SEED_CARDS.length - i) * 3600 * 1000).toISOString();
          return copy;
        });
        write(K_CARDS, cards);
        write(K_MSGS, []);
      }
    }
    seedIfEmpty();

    function visible(cards) {
      return cards.filter(function (c) { return !c.deleted_at && (c.reports_count || 0) < 3; });
    }

    return {
      kind: "local",
      listCards: function () {
        var cards = visible(read(K_CARDS, []));
        cards.sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
        return Promise.resolve(cards);
      },
      createCard: function (data, ownerKey) {
        var cards = read(K_CARDS, []);
        var ids = cards.map(function (c) { return c.public_id; });
        var card = {};
        Object.keys(data).forEach(function (k) { card[k] = data[k]; });
        card.public_id = genPublicId(ids);
        card.owner_key = ownerKey;
        card.reports_count = 0;
        card.created_at = new Date().toISOString();
        cards.push(card);
        write(K_CARDS, cards);
        return Promise.resolve(card);
      },
      getCard: function (publicId) {
        var found = null;
        read(K_CARDS, []).forEach(function (c) {
          if (c.public_id === publicId && !c.deleted_at) found = c;
        });
        return Promise.resolve(found);
      },
      getMyCard: function (publicId) {
        return this.getCard(publicId);
      },
      listMessages: function (publicId) {
        var msgs = read(K_MSGS, []).filter(function (m) { return m.card_id === publicId; });
        msgs.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
        return Promise.resolve(msgs);
      },
      sendMessage: function (publicId, senderCardId, body) {
        var err = validateMessage(body);
        if (err) return Promise.reject(new Error(err));
        var msgs = read(K_MSGS, []);
        var msg = {
          id: "m-" + Date.now() + "-" + Math.floor(Math.random() * 10000),
          card_id: publicId,
          sender_card_id: senderCardId || null,
          sender_label: senderCardId ? "#" + senderCardId : "Anonymous",
          body: String(body).trim(),
          created_at: new Date().toISOString()
        };
        msgs.push(msg);
        write(K_MSGS, msgs);
        return Promise.resolve(msg);
      },
      reportCard: function (publicId) {
        var cards = read(K_CARDS, []);
        var count = 0;
        cards.forEach(function (c) {
          if (c.public_id === publicId) { c.reports_count = (c.reports_count || 0) + 1; count = c.reports_count; }
        });
        write(K_CARDS, cards);
        return Promise.resolve(count);
      },
      deleteCard: function (publicId, ownerKey) {
        var cards = read(K_CARDS, []);
        var ok = false;
        cards.forEach(function (c) {
          if (c.public_id === publicId && c.owner_key === ownerKey) { c.deleted_at = new Date().toISOString(); ok = true; }
        });
        write(K_CARDS, cards);
        return Promise.resolve(ok);
      }
    };
  }

  /* ---------- Supabase adapter: same interface as the local adapter ----------
     client: a supabase-js client (window.supabase.createClient(url, key)).
     Row mapping: DB columns use listening_time; the app uses `time`.
     Deletes/reports go through SECURITY DEFINER RPCs (see schema.sql). */
  function createSupabaseAdapter(client) {
    function fromRow(r) {
      return {
        id: r.id, public_id: r.public_id, city: r.city, age: r.age,
        zodiac: r.zodiac, time: r.listening_time, joined: r.joined,
        genre: r.genre, artist_from: r.artist_from, artist_to: r.artist_to,
        overlap: r.overlap, song: r.song, plays: r.plays,
        reports_count: r.reports_count || 0, created_at: r.created_at
      };
    }
    function toRow(d, ownerKey) {
      return {
        city: d.city, age: parseInt(d.age, 10), zodiac: d.zodiac,
        listening_time: d.time, joined: d.joined, genre: d.genre,
        artist_from: d.artist_from, artist_to: d.artist_to,
        overlap: parseInt(d.overlap, 10), song: d.song, plays: String(d.plays).trim(),
        owner_key: ownerKey
      };
    }
    function handle(res, what) {
      if (res.error) throw new Error(what + ": " + res.error.message);
      return res.data;
    }
    var CARD_COLS = "id,public_id,city,age,zodiac,listening_time,joined,genre,artist_from,artist_to,overlap,song,plays,reports_count,created_at";
    return {
      kind: "supabase",
      listCards: function () {
        return client.from("cards").select(CARD_COLS)
          .is("deleted_at", null).lt("reports_count", 3)
          .order("created_at", { ascending: false }).limit(100)
          .then(function (res) { return handle(res, "Loading cards failed").map(fromRow); });
      },
      createCard: function (data, ownerKey) {
        return client.from("cards").insert(toRow(data, ownerKey)).select().single()
          .then(function (res) { return fromRow(handle(res, "Posting failed")); });
      },
      getCard: function (publicId) {
        return client.from("cards").select(CARD_COLS)
          .eq("public_id", publicId).is("deleted_at", null).maybeSingle()
          .then(function (res) { var d = handle(res, "Loading card failed"); return d ? fromRow(d) : null; });
      },
      getMyCard: function (publicId) { return this.getCard(publicId); },
      listMessages: function (publicId) {
        return client.from("messages").select("id,card_public_id,sender_card_id,sender_label,body,created_at")
          .eq("card_public_id", publicId).order("created_at", { ascending: true }).limit(200)
          .then(function (res) { return handle(res, "Loading messages failed"); });
      },
      sendMessage: function (publicId, senderCardId, body) {
        var err = validateMessage(body);
        if (err) return Promise.reject(new Error(err));
        return client.from("messages").insert({
          card_public_id: publicId,
          sender_card_id: senderCardId || null,
          sender_label: senderCardId ? "#" + senderCardId : "Anonymous",
          body: String(body).trim()
        }).select().single()
          .then(function (res) { return handle(res, "Sending failed"); });
      },
      reportCard: function (publicId) {
        return client.rpc("report_card", { p_public_id: publicId })
          .then(function (res) { return handle(res, "Report failed"); });
      },
      deleteCard: function (publicId, ownerKey) {
        return client.rpc("delete_card", { p_public_id: publicId, p_owner_key: ownerKey })
          .then(function (res) { return !!handle(res, "Delete failed"); });
      }
    };
  }

  var api = {
    ZODIACS: ZODIACS, TIMES: TIMES, FIELDS: FIELDS,
    norm: norm, esc: esc, parseSong: parseSong, parsePlays: parsePlays,
    validateCard: validateCard, validateMessage: validateMessage,
    scoreCard: scoreCard, scoreClass: scoreClass, verdict: verdict,
    genPublicId: genPublicId, genOwnerKey: genOwnerKey,
    SEED_CARDS: SEED_CARDS, createLocalAdapter: createLocalAdapter,
    createSupabaseAdapter: createSupabaseAdapter
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TwinLib = api;
})(typeof window !== "undefined" ? window : globalThis);
