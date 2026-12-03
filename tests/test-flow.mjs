/* Twin Bridge — flow tests (Node, no dependencies).
   Run: node --test tests/test-flow.mjs
   Covers: scoring, validation, and the full adapter flow
   (post -> board -> search ranking -> message thread -> report/delete)
   against the local adapter with an in-memory store. The Supabase
   adapter implements the same interface; its SQL is in supabase/schema.sql
   and cannot be exercised without live project keys (see README). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const L = require("../public/lib.js");

/* The user's real example, from his Wrapped screenshots:
   his twin is in Madrid, 21, Virgo, Emo Pop, Paramore -> No Pressure,
   twin's song Work Song by Hozier, played 18x. */
const USER_TWIN = {
  city: "Madrid", age: "21", zodiac: "Virgo", time: "Afternoon",
  joined: "July 2021", genre: "Emo Pop", artist_from: "Paramore",
  artist_to: "No Pressure", overlap: "22",
  song: "Work Song — Hozier", plays: "18x"
};
/* The Madrid twin searching for themselves: their own attributes are
   exactly what the user's card describes. */
const MADRID_TWIN_ME = { ...USER_TWIN };

function memStore() {
  const bag = {};
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(bag, k) ? bag[k] : null),
    setItem: (k, v) => { bag[k] = String(v); },
    removeItem: (k) => { delete bag[k]; }
  };
}

/* ---------------- scoring ---------------- */

test("score: the user's card matches the Madrid twin 10/10", () => {
  const r = L.scoreCard(USER_TWIN, MADRID_TWIN_ME);
  assert.equal(r.score, 10);
  assert.equal(r.checks.length, 10);
  assert.ok(r.checks.every((c) => c.ok));
});

test("score: bridge artists match regardless of order", () => {
  const card = { ...USER_TWIN, artist_from: "No Pressure", artist_to: "Paramore" };
  assert.equal(L.scoreCard(card, MADRID_TWIN_ME).score, 10);
});

test("score: a Seoul K-Indie card barely matches", () => {
  const card = {
    city: "Seoul", age: 21, zodiac: "Virgo", time: "Afternoon",
    joined: "July 2021", genre: "K-Indie", artist_from: "IU",
    artist_to: "10cm", overlap: 25, song: "Through the Night — IU", plays: "40x"
  };
  const r = L.scoreCard(card, MADRID_TWIN_ME);
  assert.ok(r.score <= 4, "expected <= 4, got " + r.score);
});

test("score: same everything except song + plays drops exactly 2 points", () => {
  const card = { ...USER_TWIN, song: "Cherry Wine — Hozier", plays: "9x" };
  const r = L.scoreCard(card, MADRID_TWIN_ME);
  assert.equal(r.score, 8);
  assert.equal(r.checks[8].ok, false); // song
  assert.equal(r.checks[9].ok, false); // plays
  assert.equal(r.checks[8].strong, true);
  assert.equal(r.checks[9].strong, true);
});

test("score: '18x' and '18' count as the same play count", () => {
  assert.equal(L.parsePlays("18x"), 18);
  assert.equal(L.parsePlays("18"), 18);
  const card = { ...USER_TWIN, plays: "18" };
  assert.equal(L.scoreCard(card, MADRID_TWIN_ME).score, 10);
});

test("verdict + class thresholds", () => {
  assert.equal(L.scoreClass(9), "");
  assert.equal(L.scoreClass(6), "mid");
  assert.equal(L.scoreClass(2), "low");
  assert.match(L.verdict(9), /Strongest/);
  assert.match(L.verdict(3), /Low match/);
});

/* ---------------- validation ---------------- */

test("validation: a complete card passes", () => {
  assert.deepEqual(L.validateCard(USER_TWIN), []);
});

test("validation: missing city, bad age, bad overlap, bad zodiac fail", () => {
  const bad = { ...USER_TWIN, city: "", age: "5", overlap: "300", zodiac: "Ophiuchus" };
  const errs = L.validateCard(bad);
  assert.ok(errs.length >= 4, errs.join(" | "));
});

test("validation: messages", () => {
  assert.equal(L.validateMessage("hi"), null);
  assert.match(L.validateMessage(""), /empty/);
  assert.match(L.validateMessage("x".repeat(501)), /too long/);
});

/* ---------------- adapter flow ---------------- */

test("flow: seed board has 6 cards, newest first", async () => {
  const db = L.createLocalAdapter(memStore());
  const cards = await db.listCards();
  assert.equal(cards.length, 6);
  assert.equal(cards[0].public_id, "TB-6644"); // seeded last = newest
});

