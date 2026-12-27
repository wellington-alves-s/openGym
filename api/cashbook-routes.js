/* The routes of the trainer's cash book (cashbook.js). Spread into trainer-routes.js's table, so they
 * exist only with TRAINER_MODE on. Nothing of it is audited. No `await` between reading the file and
 * writing it, so two writes cannot lose each other. */
import { BUILTIN, checkCategory, checkEntry, readCashbook, writeCashbook } from './cashbook.js';
import { validId } from './trainer-store.js';

const ITEM_PATH = /^\/api\/trainer\/cashbook\/(entries|categories)\/([^/]+)$/;

// The route key for a path with an id, or null. Sets req.itemId to the segment as sent.
export function cashbookKey(req, pathname) {
  const m = ITEM_PATH.exec(pathname);
  if (!m) return null;
  req.itemId = m[2];
  return `${req.method} /api/trainer/cashbook/${m[1]}/{id}`;
}

const MAX_ENTRIES = 5000, MAX_CATEGORIES = 30;
const goodId = id => validId(id) && !BUILTIN.in.includes(id) && !BUILTIN.out.includes(id);

export function cashbookRoutes({ json, readBody, DATA, trainerGuard }) {
  const refuse = (res, code) => json(res, 400, { error: code.replace(/-/g, ' '), code });
  const save = (res, trainer, book) => json(res, 200, { cashbook: writeCashbook(DATA, trainer.id, book) });

  // → { trainer, id, book }, or null after the answer.
  const open = (req, res) => {
    const trainer = trainerGuard(req, res); if (!trainer) return null;
    const id = req.itemId;
    if (!goodId(id)) { refuse(res, 'bad-id'); return null; }
    return { trainer, id, book: readCashbook(DATA, trainer.id) };
  };

  return {
    'GET /api/trainer/cashbook': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      json(res, 200, readCashbook(DATA, trainer.id));
    },

    'PUT /api/trainer/cashbook/entries/{id}': async (req, res) => {
      const body = await readBody(req);
      const g = open(req, res); if (!g) return;
      const { trainer, id, book } = g;
      const { value, code } = checkEntry(body, book);
      if (code) return refuse(res, code);
      const i = book.entries.findIndex(e => e.id === id);
      if (i >= 0) book.entries[i] = { id, ...value };
      else if (book.entries.length >= MAX_ENTRIES) return refuse(res, 'too-many-entries');
      else book.entries.push({ id, ...value });
      save(res, trainer, book);
    },

    'DELETE /api/trainer/cashbook/entries/{id}': async (req, res) => {
      const g = open(req, res); if (!g) return;
      const { trainer, id, book } = g;
      const entries = book.entries.filter(e => e.id !== id);
      if (entries.length === book.entries.length) return json(res, 200, { cashbook: book });
      save(res, trainer, { ...book, entries });
    },

    'PUT /api/trainer/cashbook/categories/{id}': async (req, res) => {
      const body = await readBody(req);
      const g = open(req, res); if (!g) return;
      const { trainer, id, book } = g;
      const { value, code } = checkCategory(body);
      if (code) return refuse(res, code);
      const i = book.categories.findIndex(c => c.id === id);
      if (i >= 0) {
        // Its entries are of the old type, so the type stays.
        if (book.categories[i].type !== value.type) return refuse(res, 'bad-type');
        book.categories[i] = { id, ...value };
      } else {
        if (book.categories.filter(c => c.type === value.type).length >= MAX_CATEGORIES) return refuse(res, 'too-many-categories');
        book.categories.push({ id, ...value });
      }
      save(res, trainer, book);
    },

    'DELETE /api/trainer/cashbook/categories/{id}': async (req, res) => {
      const g = open(req, res); if (!g) return;
      const { trainer, id, book } = g;
      const gone = book.categories.find(c => c.id === id);
      if (!gone) return json(res, 200, { cashbook: book });
      save(res, trainer, {
        categories: book.categories.filter(c => c !== gone),
        entries: book.entries.map(e => (e.category === id ? { ...e, category: 'other-' + gone.type } : e))
      });
    }
  };
}
