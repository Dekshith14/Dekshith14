import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'config.json');
const OUTPUT_PATH = path.join(__dirname, 'data', 'github.json');
const GRAPHQL_URL = 'https://api.github.com/graphql';

const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
const username = config.username;
const token = process.env.GITHUB_TOKEN?.trim();

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = { count: 0, start: null, end: null };
  let run = { count: 0, start: null, end: null };

  for (const day of sorted) {
    if (day.contributionCount > 0) {
      if (run.count === 0) {
        run = { count: 1, start: day.date, end: day.date };
      } else {
        run.count += 1;
        run.end = day.date;
      }
      if (run.count > longest.count) {
        longest = { ...run };
      }
    } else {
      run = { count: 0, start: null, end: null };
    }
  }

  let current = { count: 0, start: null, end: null };
  let idx = sorted.length - 1;
  if (idx >= 0 && sorted[idx].contributionCount === 0) {
    idx -= 1;
  }
  if (idx >= 0 && sorted[idx].contributionCount > 0) {
    current.end = sorted[idx].date;
    while (idx >= 0 && sorted[idx].contributionCount > 0) {
      current.count += 1;
      current.start = sorted[idx].date;
      idx -= 1;
    }
  }

  return { longest, current };
}

async function fetchViaGraphQL() {
  async function graphql(query, variables = {}) {
    const res = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': `${username}-profile-cards`,
      },
      body: JSON.stringify({ query, variables }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`GitHub GraphQL HTTP ${res.status}: ${body.slice(0, 300)}`);
    }

    const json = await res.json();
    if (json.errors?.length) {
      throw new Error(`GitHub GraphQL error: ${json.errors.map((e) => e.message).join('; ')}`);
    }
    return json.data;
  }

  const OVERVIEW_QUERY = `
  query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      login
      name
      followers { totalCount }
      repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
      }
      pullRequests(states: [OPEN, CLOSED, MERGED]) { totalCount }
      issues(states: [OPEN, CLOSED]) { totalCount }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              contributionLevel
            }
          }
        }
      }
    }
  }
  `;

  const REPOS_QUERY = `
  query($login: String!, $after: String) {
    user(login: $login) {
      repositories(
        ownerAffiliations: OWNER
        isFork: false
        privacy: PUBLIC
        first: 100
        after: $after
        orderBy: { field: STARGAZERS, direction: DESC }
      ) {
        pageInfo { hasNextPage endCursor }
        nodes {
          name
          stargazerCount
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node { name color }
            }
          }
        }
      }
    }
  }
  `;

  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - 364);

  const overview = await graphql(OVERVIEW_QUERY, {
    login: username,
    from: from.toISOString(),
    to: to.toISOString(),
  });

  const user = overview.user;
  if (!user) throw new Error(`GitHub user "${username}" not found.`);

  let after = null;
  let hasNextPage = true;
  let totalStars = 0;
  const languageTotals = new Map();

  while (hasNextPage) {
    const page = await graphql(REPOS_QUERY, { login: username, after });
    const repos = page.user.repositories;
    for (const repo of repos.nodes || []) {
      totalStars += repo.stargazerCount || 0;
      for (const edge of repo.languages?.edges || []) {
        const name = edge.node?.name;
        if (!name) continue;
        const existing = languageTotals.get(name) || { name, size: 0, color: edge.node?.color || '#E1141A' };
        existing.size += edge.size || 0;
        languageTotals.set(name, existing);
      }
    }
    hasNextPage = repos.pageInfo.hasNextPage;
    after = repos.pageInfo.endCursor;
  }

  const languages = [...languageTotals.values()].sort((a, b) => b.size - a.size);
  const totalLangSize = languages.reduce((sum, l) => sum + l.size, 0);
  const languagesWithPct = languages.map((l) => ({
    ...l,
    percent: totalLangSize > 0 ? Number(((l.size / totalLangSize) * 100).toFixed(2)) : 0,
  }));

  const calendar = user.contributionsCollection.contributionCalendar;
  const days = calendar.weeks.flatMap((w) => w.contributionDays);

  return {
    isSample: false,
    fetchedAt: new Date().toISOString(),
    username: user.login,
    followers: user.followers.totalCount,
    stats: {
      commits: user.contributionsCollection.totalCommitContributions,
      prs: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
      stars: totalStars,
      repos: user.repositories.totalCount,
    },
    calendar: {
      totalContributions: calendar.totalContributions,
      weeks: calendar.weeks,
    },
    streaks: computeStreaks(days),
    languages: languagesWithPct,
  };
}

