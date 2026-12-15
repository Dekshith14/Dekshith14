import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'config.json');
const OUTPUT_PATH = path.join(__dirname, 'data', 'github.json');
const GRAPHQL_URL = 'https://api.github.com/graphql';

const token = process.env.GITHUB_TOKEN?.trim();
if (!token) {
  console.log('[fetch] GITHUB_TOKEN not set; skipping fetch (renderer will use sample data if no cached data exists).');
  process.exit(0);
}

const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
const username = config.username;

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
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      restrictedContributionsCount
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
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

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
  // Allow today to be 0 if yesterday has contributions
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

const to = new Date();
const from = new Date(to);
from.setUTCDate(from.getUTCDate() - 364);

console.log(`[fetch] Fetching GitHub data for ${username}...`);
const overview = await graphql(OVERVIEW_QUERY, {
  login: username,
  from: from.toISOString(),
  to: to.toISOString(),
});

const user = overview.user;
if (!user) {
  throw new Error(`GitHub user "${username}" not found.`);
}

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
const streaks = computeStreaks(days);

const payload = {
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
  streaks,
  languages: languagesWithPct,
};

await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2), 'utf8');
console.log(`[fetch] Saved ${OUTPUT_PATH} (${calendar.totalContributions} contributions, ${totalStars} stars, ${languagesWithPct.length} languages).`);