test("flow: post -> board -> rank -> message -> reply -> report -> delete", async () => {
  const db = L.createLocalAdapter(memStore());
  const ownerKey = L.genOwnerKey();

  // post the user's card
  const card = await db.createCard(USER_TWIN, ownerKey);
  assert.match(card.public_id, /^TB-\d{4}$/);
  let cards = await db.listCards();
  assert.equal(cards.length, 7);
  assert.equal(cards[0].public_id, card.public_id); // newest first

  // search ranking: the user's card is the 10/10 top hit for the Madrid twin
  const ranked = cards
    .map((c) => ({ id: c.public_id, score: L.scoreCard(c, MADRID_TWIN_ME).score }))
    .sort((a, b) => b.score - a.score);
  assert.equal(ranked[0].id, card.public_id);
  assert.equal(ranked[0].score, 10);
  assert.ok(ranked[1].score < 10);

  // anonymous visitor messages the card, then the owner replies
  const m1 = await db.sendMessage(card.public_id, null, "Hi, I think we might be twins.");
  assert.equal(m1.sender_label, "Anonymous");
  const m2 = await db.sendMessage(card.public_id, card.public_id, "Hey! Tell me about your twin.");
  let msgs = await db.listMessages(card.public_id);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].body, "Hi, I think we might be twins.");
  assert.equal(msgs[1].sender_card_id, card.public_id);

  // another card's owner messages too — inbox groups by sender
  const other = await db.createCard(
    { city: "Berlin", age: 23, zodiac: "Virgo", time: "Afternoon", joined: "August 2021",
      genre: "Emo Pop", artist_from: "Paramore", artist_to: "Arctic Monkeys",
      overlap: 14, song: "Fluorescent Adolescent — Arctic Monkeys", plays: "12x" },
    L.genOwnerKey());
  await db.sendMessage(card.public_id, other.public_id, "Your card looks like me.");
  msgs = await db.listMessages(card.public_id);
  assert.equal(msgs.length, 3);
  const senders = new Set(msgs.map((m) => m.sender_card_id || "anon"));
  assert.equal(senders.size, 3); // anon + owner + other card

  // report 3x -> hidden from the board
  await db.reportCard(card.public_id);
  await db.reportCard(card.public_id);
  cards = await db.listCards();
  assert.ok(cards.some((c) => c.public_id === card.public_id), "still visible at 2 reports");
  await db.reportCard(card.public_id);
  cards = await db.listCards();
  assert.ok(!cards.some((c) => c.public_id === card.public_id), "hidden at 3 reports");

  // delete: wrong key fails, right key works
  const card2 = await db.createCard(USER_TWIN, ownerKey);
  assert.equal(await db.deleteCard(card2.public_id, "wrong-key"), false);
  assert.equal(await db.deleteCard(card2.public_id, ownerKey), true);
  assert.equal(await db.getCard(card2.public_id), null);
});

/* ---------------- Supabase adapter (mock client) ---------------- */
/* The adapter is tested against a fake supabase-js client that records
   every query and answers from an in-memory store. This verifies the
   adapter's query shape, row mapping and RPC calls — the live round-trip
   still needs real project keys (see README). */

function mockSupabase() {
  const calls = [];
  const store = { cards: [], messages: [] };
  function makeQb(table) {
    const ops = [];
    const qb = {
      select(c) { ops.push(["select", c]); return qb; },
      insert(row) { ops.push(["insert", row]); return qb; },
      eq(c, v) { ops.push(["eq", c, v]); return qb; },
      is(c, v) { ops.push(["is", c, v]); return qb; },
      lt(c, v) { ops.push(["lt", c, v]); return qb; },
      order(c, o) { ops.push(["order", c, o]); return qb; },
      limit(n) { ops.push(["limit", n]); return qb; },
      single() { ops.push(["single"]); return qb; },
      maybeSingle() { ops.push(["maybeSingle"]); return qb; },
      then(resolve, reject) {
        calls.push({ table, ops: ops.slice() });
        let data;
        const ins = ops.find((o) => o[0] === "insert");
        if (ins) {
          const row = { ...ins[1], id: "uuid-" + store[table].length,
            created_at: new Date().toISOString(), reports_count: 0 };
          store[table].push(row);
          data = ops.some((o) => o[0] === "single") ? row : [row];
        } else if (table === "cards") {
          data = store.cards;
          if (ops.some((o) => o[0] === "single" || o[0] === "maybeSingle")) data = data[0] || null;
        } else {
          data = store.messages;
        }
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      }
    };
    return qb;
  }
  return {
    calls, store,
    from(table) { return makeQb(table); },
    rpc(name, args) {
      calls.push({ rpc: name, args });
      return Promise.resolve({ data: name === "report_card" ? 1 : true, error: null });
    }
  };
}