async function fetchViaPublicWeb() {
  const headers = { 'User-Agent': `${username}-profile-cards` };
  const [userRes, reposRes, prsRes, issuesRes, contribRes] = await Promise.all([
    fetch(`https://api.github.com/users/${username}`, { headers }),
    fetch(`https://api.github.com/users/${username}/repos?per_page=100&type=owner`, { headers }),
    fetch(`https://api.github.com/search/issues?q=author:${username}+type:pr`, { headers }),
    fetch(`https://api.github.com/search/issues?q=author:${username}+type:issue`, { headers }),
    fetch(`https://github.com/users/${username}/contributions`, { headers }),
  ]);

  if (!userRes.ok || !reposRes.ok || !contribRes.ok) {
    throw new Error(`Public GitHub fetch failed (${userRes.status}/${reposRes.status}/${contribRes.status})`);
  }

  const [user, repos, prsJson, issuesJson, contribHtml] = await Promise.all([
    userRes.json(),
    reposRes.json(),
    prsRes.ok ? prsRes.json() : { total_count: 0 },
    issuesRes.ok ? issuesRes.json() : { total_count: 0 },
    contribRes.text(),
  ]);

  // Parse public contribution calendar cells + tooltip counts
  const levelNames = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
  const cellMap = new Map();
  const cellRegex = /<td[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-level="(\d)"[^>]*>[\s\S]*?<\/td>/g;
  for (const m of contribHtml.matchAll(cellRegex)) {
    const [, date, lvlStr] = m;
    cellMap.set(date, { date, level: Number(lvlStr), count: 0 });
  }

  // Extract tooltip counts: e.g. id="contribution-day-component-..." ... >12 contributions on ...<
  const tipRegex = /data-date="(\d{4}-\d{2}-\d{2})"[^>]*id="([^"]+)"[\s\S]*?<tool-tip[^>]*for="\2"[^>]*>([^<]+)<\/tool-tip>/g;
  for (const m of contribHtml.matchAll(tipRegex)) {
    const [, date, , text] = m;
    const entry = cellMap.get(date);
    if (!entry) continue;
    const numMatch = text.match(/^(\d+)\s+contribution/);
    entry.count = numMatch ? Number(numMatch[1]) : 0;
  }

  // Fallback if tooltip order differed: match tooltip text by date string inside tool-tip
  const sortedDates = [...cellMap.keys()].sort();
  const days = sortedDates.map((date) => {
    const c = cellMap.get(date);
    const count = c.count > 0 ? c.count : c.level > 0 ? c.level * 2 : 0;
    return {
      date,
      contributionCount: count,
      contributionLevel: levelNames[c.level] || 'NONE',
    };
  });

  // Group into Sunday-aligned weeks
  const weeks = [];
  let curWeek = [];
  for (const day of days) {
    const dow = new Date(`${day.date}T00:00:00Z`).getUTCDay();
    if (dow === 0 && curWeek.length > 0) {
      weeks.push({ contributionDays: curWeek });
      curWeek = [];
    }
    curWeek.push(day);
  }
  if (curWeek.length > 0) weeks.push({ contributionDays: curWeek });

  const totalMatch = contribHtml.match(/([\d,]+)\s+contributions?\s+in the last year/i);
  const parsedTotal = totalMatch ? Number(totalMatch[1].replaceAll(',', '')) : days.reduce((s, d) => s + d.contributionCount, 0);

  const ownRepos = Array.isArray(repos) ? repos.filter((r) => !r.fork) : [];
  const totalStars = ownRepos.reduce((s, r) => s + (r.stargazers_count || 0), 0);

  const langCounts = new Map();
  for (const r of ownRepos) {
    if (!r.language) continue;
    langCounts.set(r.language, (langCounts.get(r.language) || 0) + Math.max(1, r.size || 1));
  }
  const langsSorted = [...langCounts.entries()]
    .map(([name, size]) => ({ name, size }))
    .sort((a, b) => b.size - a.size);
  const totalLangSize = langsSorted.reduce((s, l) => s + l.size, 0) || 1;

  return {
    isSample: false,
    fetchedAt: new Date().toISOString(),
    username: user.login || username,
    followers: user.followers || 0,
    stats: {
      commits: parsedTotal,
      prs: prsJson.total_count ?? 0,
      issues: issuesJson.total_count ?? 0,
      stars: totalStars,
      repos: ownRepos.length || user.public_repos || 0,
    },
    calendar: {
      totalContributions: parsedTotal,
      weeks,
    },
    streaks: computeStreaks(days),
    languages: langsSorted.map((l) => ({
      name: l.name,
      size: l.size,
      percent: Number(((l.size / totalLangSize) * 100).toFixed(2)),
    })),
  };
}

try {
  let payload;
  if (token) {
    console.log(`[fetch] Fetching GitHub GraphQL data for ${username}...`);
    payload = await fetchViaGraphQL();
  } else {
    console.log(`[fetch] GITHUB_TOKEN not set; fetching public GitHub profile data for ${username}...`);
    payload = await fetchViaPublicWeb();
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2), 'utf8');
  console.log(
    `[fetch] Saved ${OUTPUT_PATH} (${payload.calendar.totalContributions} contributions, ${payload.stats.stars} stars, ${payload.stats.repos} repos, ${payload.languages.length} languages).`
  );
} catch (err) {
  if (!token) {
    console.log(`[fetch] Skipping public fetch (${err.message}); exiting cleanly.`);
    process.exit(0);
  }
  throw err;
}
