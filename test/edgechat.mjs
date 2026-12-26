import assert from "node:assert/strict";
import { admin } from "../src/admin.js";
import { enqueue, describeAssistant } from "../src/edgechat.js";
import { edgeInstructions } from "../public/edge-panel.js";
import worker from "../src/index.js";
import { database } from "./database.mjs";

const { DB, sqlite } = database();
const env = { DB, BRIDGE_KEY: crypto.randomUUID(), EDGECHAT_INSTANCE: "test" };
const calls = [];
const pending = [];
const ctx = { waitUntil: promise => pending.push(promise) };
const config = { bot_id: -1, name: "助手", priority: 50, enabled: true, attachments: true };
assert.equal((await admin(env, "/api/edgechat")).status, "unbound");
await assert.rejects(admin(env, "/api/save", config), /服务绑定/);
env.EDGECHAT = {
  async describe() { return { ok: true, enabled: true, count: 2 }; },
  async status(data) { calls.push(data); return { ok: true }; },
  async reply(data) { calls.push(data); return { ok: true }; },
};
const muse = await admin(env, "/api/save", config);
assert.equal((await admin(env, "/api/edgechat")).count, 2);
assert.deepEqual(await describeAssistant(env, "wrong"), { ok: false });
assert.deepEqual(await describeAssistant(env, "test"), { ok: true, assistant: { enabled: 1, last_poll: null, pending: 0 } });
const instructions = edgeInstructions("https://example.test", muse.id, "public-id");
assert.ok(instructions.includes("edgechat-" + muse.id) && instructions.includes("EdgeChat 后台补查"));
assert.ok(!instructions.includes(muse.key) && !instructions.includes("Telegram"));
const state = await admin(env, "/api/state");
assert.equal(state.muses[0].attachments, 0);
assert.equal(state.channels.length, 0);
await assert.rejects(admin(env, "/api/save", config), /已连接/);
const input = { instance: "test", senderId: 42, roomId: 11, messageId: 1, text: "问题" };
for (const invalid of [{ instance: "other" }, { senderId: -1 }, { text: "" }, { messageId: 1.2 }]) {
  assert.equal((await enqueue(env, { ...input, ...invalid })).ok, false);
}
assert.equal((await enqueue(env, input)).ok, true);
assert.equal((await enqueue(env, input)).duplicate, true);
assert.ok(!sqlite.prepare("SELECT payload FROM jobs").get().payload.includes("问题"));

async function api(path, body = {}, expected = 200) {
  const res = await worker.fetch(new Request("https://relay.test/v1/" + path, {
    method: "POST", headers: { Authorization: "Bearer " + muse.key }, body: JSON.stringify(body),
  }), env, ctx);
  await Promise.all(pending);
  assert.equal(res.status, expected, path + " " + await res.clone().text());
  return res.json();
}
assert.equal((await api("ready", { signal_id: state.muses[0].signal_id })).ready, true);
const { job } = await api("poll");
assert.equal(job.platform, "edgechat");
assert.equal(job.is_owner, false);
assert.equal(job.can_send_file, false);
assert.equal(job.session_id, "edgechat/test/" + muse.id + "/11/42");
assert.equal((await api("poll")).job, null);
const event = { id: job.id, lease: job.lease, seq: 1 };
await api("event", { ...event, type: "moderate" }, 400);
await api("event", { ...event, type: "skip" }, 400);
await api("event", { ...event, type: "progress", text: "private", tools: ["tool"] });
assert.deepEqual(calls, Array(2).fill({ instance: "test", roomId: 11, messageId: 1 }));
const done = { ...event, type: "done", seq: 2, text: "答复" };
await api("event", { ...done, lease: "stale" }, 409);
const reply = env.EDGECHAT.reply;
env.EDGECHAT.reply = async () => ({ ok: false });
await api("event", done, 503);
env.EDGECHAT.reply = reply;
assert.equal((await api("event", done)).done, true);
assert.equal((await api("event", done)).duplicate, true);
assert.deepEqual(calls[2], { instance: "test", roomId: 11, messageId: 1, text: "答复" });
assert.equal(calls.length, 3);
const row = sqlite.prepare("SELECT payload,private_box FROM jobs").get();
assert.equal(row.payload, null);
assert.ok(row.private_box && !row.private_box.includes("答复"));
for (const [messageId, roomId, senderId] of [[2, 11, 43], [3, 12, 42], [4, 11, 42]]) {
  await enqueue(env, { ...input, messageId, roomId, senderId });
  const { job: next } = await api("poll");
  assert.equal(next.private_context.length, messageId === 4 ? 1 : 0);
  if (messageId === 4) assert.equal(next.private_context[0].assistant.text, "答复");
  await api("event", { ...done, id: next.id, lease: next.lease });
}
await enqueue(env, { ...input, messageId: 6 });
env.EDGECHAT.status = async () => ({ ok: false, canceled: true });
assert.equal((await api("poll")).job, null);
assert.equal(sqlite.prepare("SELECT payload FROM jobs WHERE message_id=6").get().payload, null);
await admin(env, "/api/save", { ...config, id: muse.id, enabled: false });
assert.equal((await enqueue(env, { ...input, messageId: 5 })).ok, false);
console.log("EdgeChat: tokenless setup, leases, delivery retries, status and session isolation passed.");
