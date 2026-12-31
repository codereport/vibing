import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const catalog = source.slice(0, source.indexOf("const VIEW_META ="));
const storageKeys = source.slice(source.indexOf("const storageKey ="), source.indexOf("const editableHosts ="));
const persistence = source.slice(source.indexOf("function loadRatings()"), source.indexOf("function escapeHtml("));
const savedScores = {
  "dark-matter": 8.5,
  "flowers-for-algernon": 9.1,
  "speaker-for-the-dead": 9.6,
  "a-scanner-darkly": 7.6,
};

function browser({ stored, legacy, storedStories, defaultStories, readDateOverrides = {}, editable = true, unavailable = false } = {}) {
  const storage = new Map();
  const context = vm.createContext({
    localStorage: {
      getItem(key) {
        if (unavailable) throw new Error("Storage unavailable");
        return storage.get(key) ?? null;
      },
      setItem(key, value) {
        if (unavailable) throw new Error("Storage unavailable");
        storage.set(key, value);
      },
    },
    readDateOverrides,
  });
  const run = (code) => vm.runInContext(code, context);
  run(`${catalog}\n${storageKeys}\nconst canEditRatings = ${editable};\nlet ratings;\nlet storyRatings;\n${persistence}`);
  if (defaultStories) {
    context.defaultStories = defaultStories;
    run("Object.assign(DEFAULT_STORY_RATINGS, defaultStories);");
  }
  if (stored !== undefined) storage.set(run("storageKey"), JSON.stringify(stored));
  if (legacy !== undefined) storage.set(run("legacyStorageKey"), JSON.stringify(legacy));
  if (storedStories !== undefined) storage.set(run("storyRatingsStorageKey"), JSON.stringify(storedStories));
  return {
    run,
    defaults: () => JSON.parse(run("JSON.stringify(DEFAULT_RATINGS)")),
    load: () => JSON.parse(run("ratings = loadRatings(); JSON.stringify(ratings)")),
    loadStories: () => JSON.parse(run("storyRatings = loadStoryRatings(); JSON.stringify(storyRatings)")),
    save(ratings) {
      context.nextRatings = ratings;
      run("ratings = nextRatings; saveRatings();");
    },
    saveStories(scores) {
      context.nextStoryRatings = scores;
      run("storyRatings = nextStoryRatings; saveStoryRatings();");
    },
  };
}

test("an older browser snapshot recovers newer repository scores and keeps local edits", () => {
  const previousScores = browser().defaults();
  for (const id of Object.keys(savedScores)) delete previousScores[id];
  previousScores["dark-forest"] = 9.7;
  const loaded = browser({ stored: previousScores }).load();
  for (const [id, score] of Object.entries(savedScores)) assert.equal(loaded[id], score);
  assert.equal(loaded["dark-forest"], 9.7);
});

test("an explicit removal stays removed when migrating an old browser snapshot", () => {
  const stored = browser().defaults();
  delete stored["dark-matter"];
  const session = browser({ stored, readDateOverrides: { "dark-matter": null } });
  assert.equal(session.load()["dark-matter"], undefined);
  session.save(session.load());
  assert.equal(session.load()["dark-matter"], undefined);
});

test("an imported snapshot can intentionally leave a finished book unscored across reloads", () => {
  const session = browser();
  const imported = session.defaults();
  delete imported["flowers-for-algernon"];
  session.save(imported);
  assert.deepEqual(session.load(), imported);
  session.save({});
  assert.deepEqual(session.load(), {});
});

test("a later repository score appears without replacing another locally edited score", () => {
  const session = browser();
  session.run('delete DEFAULT_RATINGS["dark-matter"];');
  session.save({ ...session.defaults(), "dark-forest": 9.7 });
  session.run('DEFAULT_RATINGS["dark-matter"] = 8.5;');
  const loaded = session.load();
  assert.equal(loaded["dark-matter"], 8.5);
  assert.equal(loaded["dark-forest"], 9.7);
});

test("legacy storage migrates with new defaults while retaining explicit unread overrides", () => {
  const session = browser({
    legacy: { "dark-forest": 9.7 },
    readDateOverrides: { "dark-matter": null },
  });
  const loaded = session.load();
  assert.equal(loaded["dark-forest"], 9.7);
  assert.equal(loaded["flowers-for-algernon"], savedScores["flowers-for-algernon"]);
  assert.equal(loaded["dark-matter"], undefined);
  assert.deepEqual(session.load(), loaded);
});

test("published pages ignore browser ratings", () => {
  const session = browser({ stored: { "dark-forest": 1 }, editable: false });
  assert.deepEqual(session.load(), session.defaults());
});

