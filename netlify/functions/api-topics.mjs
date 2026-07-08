// Topic queue (Jon's entries, always first priority) and the permanent
// topic history that keeps anything from repeating.
import { checkAuth, json } from './lib/auth.mjs';
import { readJson, updateJson } from './lib/store.mjs';

const QUEUE_PATH = 'data/topics-queue.json';
const HISTORY_PATH = 'data/topic-history.json';
const EMPTY_QUEUE = { topics: [] };
const EMPTY_HISTORY = { topics: [] };

function normTopic(t) {
  return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export default async (req) => {
  const auth = checkAuth(req);
  if (!auth.ok) return auth.res;

  try {
    if (req.method === 'GET') {
      const queue = (await readJson(QUEUE_PATH, EMPTY_QUEUE)) || EMPTY_QUEUE;
      const history = (await readJson(HISTORY_PATH, EMPTY_HISTORY)) || EMPTY_HISTORY;
      return json({ queue: queue.topics, history: history.topics });
    }

    if (req.method !== 'POST') return json({ error: 'GET or POST only.' }, 405);
    const body = await req.json().catch(() => ({}));

    if (body.action === 'add') {
      const topic = String(body.topic || '').trim();
      if (!topic) return json({ error: 'Topic text is required.' }, 400);
      if (topic.length > 300) return json({ error: 'Keep topics under 300 characters.' }, 400);

      const history = (await readJson(HISTORY_PATH, EMPTY_HISTORY)) || EMPTY_HISTORY;
      if (history.topics.some((t) => normTopic(t.topic) === normTopic(topic))) {
        return json({ error: 'That topic is already in the used history. Topics never repeat.' }, 409);
      }
      let added = null;
      await updateJson(QUEUE_PATH, EMPTY_QUEUE, (q) => {
        q.topics = q.topics || [];
        if (q.topics.some((t) => !t.used && normTopic(t.topic) === normTopic(topic))) {
          throw new Error('That topic is already waiting in the queue.');
        }
        added = { topic, addedAt: new Date().toISOString(), used: null };
        q.topics.push(added);
        return q;
      }, `Topics queue: add "${topic.slice(0, 60)}"`);
      return json({ added });
    }

    if (body.action === 'remove') {
      const topic = String(body.topic || '');
      await updateJson(QUEUE_PATH, EMPTY_QUEUE, (q) => {
        const before = (q.topics || []).length;
        q.topics = (q.topics || []).filter((t) => t.used || t.topic !== topic);
        if (q.topics.length === before) throw new Error('Topic not found in the unused queue.');
        return q;
      }, `Topics queue: remove "${topic.slice(0, 60)}"`);
      return json({ removed: topic });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (err) {
    return json({ error: err.message }, err.message.includes('already') ? 409 : 500);
  }
};
