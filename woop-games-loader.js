// Mount with <section data-woop-games></section> and load this file as type="module".
// Mirror games/ and covers/ beside the module for a self-hosted catalog.
const source = new URL('./games.json', import.meta.url);
const snapshot = [
  {
    "id": "wooploop",
    "title": "WoopLoop",
    "version": "1.0.3",
    "status": "public",
    "category": "arcade",
    "featuredRank": 1,
    "path": "games/wooploop/index.html",
    "cover": "covers/wooploop.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "tierisch-sauber",
    "title": "Tierisch sauber",
    "version": "1.0.0",
    "status": "public",
    "category": "casual",
    "featuredRank": 2,
    "path": "games/tierisch-sauber/index.html",
    "cover": "covers/tierisch-sauber.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "woop-chess",
    "title": "Woop Chess",
    "version": "0.1.9",
    "status": "public",
    "category": "classic",
    "featuredRank": 3,
    "path": "games/woop-chess/index.html",
    "cover": "covers/woop-chess.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "4-in-a-row-duel",
    "title": "4 in a Row Duel",
    "version": "0.1.7",
    "status": "public",
    "category": "classic",
    "featuredRank": null,
    "path": "games/4-in-a-row-duel/index.html",
    "cover": "covers/4-in-a-row-duel.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "woop-domino",
    "title": "Woop Domino",
    "version": "0.1.6",
    "status": "public",
    "category": "classic",
    "featuredRank": null,
    "path": "games/woop-domino/index.html",
    "cover": "covers/woop-domino.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "othello-duel",
    "title": "Othello Duel",
    "version": "0.1.2",
    "status": "public",
    "category": "classic",
    "featuredRank": null,
    "path": "games/othello-duel/index.html",
    "cover": "covers/othello-duel.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "muehle-dame-duo",
    "title": "Mühle & Dame Duo",
    "version": "0.1.3",
    "status": "public",
    "category": "classic",
    "featuredRank": null,
    "path": "games/muehle-dame-duo/index.html",
    "cover": "covers/muehle-dame-duo.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "woop-kniffel",
    "title": "Woop Kniffel",
    "version": "0.1.2",
    "status": "public",
    "category": "classic",
    "featuredRank": null,
    "path": "games/woop-kniffel/index.html",
    "cover": "covers/woop-kniffel.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "bucket-chaos",
    "title": "Bucket Chaos",
    "version": "1.99.119",
    "status": "public",
    "category": "arcade",
    "featuredRank": null,
    "path": "games/bucket-chaos/index.html",
    "cover": "covers/bucket-chaos.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "orbs-around-the-world",
    "title": "Orbs Around the World",
    "version": "1.0.0-rc1+117",
    "status": "public",
    "category": "arcade",
    "featuredRank": null,
    "path": "games/orbs-around-the-world/index.html",
    "cover": "covers/orbs-around-the-world.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "coral-drift",
    "title": "Coral Drift",
    "version": "0.99-rc22+111",
    "status": "public",
    "category": "arcade",
    "featuredRank": null,
    "path": "games/coral-drift/index.html",
    "cover": "covers/coral-drift.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "blackout-grid-hacker",
    "title": "Blackout Grid Hacker",
    "version": "v13",
    "status": "public",
    "category": "puzzle",
    "featuredRank": null,
    "path": "games/blackout-grid-hacker/index.html",
    "cover": "covers/blackout-grid-hacker.png",
    "offlineReady": true,
    "available": true
  },
  {
    "id": "muellaurant",
    "title": "Müllaurant",
    "version": "1.0.0",
    "status": "public",
    "category": "casual",
    "featuredRank": null,
    "path": "games/muellaurant/index.html",
    "cover": "covers/muellaurant.png",
    "offlineReady": true,
    "available": true
  }
];
const strings = {
  de: ['Top-Favoriten', 'Spielekatalog', 'Nur Klassiker', 'Zurück', 'Weiter', 'Keine Spiele vorhanden.', 'Build ausstehend'],
  en: ['Top favorites', 'Game catalog', 'Classics only', 'Previous', 'Next', 'No games to show.', 'Build pending'],
};

