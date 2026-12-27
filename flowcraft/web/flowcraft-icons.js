/* ============================================================================
 * FlowCraft Icons — multi-source asset search.
 *
 * The old search hit one endpoint (api.iconify.design) and rendered whatever
 * came back. This turns that into a registry of PROVIDERS so results can be
 * merged from several libraries at once, with each source failing on its own
 * without taking the search down with it.
 *
 * WHY THESE SOURCES AND NOT OTHERS
 * PNG aggregator sites (PNGkey, PNGegg, CleanPNG and friends) publish no API,
 * send no CORS headers, and mostly redistribute other people's copyrighted work
 * without a licence. Reaching them would mean scraping HTML through a proxy you
 * would have to host, it would break whenever they touch their markup, and it
 * would put unlicensed material into user documents. They are deliberately not
 * here. Every provider below either requires no key and serves openly licensed
 * work, or is a first-party API you supply your own key for.
 *
 * Each provider is:
 *   { id, label, kind, needsKey, home, request(q, n, key) -> {url, headers},
 *     parse(json) -> [Result] }
 * Result:
 *   { src, id, kind:"svg"|"raster", thumb, full, title, author, license, link }
 *
 * Pure and fetch-injected, so the query building and response parsing are
 * unit-testable without a network.
 * ==========================================================================*/
