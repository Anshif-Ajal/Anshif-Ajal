import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(__dirname, "config.json");
const DATA_PATH = path.join(__dirname, "data", "github.json");

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = { length: 0, start: "", end: "" };
  let runLen = 0;
  let runStart = "";

  for (const day of sorted) {
    if (day.count > 0) {
      if (runLen === 0) runStart = day.date;
      runLen++;
      if (runLen >= longest.length) {
        longest = { length: runLen, start: runStart, end: day.date };
      }
    } else {
      runLen = 0;
    }
  }

  let currentLen = 0;
  let currentStart = "";
  let currentEnd = "";
  let idx = sorted.length - 1;
  // Allow today to be 0 if yesterday had activity
  if (idx >= 0 && sorted[idx].count === 0) idx--;
  while (idx >= 0 && sorted[idx].count > 0) {
    if (currentLen === 0) currentEnd = sorted[idx].date;
    currentStart = sorted[idx].date;
    currentLen++;
    idx--;
  }

  return {
    current: { length: currentLen, start: currentStart, end: currentEnd },
    longest,
  };
}

function computeDayOfWeek(days) {
  const labels = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const totals = Array(7).fill(0);
  for (const d of days) {
    const dt = new Date(`${d.date}T00:00:00Z`);
    totals[dt.getUTCDay()] += d.count;
  }
  const maxVal = Math.max(...totals);
  const peakIdx = maxVal > 0 ? totals.indexOf(maxVal) : -1;
  return {
    labels,
    totals,
    peakDay: peakIdx >= 0 ? labels[peakIdx] : "—",
    peakCount: maxVal,
    ratios: totals.map((v) => (maxVal > 0 ? Number((v / maxVal).toFixed(4)) : 0)),
  };
}

function parseTagAttrs(attrStr) {
  const out = {};
  const re = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) out[m[1]] = m[2];
  return out;
}

function parseContributionsHtml(html) {
  const totalMatch = html.match(/(\d[\d,]*)\s+contributions?\s+in the last year/i);
  const parsedHeadingTotal = totalMatch ? Number(totalMatch[1].replaceAll(",", "")) : null;

  // Map tooltip id -> exact contribution count
  const tipCounts = new Map();
  const tipRe = /<tool-tip\b([^>]*)>([\s\S]*?)<\/tool-tip>/g;
  let tm;
  while ((tm = tipRe.exec(html)) !== null) {
    const attrs = parseTagAttrs(tm[1]);
    if (!attrs.for) continue;
    const txt = tm[2].replace(/<[^>]+>/g, "").trim();
    if (/^No contributions/i.test(txt)) {
      tipCounts.set(attrs.for, 0);
    } else {
      const numMatch = txt.match(/(\d[\d,]*)\s+contributions?/i);
      if (numMatch) tipCounts.set(attrs.for, Number(numMatch[1].replaceAll(",", "")));
    }
  }

  // Extract all calendar day cells
  const dayMap = new Map();
  const tdRe = /<td\b([^>]*\bdata-date="[^"]+"[^>]*)>/g;
  let dm;
  while ((dm = tdRe.exec(html)) !== null) {
    const attrs = parseTagAttrs(dm[1]);
    const date = attrs["data-date"];
    if (!date) continue;
    const level = Number(attrs["data-level"] || 0);
    const id = attrs.id || "";
    const exactCount = tipCounts.has(id) ? tipCounts.get(id) : level;
    dayMap.set(date, { date, count: exactCount, level });
  }

  const allDays = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (allDays.length === 0) {
    throw new Error("Could not parse contribution days from GitHub HTML");
  }

  // Group into Sunday-aligned weeks (last 52 weeks)
  const weeks = [];
  let currentWeek = [];
  for (const day of allDays) {
    const dow = new Date(`${day.date}T00:00:00Z`).getUTCDay();
    if (dow === 0 && currentWeek.length > 0) {
      weeks.push({ days: currentWeek });
      currentWeek = [];
    }
    currentWeek.push(day);
  }
  if (currentWeek.length > 0) weeks.push({ days: currentWeek });

  const trimmedWeeks = weeks.slice(-52);
  const flatDays = trimmedWeeks.flatMap((w) => w.days);
  const sumCount = flatDays.reduce((s, d) => s + d.count, 0);

  return {
    totalContributions: parsedHeadingTotal !== null ? parsedHeadingTotal : sumCount,
    weeks: trimmedWeeks,
    flatDays,
  };
}