function publicGames(entries) {
  if (!Array.isArray(entries)) throw new TypeError('Expected a game catalog array');
  return entries.filter(game => game?.status === 'public' &&
    typeof game.id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(game.id) &&
    typeof game.title === 'string' && game.path === 'games/' + game.id + '/index.html' &&
    game.cover === 'covers/' + game.id + '.png');
}

async function getCatalog(url) {
  const key = 'woop-games:v6:' + url;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!response.ok) throw new Error('Catalog request failed');
    const games = publicGames(await response.json());
    try { localStorage.setItem(key, JSON.stringify(games)); } catch {}
    return games;
  } catch {
    try {
      const cached = localStorage.getItem(key);
      if (cached) return publicGames(JSON.parse(cached));
    } catch {}
    return publicGames(snapshot);
  }
}

export async function mountWoopGames(root, {
  language = root.dataset.lang || new URLSearchParams(location.search).get('lang') || document.documentElement.lang,
  catalogURL = root.dataset.catalog || source,
  assetBase = root.dataset.assets || new URL('./', import.meta.url),
  games,
} = {}) {
  const lang = /^en(?:-|$)/i.test(language) ? 'en' : 'de';
  const [favorites, catalog, classics, previous, next, empty, pending] = strings[lang];
  const entries = games === undefined ? await getCatalog(catalogURL) : publicGames(games);
  const base = new URL(assetBase, document.baseURI);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const availability = new Map();
  root.lang = lang;
  root.replaceChildren();

  function add(parent, tag, text = '') {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  }

  function ready(game) {
    if (game.available !== true) return Promise.resolve(false);
    if (!availability.has(game.id)) {
      const check = (path, type) => fetch(new URL(path, base), {
        method: 'HEAD', signal: AbortSignal.timeout(3500),
      }).then(response => response.ok && response.headers.get('content-type')?.startsWith(type));
      availability.set(game.id, Promise.all([check(game.path, 'text/html'), check(game.cover, 'image/png')])
        .then(results => results.every(Boolean)).catch(() => false));
    }
    return availability.get(game.id);
  }

  function cards(list, items) {
    list.replaceChildren();
    for (const game of items) {
      const item = add(list, 'li');
      add(item, 'strong', game.title);
      const status = add(item, 'small');
      ready(game).then(available => {
        if (!available) { status.textContent = ' · ' + pending; return; }
        item.replaceChildren();
        const link = add(item, 'a');
        link.href = new URL(game.path, base);
        const cover = add(link, 'img');
        cover.src = new URL(game.cover, base);
        cover.alt = '';
        cover.loading = 'lazy';
        add(link, 'strong', game.title);
      });
    }
  }

  const ranked = entries.filter(game => Number.isInteger(game.featuredRank) && game.featuredRank > 0)
    .sort((a, b) => a.featuredRank - b.featuredRank).slice(0, 3);
  if (ranked.length) {
    const featured = add(root, 'section');
    add(featured, 'h2', favorites);
    cards(add(featured, 'ul'), ranked);
  }
  const section = add(root, 'section');
  add(section, 'h2', catalog);
  const label = add(section, 'label');
  const filter = add(label, 'input');
  filter.type = 'checkbox';
  label.append(' ' + classics);
  const list = add(section, 'ul');
  const message = add(section, 'p');
  message.setAttribute('role', 'status');
  const controls = add(section, 'div');
  const back = add(controls, 'button', previous);
  const indicator = add(controls, 'span');
  indicator.setAttribute('aria-live', 'polite');
  const forward = add(controls, 'button', next);
  back.type = forward.type = 'button';
  let page = 0;
  function update() {
    const items = filter.checked ? entries.filter(game => game.category === 'classic') : entries;
    const total = Math.ceil(items.length / 8);
    cards(list, items.slice(page * 8, (page + 1) * 8));
    message.textContent = total ? '' : empty;
    controls.hidden = total < 2;
    back.disabled = page === 0;
    forward.disabled = page + 1 >= total;
    indicator.textContent = total ? ' ' + (page + 1) + ' / ' + total + ' ' : '';
  }
  filter.addEventListener('change', () => { page = 0; update(); });
  back.addEventListener('click', () => { page--; update(); });
  forward.addEventListener('click', () => { page++; update(); });
  update();
}

for (const root of document.querySelectorAll('[data-woop-games]')) mountWoopGames(root);
