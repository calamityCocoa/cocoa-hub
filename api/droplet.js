// Project info and latest commits from GitLab, cached for 30 minutes.
const projects = require('../data/projects.json');

module.exports = async (req, res) => {
  const out = await Promise.all(projects.map(async p => {
    const id = encodeURIComponent(p.gitlab);
    const get = u => fetch(u, { headers: { 'User-Agent': 'CocoaHub/1.0' }, signal: AbortSignal.timeout(8000) })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    try {
      const [info, commits] = await Promise.all([
        get(`https://gitlab.com/api/v4/projects/${id}`),
        get(`https://gitlab.com/api/v4/projects/${id}/repository/commits?ref_name=${encodeURIComponent(p.branch)}&per_page=5`)
      ]);
      return { ...p, last_activity: info.last_activity_at, stars: info.star_count,
        commits: commits.map(c => ({ date: c.committed_date, title: c.title, url: c.web_url })) };
    } catch (e) {
      return { ...p, error: String(e.message || e).slice(0, 200) };
    }
  }));
  res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
  res.status(200).json(out);
};
