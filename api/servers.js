// Live numbers from each community server's public status API, cached at Vercel's edge for 15 s,
// so however many people open the site, each server gets about one request every 15 s.
const servers = require('../data/servers.json');

const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o?.[k] ?? null]));

function slim(d) {
  const announcements = (d.announcements || []).map(a => ({
    style: a.style,
    parts: (a.parts || []).filter(p => typeof p.text === 'string' ||
      (typeof p.link === 'string' && /^https?:\/\//i.test(p.link)))
  }));
  return {
    uptime: d.uptime, counts: d.counts || {}, game_port: d.game_port, spout_port: d.spout_port, ca_sha256: d.ca_sha256,
    players: (d.players || []).map(p => pick(p, ['name', 'game', 'version', 'build', 'mods', 'level', 'online', 'searching', 'presence_short', 'since'])),
    games: (d.games || []).map(g => pick(g, ['name', 'online', 'searching', 'rooms', 'sessions', 'enabled', 'room_size'])),
    announcements
  };
}

module.exports = async (req, res) => {
  const out = await Promise.all(servers.map(async s => {
    const { stats_url, ...info } = s;
    const checked = Date.now() / 1000;
    try {
      const r = await fetch(stats_url, { headers: { 'User-Agent': 'CocoaHub/1.0 (+status mirror)', Accept: 'application/json' },
        signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return { ...info, ok: true, checked, stats: slim(await r.json()) };
    } catch (e) {
      return { ...info, ok: false, checked, error: String(e.message || e).slice(0, 200), stats: null };
    }
  }));
  res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=45');
  res.status(200).json(out);
};
