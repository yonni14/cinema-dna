import test from 'node:test';
import assert from 'node:assert/strict';
import { getCatalog, getCatalogFilms, getFilmDetail, CATALOG_DETAIL_FIELDS, CATALOG_SECRET_FIELDS } from '../lib/corpus.js';

// קטלוג דמה: שני סרטים עם כל שדות הפירוט ועם שדה ציון שאסור שיידלף.
const films = [
  { id: 'a', h_title: 'א', year: 2001, description: 'תקציר א', themes: ['אבל'], wiki_url: 'https://he.wikipedia.org/wiki/a', dna: { chamber_intimacy: 5 }, confidence: 0.9 },
  { id: 'b', h_title: 'ב', year: 1999, description: 'תקציר ב', themes: ['גאולה'], wiki_url: 'https://example.org/b' },
];
const raw = JSON.stringify({ v: 7, count: 2, films });
const env = { SCORES_KV: { get: async (key) => (key === 'catalog:current' ? raw : null) } };

test('catalog split', async (t) => {
  await t.test('the public catalog drops score fields and detail fields', async () => {
    const parsed = JSON.parse(await getCatalog(env));
    assert.equal(parsed.v, 7);
    assert.equal(parsed.count, 2);
    assert.equal(parsed.films.length, 2);
    for (const film of parsed.films) {
      for (const key of [...CATALOG_DETAIL_FIELDS, ...CATALOG_SECRET_FIELDS]) {
        assert.equal(key in film, false, `${key} leaked into the public catalog`);
      }
    }
    // שאר המטא-דאטה נשאר
    assert.equal(parsed.films[0].h_title, 'א');
    assert.equal(parsed.films[0].year, 2001);
  });

  await t.test('the full list keeps detail fields for the server-rendered film pages', async () => {
    const list = await getCatalogFilms(env);
    assert.equal(list.length, 2);
    assert.equal(list[0].description, 'תקציר א');
    assert.deepEqual(list[1].themes, ['גאולה']);
    assert.equal(list[0].wiki_url, 'https://he.wikipedia.org/wiki/a');
  });

  await t.test('a single film detail is available by id', async () => {
    assert.deepEqual(await getFilmDetail(env, 'a'), {
      description: 'תקציר א',
      themes: ['אבל'],
      wiki_url: 'https://he.wikipedia.org/wiki/a',
    });
    assert.equal(await getFilmDetail(env, 'missing'), null);
  });
});