test("unavailable storage falls back to repository ratings", () => {
  const session = browser({ unavailable: true });
  assert.deepEqual(session.load(), session.defaults());
});

const collectionId = "stories-of-your-life-and-others";
const storyScores = {
  "tower-of-babylon": 9.8,
  understand: 9.3,
  "division-by-zero": 8.8,
  "story-of-your-life": 7,
};

test("the book uses only its three highest story scores and rounds to one decimal", () => {
  const session = browser({ storedStories: { [collectionId]: storyScores } });
  session.loadStories();
  const ranked = JSON.parse(session.run("JSON.stringify(withStoryAverages(loadRatings(), storyRatings))"));
  assert.equal(ranked[collectionId], 9.3);
  assert.equal(ranked["dark-forest"], 10);
});

test("fewer than three story scores stay unranked even when a book score is supplied", () => {
  for (const scores of [{}, { understand: 9 }, { understand: 9, "tower-of-babylon": 10 }]) {
    const session = browser({ storedStories: { [collectionId]: scores }, stored: { [collectionId]: 10 } });
    session.loadStories();
    const ranked = JSON.parse(session.run("JSON.stringify(withStoryAverages(loadRatings(), storyRatings))"));
    assert.equal(ranked[collectionId], undefined);
  }
});

test("story ratings sort numerically and equal scores count as separate stories", () => {
  const session = browser({ storedStories: { [collectionId]: {
    "tower-of-babylon": 1, understand: 10, "division-by-zero": 9, "story-of-your-life": 10,
  } } });
  session.loadStories();
  assert.equal(session.run(`storyAverage(BOOKS.find((book) => book.id === "${collectionId}"), storyRatings["${collectionId}"])`), 9.7);
});

test("story scores survive reloads, and clearing them overrides saved repository scores", () => {
  const session = browser({ defaultStories: { [collectionId]: storyScores } });
  assert.deepEqual(session.loadStories(), { [collectionId]: storyScores });
  session.saveStories({ [collectionId]: { understand: 8.4 } });
  assert.deepEqual(session.loadStories(), { [collectionId]: { understand: 8.4 } });
  session.saveStories({});
  assert.deepEqual(session.loadStories(), { [collectionId]: {} });
});

test("published pages and unavailable storage use repository story scores", () => {
  for (const options of [{ editable: false }, { unavailable: true }]) {
    const session = browser({ ...options, defaultStories: { [collectionId]: storyScores }, storedStories: {} });
    assert.deepEqual(session.loadStories(), { [collectionId]: storyScores });
  }
});

test("unknown stories and invalid story scores cannot affect the collection rating", () => {
  const session = browser({ storedStories: {
    unknown: { understand: 10 },
    [collectionId]: { unknown: 10, understand: 11, "tower-of-babylon": 0, "division-by-zero": "8.24", "story-of-your-life": null },
  } });
  assert.deepEqual(session.loadStories(), { [collectionId]: { "division-by-zero": 8.2 } });
});