function finalizeCalendar(weeks, totalContributions) {
  const flatDays = weeks.flatMap((w) => w.days);
  const weeklyVelocity = weeks.map((wk) =>
    wk.days.reduce((sum, d) => sum + d.count, 0)
  );
  const streaks = computeStreaks(flatDays);
  const dayOfWeek = computeDayOfWeek(flatDays);

  let peakDay = { date: "", count: 0 };
  for (const d of flatDays) {
    if (d.count > peakDay.count) peakDay = { date: d.date, count: d.count };
  }

  return {
    totalContributions,
    weeks,
    weeklyVelocity,
    streaks,
    dayOfWeek,
    peakDay,
  };
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "anshif-ajal-profile-generator",
      Accept: "application/vnd.github+json",
      ...headers,
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

async function fetchPublicData(config) {
  const login = config.owner.username;
  const [user, repos, prsRes, issuesRes, contribHtml] = await Promise.all([
    fetchJson(`https://api.github.com/users/${login}`),
    fetchJson(`https://api.github.com/users/${login}/repos?per_page=100&type=owner`),
    fetchJson(`https://api.github.com/search/issues?q=author:${login}+type:pr`),
    fetchJson(`https://api.github.com/search/issues?q=author:${login}+type:issue`),
    fetch(`https://github.com/users/${login}/contributions`, {
      headers: { "User-Agent": "anshif-ajal-profile-generator" },
    }).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} for contributions HTML`);
      return r.text();
    }),
  ]);

  const parsed = parseContributionsHtml(contribHtml);
  const ownRepos = Array.isArray(repos) ? repos.filter((r) => !r.fork) : [];
  const totalStars = ownRepos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);

  const repoMap = new Map();
  for (const r of ownRepos) repoMap.set(r.name.toLowerCase(), r);

  const projects = {};
  for (const p of config.projects) {
    const repoName = p.repo.split("/")[1]?.toLowerCase() || "";
    const match = repoMap.get(repoName);
    projects[p.id] = {
      stars: match ? match.stargazers_count : null,
      forks: match ? match.forks_count : null,
      existsOnGithub: Boolean(match),
    };
  }

  return {
    source: "github-public-live",
    generatedAt: new Date().toISOString(),
    username: login,
    stats: {
      commits: parsed.totalContributions,
      prs: prsRes.total_count ?? 0,
      issues: issuesRes.total_count ?? 0,
      stars: totalStars,
      repos: user.public_repos ?? ownRepos.length,
      followers: user.followers ?? 0,
    },
    calendar: finalizeCalendar(parsed.weeks, parsed.totalContributions),
    languages: config.data?.preserveCuratedLanguages
      ? config.curatedLanguages
      : computePublicRepoLanguages(ownRepos),
    languagesSource: config.data?.preserveCuratedLanguages ? "curated" : "github-public",
    projects,
  };
}

function computePublicRepoLanguages(ownRepos) {
  const counts = new Map();
  for (const r of ownRepos) {
    if (!r.language) continue;
    counts.set(r.language, (counts.get(r.language) || 0) + Math.max(1, r.size || 1));
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const sum = sorted.reduce((a, [, v]) => a + v, 0) || 1;
  return sorted.map(([name, sizeKb]) => ({
    name,
    bytes: sizeKb * 1024,
    repos: ownRepos.filter((r) => r.language === name).length,
    percentage: Math.round((sizeKb / sum) * 100),
  }));
}

async function fetchGraphQLData(token, config) {
  const login = config.owner.username;
  const query = `
    query ($login: String!) {
      user(login: $login) {
        followers { totalCount }
        contributionsCollection {
          totalCommitContributions
          restrictedContributionsCount
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
        pullRequests(states: [OPEN, CLOSED, MERGED]) { totalCount }
        issues(states: [OPEN, CLOSED]) { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: UPDATED_AT, direction: DESC }) {
          totalCount
          nodes {
            name
            stargazerCount
            forkCount
            languages(first: 8, orderBy: { field: SIZE, direction: DESC }) {
              edges { size node { name } }
            }
          }
        }
      }
    }
  `;

  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "anshif-ajal-profile-generator",
    },
    body: JSON.stringify({ query, variables: { login } }),
  });
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(JSON.stringify(json.errors));

  const user = json.data.user;
  const cal = user.contributionsCollection.contributionCalendar;
  const weeks = cal.weeks.slice(-52).map((w) => ({
    days: w.contributionDays.map((d) => ({
      date: d.date,
      count: d.contributionCount,
    })),
  }));

  let totalStars = 0;
  const langBytes = new Map();
  const langRepos = new Map();
  const repoMap = new Map();

  for (const repo of user.repositories.nodes) {
    totalStars += repo.stargazerCount;
    repoMap.set(repo.name.toLowerCase(), repo);
    const seen = new Set();
    for (const edge of repo.languages.edges) {
      const name = edge.node.name;
      langBytes.set(name, (langBytes.get(name) || 0) + edge.size);
      if (!seen.has(name)) {
        seen.add(name);
        langRepos.set(name, (langRepos.get(name) || 0) + 1);
      }
    }
  }

  const sortedLangs = [...langBytes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const topSum = sortedLangs.reduce((a, [, v]) => a + v, 0) || 1;
  const liveLanguages = sortedLangs.map(([name, bytes]) => ({
    name,
    bytes,
    repos: langRepos.get(name) || 1,
    percentage: Math.round((bytes / topSum) * 100),
  }));

  const projects = {};
  for (const p of config.projects) {
    const repoName = p.repo.split("/")[1]?.toLowerCase() || "";
    const match = repoMap.get(repoName);
    projects[p.id] = {
      stars: match ? match.stargazerCount : null,
      forks: match ? match.forkCount : null,
      existsOnGithub: Boolean(match),
    };
  }

  return {
    source: "github-graphql-live",
    generatedAt: new Date().toISOString(),
    username: login,
    stats: {
      commits: cal.totalContributions,
      prs: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
      stars: totalStars,
      repos: user.repositories.totalCount,
      followers: user.followers.totalCount,
    },
    calendar: finalizeCalendar(weeks, cal.totalContributions),
    languages: config.data?.preserveCuratedLanguages ? config.curatedLanguages : liveLanguages,
    languagesSource: config.data?.preserveCuratedLanguages ? "curated" : "github-graphql",
    projects,
  };
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
  await fs.mkdir(path.dirname(DATA_PATH), { recursive: true });

  let dataset;
  if (token) {
    try {
      dataset = await fetchGraphQLData(token, config);
      console.log(`[fetch] GraphQL live fetch succeeded for @${config.owner.username}`);
    } catch (err) {
      console.warn(`[fetch] GraphQL failed (${err.message}); falling back to public GitHub API.`);
    }
  }

  if (!dataset) {
    try {
      dataset = await fetchPublicData(config);
      console.log(`[fetch] Public live fetch succeeded for @${config.owner.username}`);
    } catch (err) {
      console.warn(`[fetch] Public fetch failed (${err.message}); keeping existing dataset.`);
      return;
    }
  }

  await fs.writeFile(DATA_PATH, JSON.stringify(dataset, null, 2) + "\n");
  console.log(
    `[fetch] Wrote ${path.relative(ROOT, DATA_PATH)} — source=${dataset.source}, contributions=${dataset.calendar.totalContributions}, repos=${dataset.stats.repos}, stars=${dataset.stats.stars}, prs=${dataset.stats.prs}, issues=${dataset.stats.issues}, followers=${dataset.stats.followers}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
