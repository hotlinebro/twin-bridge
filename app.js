/* Twin Bridge — browser app.
   Classic script. Depends on lib.js (window.TwinLib) and config.js
   (window.TWIN_BRIDGE_CONFIG). Supabase client loads from CDN when
   configured; otherwise the local adapter is used (demo mode). */
(function () {
  "use strict";
  var L = window.TwinLib;
  var $ = function (id) { return document.getElementById(id); };
  var LS_KEY = "tb_owner_key_v1";
  var LS_CARD = "tb_my_card_id_v1";
  var LS_SEARCH = "tb_search_v1";

  /* ---------------- storage adapter selection ---------------- */
  var cfg = window.TWIN_BRIDGE_CONFIG || {};
  var DB = null;
  var demoMode = true;
  try {
    if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
      DB = L.createSupabaseAdapter(window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey));
      demoMode = false;
    }
  } catch (e) { DB = null; }
  if (!DB) {
    var memStore = null;
    try {
      memStore = window.localStorage;
      memStore.setItem("__tb_probe", "1");
      memStore.removeItem("__tb_probe");
    } catch (e) { memStore = null; }
    if (!memStore) {
      /* Storage blocked entirely (rare): in-memory fallback for this visit. */
      var bag = {};
      memStore = {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(bag, k) ? bag[k] : null; },
        setItem: function (k, v) { bag[k] = String(v); },
        removeItem: function (k) { delete bag[k]; }
      };
    }
    DB = L.createLocalAdapter(memStore);
    demoMode = true;
  }
  if (demoMode) $("demoBanner").classList.add("show");

  /* Dev handle (also used by the smoke test): window.__tb.DB is the active
     storage adapter. Harmless in production — the anon key is public by
     design and all writes still go through validation + RLS. */
  window.__tb = { DB: DB, demoMode: demoMode };

  /* ---------------- device identity ("Kartu Saya") ---------------- */
  function ownerKey() {
    var k = null;
    try { k = window.localStorage.getItem(LS_KEY); } catch (e) { /* ignore */ }
    if (!k) {
      k = L.genOwnerKey();
      try { window.localStorage.setItem(LS_KEY, k); } catch (e) { /* ignore */ }
    }
    return k;
  }
  function myCardId() {
    try { return window.localStorage.getItem(LS_CARD); } catch (e) { return null; }
  }
  function setMyCardId(id) {
    try {
      if (id) window.localStorage.setItem(LS_CARD, id);
      else window.localStorage.removeItem(LS_CARD);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- state ---------------- */
  var allCards = [];
  var myCard = null;
  var openedCard = null;
  var searchMe = null; /* searcher's own attributes, or null */
  var boardTimer = null;

  function timeAgo(iso) {
    var s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago";
    return Math.floor(s / 86400) + " d ago";
  }

  function cardSongParts(card) {
    var p = L.parseSong(card.song);
    return { title: p.title || card.song, artist: p.artist || "" };
  }

  /* ---------------- form helpers ---------------- */
  function readTwinForm(prefix) {
    return {
      city: $(prefix + "City").value, age: $(prefix + "Age").value,
      zodiac: $(prefix + "Zodiac").value, time: $(prefix + "Time").value,
      joined: $(prefix + "Joined").value, genre: $(prefix + "Genre").value,
      artist_from: $(prefix + "ArtistFrom").value, artist_to: $(prefix + "ArtistTo").value,
      overlap: $(prefix + "Overlap").value, song: $(prefix + "Song").value,
      plays: $(prefix + "Plays").value
    };
  }
  function fillTwinForm(prefix, d) {
    if (!d) return;
    $(prefix + "City").value = d.city || "";
    $(prefix + "Age").value = d.age || "";
    $(prefix + "Zodiac").value = d.zodiac || "";
    $(prefix + "Time").value = d.time || "";
    $(prefix + "Joined").value = d.joined || "";
    $(prefix + "Genre").value = d.genre || "";
    $(prefix + "ArtistFrom").value = d.artist_from || "";
    $(prefix + "ArtistTo").value = d.artist_to || "";
    $(prefix + "Overlap").value = d.overlap || "";
    $(prefix + "Song").value = d.song || "";
    $(prefix + "Plays").value = d.plays || "";
  }
  function formIsEmpty(d) {
    return !Object.keys(d).some(function (k) { return String(d[k] || "").trim() !== ""; });
  }

  function fillWcard(prefix, card) {
    var sp = cardSongParts(card);
    $(prefix + "City").textContent = card.city;
    $(prefix + "Age").textContent = card.age;
    $(prefix + "Zodiac").textContent = card.zodiac;
    $(prefix + "Time").textContent = card.time;
    $(prefix + "Joined").textContent = card.joined;
    $(prefix + "Bridge").textContent = card.artist_from + " → " + card.artist_to;
    $(prefix + "Overlap").textContent = card.overlap + " artists";
    $(prefix + "Song").textContent = sp.title;
    $(prefix + "SongArtist").textContent = sp.artist;
    $(prefix + "Plays").textContent = card.plays;
    $(prefix + "Id").textContent = "#" + card.public_id;
    $(prefix + "Genre").textContent = String(card.genre).toUpperCase();
  }

  /* ---------------- board ---------------- */
  function scoreOf(card) {
    if (!searchMe) return null;
    return L.scoreCard(card, searchMe);
  }

  function renderBoard() {
    var fk = L.norm($("fCity").value), fg = L.norm($("fGenre").value), fs = L.norm($("fSearch").value);
    var board = $("board");
    board.innerHTML = "";
    var mine = myCardId();
    var rows = allCards.filter(function (card) {
      if (mine && card.public_id === mine) return false; /* your own card lives under My card */
      var hay = L.norm(card.city + " " + card.genre + " " + card.artist_from + " " + card.artist_to + " " + card.song);
      if (fk && L.norm(card.city) !== fk) return false;
      if (fg && L.norm(card.genre) !== fg) return false;
      if (fs && hay.indexOf(fs) === -1) return false;
      return true;
    });
    var ranked = !!searchMe;
    rows.sort(function (a, b) {
      if (ranked) {
        var sa = L.scoreCard(a, searchMe).score, sb = L.scoreCard(b, searchMe).score;
        if (sb !== sa) return sb - sa;
      }
      return new Date(b.created_at) - new Date(a.created_at);
    });
    $("boardMeta").textContent = ranked
      ? rows.length + " card" + (rows.length === 1 ? "" : "s") + " — ranked by match against your details."
      : rows.length + " card" + (rows.length === 1 ? "" : "s") + " — newest first. Fill in About you above to rank them by match.";
    rows.forEach(function (card) {
      var r = scoreOf(card);
      var b = document.createElement("button");
      b.type = "button"; b.className = "bcard";
      b.setAttribute("aria-label", "Open card " + card.public_id + ", twin in " + card.city);
      var scoreHtml = r
        ? '<div class="score ' + L.scoreClass(r.score) + '">' + r.score + '/10<small>MATCH</small></div>'
        : '<div class="score none">?<small>MATCH</small></div>';
      b.innerHTML =
        '<div class="bc-head"><div class="city">' + L.esc(card.city) +
        '<small>Card #' + L.esc(card.public_id) + ' · ' + timeAgo(card.created_at) + '</small></div>' +
        scoreHtml + '</div>' +
        '<div class="chips"><span>' + L.esc(card.age) + ' yrs</span><span>' + L.esc(card.zodiac) +
        '</span><span>Listens ' + L.esc(String(card.time).toLowerCase()) + '</span><span>' + L.esc(card.genre) +
        '</span><span>' + L.esc(card.artist_from) + ' → ' + L.esc(card.artist_to) + '</span><span>' + L.esc(card.overlap) + ' shared artists</span></div>' +
        '<div class="songline">Song from their twin: <strong>' + L.esc(card.song) + '</strong> · ' + L.esc(card.plays) + '</div>' +
        '<span class="open">Open details + score breakdown →</span>';
      b.addEventListener("click", function () { openDetail(card); });
      board.appendChild(b);
    });
    $("boardEmpty").classList.toggle("show", rows.length === 0);
  }

  function rebuildFilterOptions() {
    var cities = [], genres = [];
    allCards.forEach(function (c) {
      if (cities.indexOf(c.city) === -1) cities.push(c.city);
      if (genres.indexOf(c.genre) === -1) genres.push(c.genre);
    });
    cities.sort(); genres.sort();
    var fc = $("fCity"), fg = $("fGenre");
    var cv = fc.value, gv = fg.value;
    fc.innerHTML = '<option value="">All cities</option>';
    cities.forEach(function (x) { fc.appendChild(new Option(x, x)); });
    fg.innerHTML = '<option value="">All genres</option>';
    genres.forEach(function (x) { fg.appendChild(new Option(x, x)); });
    fc.value = cv; fg.value = gv;
  }

  function refreshBoard() {
    return DB.listCards().then(function (cards) {
      allCards = cards;
      rebuildFilterOptions();
      renderBoard();
    }).catch(function (err) {
      $("boardMeta").textContent = "Couldn't load the board right now (" + err.message + "). Check your connection and try again.";
    });
  }

  /* ---------------- detail ---------------- */
  function openDetail(card) {
    openedCard = card;
    $("detailPanel").classList.add("show");
    $("reportOk").classList.remove("show");
    $("msgOk").classList.remove("show");
    $("msgError").classList.remove("show");
    $("msgText").value = "";
    var r = scoreOf(card);
    if (r) {
      $("detailHint").textContent = "Card #" + card.public_id + " — their twin is in " + card.city +
        ", joined Spotify " + card.joined + ". The score is calculated from the About you details you entered.";
      $("dScore").textContent = r.score;
      $("dVerdict").textContent = L.verdict(r.score);
      var ul = $("dBreakdown");
      ul.innerHTML = "";
      r.checks.forEach(function (c) {
        var li = document.createElement("li");
        var tag = c.strong ? '<span class="tag">STRONGEST SIGNAL</span>' : "";
        li.innerHTML = "<span>" + L.esc(c.label) + tag + "<br><span style='color:var(--muted); font-size:.85rem;'>" +
          L.esc(c.a) + " ↔ " + L.esc(c.b) + "</span></span>" +
          "<span class='st " + (c.ok ? "yes" : "no") + "'>" + (c.ok ? "MATCH" : "DIFFERENT") + "</span>";
        ul.appendChild(li);
      });
    } else {
      $("detailHint").textContent = "Card #" + card.public_id + " — their twin is in " + card.city +
        ", joined Spotify " + card.joined + ". Fill in About you above to see your match score for this card.";
      $("dScore").textContent = "?";
      $("dVerdict").textContent = "No score yet — the score needs your details. Scroll up to About you, fill it in, and tap Rank the board.";
      $("dBreakdown").innerHTML = "";
    }
    var mine = myCardId();
    $("dThreadNote").textContent = mine
      ? "The owner of this card only sees your card ID (#" + mine + "), not your name."
      : "The owner of this card only sees that an anonymous visitor wrote — post a card first if you want them to see your card ID.";
    loadThread(card.public_id);
    document.getElementById("detailSec").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderThread(msgs) {
    var box = $("dThread");
    box.innerHTML = "";
    var mine = myCardId();
    if (!msgs.length) {
      box.innerHTML = '<p class="muted small" style="margin:0;">No messages on this card yet. Be the first to reach out.</p>';
      return;
    }
    msgs.forEach(function (m) {
      var d = document.createElement("div");
      var isMine = mine && m.sender_card_id === mine;
      d.className = "msg " + (isMine ? "out" : "in");
      d.innerHTML = '<div class="who">' + L.esc(isMine ? "You · #" + mine : (m.sender_label || "Anonymous")) + ' · anonymous</div>' +
        L.esc(m.body) + '<div class="when">' + timeAgo(m.created_at) + '</div>';
      box.appendChild(d);
    });
  }

  function loadThread(publicId) {
    DB.listMessages(publicId).then(renderThread).catch(function () {
      $("dThread").innerHTML = '<p class="muted small" style="margin:0;">Couldn\'t load messages right now.</p>';
    });
  }

  /* ---------------- my card / inbox ---------------- */
  function renderMyCard() {
    var dot = $("myCardDot");
    if (!myCard) {
      $("myCardEmpty").hidden = false;
      $("myCardBody").hidden = true;
      dot.hidden = true;
      return;
    }
    $("myCardEmpty").hidden = true;
    $("myCardBody").hidden = false;
    dot.hidden = false;
    fillWcard("mc", myCard);
    DB.listMessages(myCard.public_id).then(function (msgs) {
      var box = $("myInbox");
      box.innerHTML = "";
      $("myInboxEmpty").style.display = msgs.length ? "none" : "";
      /* group by sender (each sender = one conversation) */
      var groups = {};
      var order = [];
      msgs.forEach(function (m) {
        var key = m.sender_card_id || "anon";
        if (!groups[key]) { groups[key] = []; order.push(key); }
        groups[key].push(m);
      });
      order.forEach(function (key) {
        var list = groups[key];
        var first = list[0];
        var title = key === "anon" ? "Anonymous visitor" : "From card #" + key;
        var convo = document.createElement("div");
        convo.className = "convo";
        var h = document.createElement("h4");
        h.innerHTML = L.esc(title) + ' <span>· ' + list.length + ' message' + (list.length === 1 ? "" : "s") + '</span>';
        convo.appendChild(h);
        var thread = document.createElement("div");
        thread.className = "thread";
        list.forEach(function (m) {
          var isMine = m.sender_card_id === myCard.public_id;
          var d = document.createElement("div");
          d.className = "msg " + (isMine ? "out" : "in");
          d.innerHTML = '<div class="who">' + L.esc(isMine ? "You · #" + myCard.public_id : (m.sender_label || "Anonymous")) + ' · anonymous</div>' +
            L.esc(m.body) + '<div class="when">' + timeAgo(m.created_at) + '</div>';
          thread.appendChild(d);
        });
        convo.appendChild(thread);
        var form = document.createElement("form");
        form.className = "reply-row";
        form.innerHTML = '<input type="text" maxlength="500" placeholder="Reply anonymously in this thread…" aria-label="Reply" />' +
          '<button type="submit" class="btn small lime">Reply</button>';
        form.addEventListener("submit", function (e) {
          e.preventDefault();
          var input = form.querySelector("input");
          var txt = input.value.trim();
          if (!txt) return;
          input.disabled = true;
          DB.sendMessage(myCard.public_id, myCard.public_id, txt).then(function () {
            input.value = "";
            input.disabled = false;
            renderMyCard();
          }).catch(function (err) {
            input.disabled = false;
            alert("Couldn't send: " + err.message);
          });
        });
        convo.appendChild(form);
        box.appendChild(convo);
      });
    }).catch(function () {
      $("myInboxEmpty").style.display = "";
    });
  }

  function loadMyCard() {
    var id = myCardId();
    if (!id) { myCard = null; renderMyCard(); return Promise.resolve(); }
    return DB.getMyCard(id).then(function (card) {
      if (card && !card.deleted_at) { myCard = card; }
      else { myCard = null; setMyCardId(null); }
      renderMyCard();
    }).catch(function () { myCard = null; renderMyCard(); });
  }

  /* ---------------- post form ---------------- */
  $("postForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var data = readTwinForm("t");
    var errs = L.validateCard(data);
    var box = $("postErrors");
    if (errs.length) {
      box.innerHTML = errs.map(function (x) { return L.esc(x); }).join("<br>");
      box.classList.add("show");
      return;
    }
    box.classList.remove("show");
    var btn = $("postBtn");
    btn.disabled = true;
    var oldId = myCardId();
    var chain = Promise.resolve();
    if (oldId && myCard) chain = DB.deleteCard(oldId, ownerKey()).catch(function () { /* keep going */ });
    chain.then(function () { return DB.createCard(data, ownerKey()); })
      .then(function (card) {
        setMyCardId(card.public_id);
        myCard = card;
        fillWcard("wc", card);
        $("postedWrap").hidden = false;
        renderMyCard();
        refreshBoard();
        $("postedWrap").scrollIntoView({ behavior: "smooth", block: "start" });
      })
      .catch(function (err) {
        box.textContent = "Couldn't post: " + err.message;
        box.classList.add("show");
      })
      .then(function () { btn.disabled = false; });
  });

  /* ---------------- search form ---------------- */
  try {
    var saved = window.localStorage.getItem(LS_SEARCH);
    if (saved) fillTwinForm("s", JSON.parse(saved));
  } catch (e) { /* ignore */ }
  $("searchForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var data = readTwinForm("s");
    if (formIsEmpty(data)) {
      searchMe = null;
      renderBoard();
      return;
    }
    var errs = L.validateCard(data);
    if (errs.length) {
      searchMe = null;
      renderBoard();
      alert("To rank the board, fill in all your details:\n- " + errs.join("\n- "));
      return;
    }
    searchMe = data;
    try { window.localStorage.setItem(LS_SEARCH, JSON.stringify(data)); } catch (e) { /* ignore */ }
    renderBoard();
    if (openedCard) openDetail(openedCard);
    document.getElementById("find").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("clearSearchBtn").addEventListener("click", function () {
    fillTwinForm("s", { city: "", age: "", zodiac: "", time: "", joined: "", genre: "", artist_from: "", artist_to: "", overlap: "", song: "", plays: "" });
    searchMe = null;
    try { window.localStorage.removeItem(LS_SEARCH); } catch (e) { /* ignore */ }
    renderBoard();
  });

  /* ---------------- filters ---------------- */
  ["fCity", "fGenre"].forEach(function (id) { $(id).addEventListener("change", renderBoard); });
  $("fSearch").addEventListener("input", renderBoard);

  /* ---------------- detail actions ---------------- */
  $("msgForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!openedCard) return;
    var txt = $("msgText").value.trim();
    var errBox = $("msgError");
    var err = L.validateMessage(txt);
    if (err) {
      errBox.textContent = err;
      errBox.classList.add("show");
      return;
    }
    errBox.classList.remove("show");
    DB.sendMessage(openedCard.public_id, myCardId(), txt).then(function () {
      $("msgText").value = "";
      $("msgOk").classList.add("show");
      loadThread(openedCard.public_id);
    }).catch(function (err2) {
      errBox.textContent = "Couldn't send: " + err2.message;
      errBox.classList.add("show");
    });
  });

  $("reportCardBtn").addEventListener("click", function () {
    if (!openedCard) return;
    var btn = $("reportCardBtn");
    btn.disabled = true;
    DB.reportCard(openedCard.public_id).then(function () {
      $("reportOk").classList.add("show");
      refreshBoard();
    }).catch(function (err) {
      btn.disabled = false;
      alert("Couldn't report: " + err.message);
    });
  });

  $("deleteCardBtn").addEventListener("click", function () {
    if (!myCard) return;
    if (!window.confirm("Delete your card? Its messages go with it. This can't be undone.")) return;
    DB.deleteCard(myCard.public_id, ownerKey()).then(function (ok) {
      if (!ok) { alert("Couldn't delete — the card may already be gone."); return; }
      setMyCardId(null);
      myCard = null;
      $("postedWrap").hidden = true;
      renderMyCard();
      refreshBoard();
    }).catch(function (err) { alert("Couldn't delete: " + err.message); });
  });

  /* ---------------- boot + live refresh ---------------- */
  function boot() {
    loadMyCard();
    refreshBoard();
    boardTimer = window.setInterval(function () {
      refreshBoard();
      if (myCard) renderMyCard();
      if (openedCard) loadThread(openedCard.public_id);
    }, 30000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