(function (root) {
  "use strict";

  const str = v => (typeof v === "string" ? v : "");
  const first = (...v) => v.find(x => typeof x === "string" && x) || "";

  const PROVIDERS = {
    /* ---- no key required ------------------------------------------------ */
    iconify: {
      id: "iconify", label: "Iconify", kind: "svg", needsKey: false,
      home: "https://icon-sets.iconify.design",
      note: "200k+ open-source icons. Vector — recolourable after placing.",
      request: (q, n) => ({ url: `https://api.iconify.design/search?query=${encodeURIComponent(q)}&limit=${n}` }),
      parse(d) {
        return (d && Array.isArray(d.icons) ? d.icons : []).map(id => {
          const ci = str(id).indexOf(":");
          if (ci < 0) return null;
          const p = id.slice(0, ci), nm = id.slice(ci + 1);
          return { src: "iconify", id, kind: "svg",
                   thumb: `https://api.iconify.design/${p}/${nm}.svg?color=%234A5160`,
                   full: id, title: nm.replace(/-/g, " "), author: p,
                   license: "Open source (varies by set)",
                   link: `https://icon-sets.iconify.design/${p}/${nm}/` };
        }).filter(Boolean);
      },
    },

    openverse: {
      id: "openverse", label: "Openverse", kind: "raster", needsKey: false,
      home: "https://openverse.org",
      note: "Creative Commons search across Flickr, Wikimedia, museums and more.",
      request: (q, n) => ({ url: `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${n}` }),
      parse(d) {
        return (d && Array.isArray(d.results) ? d.results : []).map(r => ({
          src: "openverse", id: str(r.id), kind: "raster",
          thumb: first(r.thumbnail, r.url), full: first(r.url, r.thumbnail),
          title: first(r.title, "Untitled"), author: first(r.creator, r.source),
          license: [str(r.license).toUpperCase(), str(r.license_version)].filter(Boolean).join(" "),
          link: first(r.foreign_landing_url, r.detail_url),
        })).filter(r => r.thumb);
      },
    },

    wikimedia: {
      id: "wikimedia", label: "Wikimedia Commons", kind: "raster", needsKey: false,
      home: "https://commons.wikimedia.org",
      note: "Public-domain and CC media, including a lot of SVG diagrams and maps.",
      request: (q, n) => ({ url: "https://commons.wikimedia.org/w/api.php?origin=*&format=json&action=query"
        + "&generator=search&gsrnamespace=6&gsrlimit=" + n
        + "&gsrsearch=" + encodeURIComponent(q)
        + "&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=240" }),
      parse(d) {
        const pages = d && d.query && d.query.pages;
        if (!pages) return [];
        return Object.values(pages).map(pg => {
          const ii = pg && Array.isArray(pg.imageinfo) ? pg.imageinfo[0] : null;
          if (!ii) return null;
          const meta = ii.extmetadata || {};
          const pick = k => str(meta[k] && meta[k].value).replace(/<[^>]*>/g, "").trim();
          return { src: "wikimedia", id: String(pg.pageid || pg.title), kind: "raster",
                   thumb: first(ii.thumburl, ii.url), full: first(ii.url, ii.thumburl),
                   title: str(pg.title).replace(/^File:/, ""), author: pick("Artist"),
                   license: pick("LicenseShortName") || "See Commons",
                   link: first(ii.descriptionurl) };
        }).filter(r => r && r.thumb);
      },
    },

    /* ---- your own API key ------------------------------------------------ */
    pixabay: {
      id: "pixabay", label: "Pixabay", kind: "raster", needsKey: true,
      home: "https://pixabay.com/api/docs/",
      note: "Free photos, illustrations and transparent PNGs. Free key.",
      request: (q, n, key) => ({ url: `https://pixabay.com/api/?key=${encodeURIComponent(key)}`
        + `&q=${encodeURIComponent(q)}&image_type=all&per_page=${Math.max(3, n)}&safesearch=true` }),
      parse(d) {
        return (d && Array.isArray(d.hits) ? d.hits : []).map(h => ({
          src: "pixabay", id: String(h.id), kind: "raster",
          thumb: first(h.previewURL, h.webformatURL), full: first(h.webformatURL, h.largeImageURL, h.previewURL),
          title: str(h.tags), author: str(h.user), license: "Pixabay Content License",
          link: str(h.pageURL),
        })).filter(r => r.thumb);
      },
    },

    pexels: {
      id: "pexels", label: "Pexels", kind: "raster", needsKey: true,
      home: "https://www.pexels.com/api/",
      note: "Free stock photography. Free key, sent as an Authorization header.",
      request: (q, n, key) => ({
        url: `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=${n}`,
        headers: { Authorization: key },
      }),
      parse(d) {
        return (d && Array.isArray(d.photos) ? d.photos : []).map(p => ({
          src: "pexels", id: String(p.id), kind: "raster",
          thumb: first(p.src && p.src.tiny, p.src && p.src.medium),
          full: first(p.src && p.src.large, p.src && p.src.medium, p.src && p.src.original),
          title: first(p.alt, "Photo"), author: str(p.photographer),
          license: "Pexels License", link: str(p.url),
        })).filter(r => r.thumb);
      },
    },

    unsplash: {
      id: "unsplash", label: "Unsplash", kind: "raster", needsKey: true,
      home: "https://unsplash.com/developers",
      note: "Free high-resolution photography. Free key.",
      request: (q, n, key) => ({ url: `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}`
        + `&per_page=${n}&client_id=${encodeURIComponent(key)}` }),
      parse(d) {
        return (d && Array.isArray(d.results) ? d.results : []).map(p => ({
          src: "unsplash", id: String(p.id), kind: "raster",
          thumb: first(p.urls && p.urls.thumb, p.urls && p.urls.small),
          full: first(p.urls && p.urls.regular, p.urls && p.urls.small),
          title: first(p.alt_description, p.description, "Photo"),
          author: str(p.user && p.user.name), license: "Unsplash License",
          link: str(p.links && p.links.html),
        })).filter(r => r.thumb);
      },
    },

    icons8: {
      id: "icons8", label: "Icons8", kind: "raster", needsKey: true,
      home: "https://developers.icons8.com",
      note: "Large icon library. Paid/attribution key — endpoint shape unverified.",
      request: (q, n, key) => ({ url: `https://api.icons8.com/api/iconsets/v5/search?term=${encodeURIComponent(q)}`
        + `&amount=${n}&token=${encodeURIComponent(key)}` }),
      parse(d) {
        const list = (d && (d.icons || (d.result && d.result.icons))) || [];
        return (Array.isArray(list) ? list : []).map(i => ({
          src: "icons8", id: String(i.id || i.commonName || ""), kind: "raster",
          thumb: first(i.url, i.svg, i.png), full: first(i.svg, i.url, i.png),
          title: first(i.commonName, i.name), author: "Icons8",
          license: "Icons8 licence — attribution may be required",
          link: "https://icons8.com",
        })).filter(r => r.thumb);
      },
    },
  };

  const ORDER = ["iconify", "openverse", "wikimedia", "pixabay", "pexels", "unsplash", "icons8"];
  const list = () => ORDER.map(id => PROVIDERS[id]).filter(Boolean);

  /* Search several providers at once.
   * opts: { sources:[id], keys:{id:key}, limit, fetchImpl, timeout }
   * Never rejects: a provider that fails comes back as a status entry so the UI
   * can say WHICH source is down instead of blanking the whole panel. */
  async function searchAll(q, opts) {
    opts = opts || {};
    q = str(q).trim();
    const doFetch = opts.fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(null) : null);
    const limit = opts.limit || 24;
    const keys = opts.keys || {};
    const want = (opts.sources && opts.sources.length ? opts.sources : ["iconify"])
      .map(id => PROVIDERS[id]).filter(Boolean);
    if (!q || !doFetch) return { results: [], status: [] };

    const runs = want.map(async prov => {
      const key = keys[prov.id];
      if (prov.needsKey && !key) return { id: prov.id, ok: false, reason: "needs an API key", results: [] };
      try {
        const req = prov.request(q, limit, key);
        const res = await doFetch(req.url, req.headers ? { headers: req.headers } : undefined);
        if (!res || !res.ok) return { id: prov.id, ok: false, reason: `HTTP ${res && res.status}`, results: [] };
        const json = await res.json();
        return { id: prov.id, ok: true, results: prov.parse(json) || [] };
      } catch (e) {
        return { id: prov.id, ok: false, reason: "unreachable", results: [] };
      }
    });
    const settled = await Promise.all(runs);
    return { results: interleave(settled.map(s => s.results)), status: settled.map(({ id, ok, reason, results }) =>
      ({ id, ok, reason, count: results.length })) };
  }

  /* Round-robin the sources instead of concatenating them, so the first screen
   * of results shows every library rather than 24 icons from whichever one
   * answered first. */
  function interleave(lists) {
    const out = [], seen = new Set();
    const max = Math.max(0, ...lists.map(l => l.length));
    for (let i = 0; i < max; i++) {
      for (const l of lists) {
        const r = l[i];
        if (!r) continue;
        const k = r.src + "|" + r.id;
        if (seen.has(k)) continue;
        seen.add(k); out.push(r);
      }
    }
    return out;
  }

  root.FCIcons = { PROVIDERS, ORDER, list, searchAll, interleave };
})(typeof window !== "undefined" ? window : globalThis);