const SEED_ROW = {
  id: "uuid-0", public_id: "TB-1042", city: "Jakarta", age: 24,
  zodiac: "Scorpio", listening_time: "Night", joined: "March 2020",
  genre: "Emo Pop", artist_from: "Hozier", artist_to: "Paramore",
  overlap: 22, song: "Work Song — Hozier", plays: "21x",
  reports_count: 0, created_at: new Date().toISOString()
};

test("supabase adapter: listCards maps listening_time -> time and filters live cards", async () => {
  const client = mockSupabase();
  client.store.cards.push({ ...SEED_ROW });
  const db = L.createSupabaseAdapter(client);
  assert.equal(db.kind, "supabase");
  const cards = await db.listCards();
  assert.equal(cards.length, 1);
  assert.equal(cards[0].time, "Night");
  assert.equal(cards[0].listening_time, undefined);
  const q = client.calls.find((c) => c.table === "cards");
  assert.ok(q.ops.some((o) => o[0] === "is" && o[1] === "deleted_at" && o[2] === null));
  assert.ok(q.ops.some((o) => o[0] === "lt" && o[1] === "reports_count" && o[2] === 3));
  assert.ok(q.ops.some((o) => o[0] === "limit" && o[1] === 100));
});

test("supabase adapter: createCard sends DB-shaped row (listening_time, int age/overlap)", async () => {
  const client = mockSupabase();
  const db = L.createSupabaseAdapter(client);
  const card = await db.createCard(USER_TWIN, "owner-key-123");
  assert.equal(card.time, "Afternoon");
  const q = client.calls.find((c) => c.ops.some((o) => o[0] === "insert"));
  const row = q.ops.find((o) => o[0] === "insert")[1];
  assert.equal(row.listening_time, "Afternoon");
  assert.equal(row.time, undefined);
  assert.equal(row.age, 21);
  assert.equal(row.overlap, 22);
  assert.equal(row.owner_key, "owner-key-123");
  assert.equal(row.plays, "18x");
});

test("supabase adapter: sendMessage labels the sender card, anonymous otherwise", async () => {
  const client = mockSupabase();
  const db = L.createSupabaseAdapter(client);
  await db.sendMessage("TB-1042", "TB-3552", "hello");
  await db.sendMessage("TB-1042", null, "hi anon");
  const rows = client.store.messages;
  assert.equal(rows[0].sender_label, "#TB-3552");
  assert.equal(rows[1].sender_label, "Anonymous");
  assert.equal(rows[0].card_public_id, "TB-1042");
  await assert.rejects(db.sendMessage("TB-1042", null, "   "), /empty/);
});

test("supabase adapter: report + delete call the right RPCs with the right args", async () => {
  const client = mockSupabase();
  const db = L.createSupabaseAdapter(client);
  assert.equal(await db.reportCard("TB-1042"), 1);
  assert.equal(await db.deleteCard("TB-1042", "owner-key-123"), true);
  assert.deepEqual(client.calls[0], { rpc: "report_card", args: { p_public_id: "TB-1042" } });
  assert.deepEqual(client.calls[1], { rpc: "delete_card", args: { p_public_id: "TB-1042", p_owner_key: "owner-key-123" } });
});

test("supabase adapter: server errors reject with the message", async () => {
  const failing = {
    from() {
      const qb = { select() { return qb; }, is() { return qb; }, lt() { return qb; },
        order() { return qb; }, limit() { return qb; },
        then(res) { return Promise.resolve({ data: null, error: { message: "boom" } }).then(res); } };
      return qb;
    },
    rpc() { return Promise.resolve({ data: null, error: null }); }
  };
  const db = L.createSupabaseAdapter(failing);
  await assert.rejects(db.listCards(), /boom/);
});

test("flow: posting again replaces the old card (one active card per device)", async () => {
  const db = L.createLocalAdapter(memStore());
  const ownerKey = L.genOwnerKey();
  const first = await db.createCard(USER_TWIN, ownerKey);
  await db.deleteCard(first.public_id, ownerKey);
  const second = await db.createCard({ ...USER_TWIN, city: "Barcelona" }, ownerKey);
  const cards = await db.listCards();
  assert.ok(!cards.some((c) => c.public_id === first.public_id));
  assert.ok(cards.some((c) => c.public_id === second.public_id));
});
