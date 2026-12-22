import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestServer, addUser } from './helpers.js';
import { openDb, migrate } from '../server/db.js';
import { digestWindow } from '../server/lib/digest.js';

const enquiry = { name: 'A', email: 'a@mail.example', message: 'Hi', submission_id: 'abc' };
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('1: summary window starts at IST midnight on a UTC server', () => {
  const oldTz = process.env.TZ;
  process.env.TZ = 'UTC';
  const { start } = digestWindow(new Date('2026-12-22T03:30:00Z'));
  if (oldTz === undefined) delete process.env.TZ;
  else process.env.TZ = oldTz;
  assert.equal(start.toISOString(), '2026-12-20T18:30:00.000Z');
});

test('2: another server copy sees the same leads-today count', async () => {
  const t = await startTestServer();
  // Inserted directly, as if a different copy had handled the request.
  t.db.prepare("INSERT INTO leads (name, email, message) VALUES ('A', 'a@mail.example', 'Hi')").run();
  const res = await t.request('/api/stats');
  await t.close();
  assert.equal(res.body.leadsToday, 1);
});

test('3: lead list does not run extra queries per lead', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  for (let i = 0; i < 20; i++) {
    t.db.prepare("INSERT INTO leads (name, email, message, owner_id) VALUES ('A', 'a@mail.example', 'Hi', 1)").run();
  }
  const prepare = t.db.prepare.bind(t.db);
  let queries = 0;
  t.db.prepare = (sql) => (queries++, prepare(sql));
  const res = await t.request('/api/leads', { userId: 1 });
  await t.close();
  assert.equal(res.body.length, 20);
  assert.equal(res.body[0].owner_name, 'User 1');
  assert.equal(queries, 2); // one for the user, one for the list
});

test('4: a sales manager cannot list, open or add notes to accounts leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });
  t.db.prepare("INSERT INTO leads (id, name, email, message, team) VALUES (1, 'A', 'a@mail.example', 'Hi', 'accounts')").run();
  const list = await t.request('/api/leads', { userId: 2 });
  const detail = await t.request('/api/leads/1', { userId: 2 });
  const note = await t.request('/api/leads/1/notes', { method: 'POST', body: { text: 'x' }, userId: 2 });
  await t.close();
  assert.deepEqual(list.body, []);
  assert.equal(detail.status, 404);
  assert.equal(note.status, 404);
});

test('5: notes written before migration 003 keep their text', () => {
  const source = new URL('../server/migrations/', import.meta.url);
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  for (const f of readdirSync(source).filter((f) => f < '003')) copyFileSync(new URL(f, source), join(dir, f));
  const db = openDb(':memory:');
  migrate(db, dir);
  addUser(db, { id: 1, role: 'admin', team: 'sales' });
  db.exec("INSERT INTO leads (id, name, email, message) VALUES (1, 'A', 'a@mail.example', 'Hi')");
  db.exec("INSERT INTO notes (lead_id, author_id, body) VALUES (1, 1, 'old note')");
  migrate(db);
  assert.equal(db.prepare('SELECT content FROM notes').get().content, 'old note');
});

test('6: simultaneous repeat requests make one lead and one email', async () => {
  const t = await startTestServer();
  const send = () => t.request('/api/leads', { method: 'POST', body: enquiry });
  const [a, b] = await Promise.all([send(), send()]);
  const other = await t.request('/api/leads', { method: 'POST', body: { ...enquiry, submission_id: 'def' } });
  await t.close();
  assert.equal(a.body.id, b.body.id);
  assert.notEqual(other.body.id, a.body.id);
  assert.equal(count(t.db, 'leads'), 2);
  assert.equal(count(t.db, 'outbox'), 2);
});