test("repository saves preserve story scores, recompute the book score and accept an unrecorded finish date", () => {
  const fixture = mkdtempSync(path.join(tmpdir(), "ai-fi-stories-"));
  try {
    mkdirSync(path.join(fixture, "scripts"));
    cpSync(new URL("../app.js", import.meta.url), path.join(fixture, "app.js"));
    cpSync(new URL("./import-reading-data.mjs", import.meta.url), path.join(fixture, "scripts/import-reading-data.mjs"));
    const payload = {
      ratings: { ...browser().defaults(), [collectionId]: 1 },
      readDates: JSON.parse(browser().run("JSON.stringify(Object.fromEntries(BOOKS.filter((book) => book.readDate).map((book) => [book.id, book.readDate])))")),
      storyRatings: { [collectionId]: storyScores },
    };
    const apply = (data) => spawnSync(process.execPath, [path.join(fixture, "scripts/import-reading-data.mjs"), "-"], {
      input: JSON.stringify(data), encoding: "utf8",
    });
    const readCatalog = () => {
      const updated = readFileSync(path.join(fixture, "app.js"), "utf8");
      return new Function(`${updated.slice(0, updated.indexOf("const VIEW_META ="))}\nreturn { books: BOOKS, ratings: DEFAULT_RATINGS, stories: DEFAULT_STORY_RATINGS };`)();
    };
    let result = apply(payload);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readCatalog().ratings[collectionId], 9.3);
    assert.deepEqual(readCatalog().stories, payload.storyRatings);
    assert.equal(readCatalog().books.find((book) => book.id === collectionId).readDate, null);

    result = apply({ ...payload, readDates: { ...payload.readDates, [collectionId]: "2026-12-30" } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readCatalog().books.find((book) => book.id === collectionId).readDate, "2026-12-30");
    assert.deepEqual(readCatalog().stories, payload.storyRatings);
    assert.equal(readCatalog().ratings[collectionId], 9.3);

    const { storyRatings: omitted, ...legacyPayload } = payload;
    result = apply(legacyPayload);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readCatalog().stories, payload.storyRatings);
    assert.equal(readCatalog().ratings[collectionId], 9.3);

    const beforeInvalidImport = readFileSync(path.join(fixture, "app.js"), "utf8");
    result = apply({ ...payload, storyRatings: { [collectionId]: { unknown: 10 } } });
    assert.equal(result.status, 1);
    assert.equal(readFileSync(path.join(fixture, "app.js"), "utf8"), beforeInvalidImport);

    result = apply({ ...payload, storyRatings: { [collectionId]: { understand: 8 } } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readCatalog().ratings[collectionId], undefined);
    assert.deepEqual(readCatalog().stories, { [collectionId]: { understand: 8 } });
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

function shelf(options = {}) {
  const session = browser({ editable: false, ...options });
  session.load();
  session.loadStories();
  session.run(`
    const currentCollection = "ai-fi";
    const COLLECTION_META = { "ai-fi": { name: "AI-FI" } };
    const viewRoot = { innerHTML: "" };
    const storyRankings = { innerHTML: "" };
    function getVisibleBooks() { return BOOKS; }
    ${source.slice(source.indexOf("function escapeHtml("), source.indexOf("function queueItem("))}
    ${source.slice(source.indexOf("function hasBeenRead("), source.indexOf("function renderStats("))}
    ${source.slice(source.indexOf("function renderDate("), source.indexOf("function hydrateCoverImages("))}
    ${source.slice(source.indexOf("function renderStoryRankings("), source.indexOf("function renderStoryRatings("))}
  `);
  return session;
}

test("By date includes undated finished books after dated reads and excludes unread books", () => {
  const session = shelf();
  const html = session.run("renderDate(); viewRoot.innerHTML;");
  assert.match(html, /Date unknown/);
  assert.match(html, /Read · Date not recorded/);
  assert.ok(html.indexOf("Cover of Stories of Your Life and Others") > html.indexOf("Cover of The Dark Forest"));
  assert.doesNotMatch(html, /Cover of Children of Ruin/);
  assert.equal(session.run(`BOOKS.find((book) => book.id === "${collectionId}").readDate`), null);
});

test("recording a finish date moves the story collection into chronological order", () => {
  const session = shelf();
  const html = session.run(`BOOKS.find((book) => book.id === "${collectionId}").readDate = "2026-12-31"; renderDate(); viewRoot.innerHTML;`);
  assert.ok(html.indexOf("Cover of Stories of Your Life and Others") < html.indexOf("Cover of The Dark Forest"));
  assert.doesNotMatch(html, /Date unknown/);
});

test("published story collections open rankings while regular books remain read-only", () => {
  const session = shelf();
  const collection = session.run(`bookCard(BOOKS.find((book) => book.id === "${collectionId}"))`);
  assert.match(collection, /<button[^>]+aria-label="View story rankings for Stories of Your Life and Others"/);
  assert.match(collection, /aria-haspopup="dialog"/);
  const regularBook = session.run('bookCard(BOOKS.find((book) => book.id === "dark-forest"))');
  assert.doesNotMatch(regularBook, /<button/);
});

test("published story rankings sort scores, highlight the top three and show unrated stories last", () => {
  const session = shelf({ defaultStories: { [collectionId]: storyScores } });
  const html = session.run(`renderStoryRankings(BOOKS.find((book) => book.id === "${collectionId}")); storyRankings.innerHTML;`);
  assert.ok(html.indexOf("Tower of Babylon") < html.indexOf("Understand"));
  assert.ok(html.indexOf("Understand") < html.indexOf("Division by Zero"));
  assert.ok(html.indexOf("Division by Zero") < html.indexOf("Story of Your Life"));
  assert.ok(html.indexOf("Story of Your Life") < html.indexOf("Seventy-Two Letters"));
  assert.equal((html.match(/<li /g) || []).length, 8);
  assert.equal((html.match(/is-top-story/g) || []).length, 3);
  assert.match(html, /Unrated/);
  assert.doesNotMatch(html, /<input|<button/);
});
