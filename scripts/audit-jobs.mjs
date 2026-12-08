#!/usr/bin/env node
/**
 * audit-jobs.mjs — 岗位列表「公司扎堆 / 重复 / 字段覆盖」审计（可复现，零依赖）
 *
 * 背景：docs/JOBS-LIST-DATA-AUDIT.md 是 2026-12-08 的一次手工审计。本脚本把同一套
 * 口径固化成一条命令，Phase 1 改完排序/去重后用它复测同一批指标。
 *
 * 用法（Node >= 20，不需要装依赖）：
 *   node scripts/audit-jobs.mjs
 *   node scripts/audit-jobs.mjs --api http://127.0.0.1:5200 --pages 3 --limit 100
 *   node scripts/audit-jobs.mjs --region 美国
 *   node scripts/audit-jobs.mjs --json          # 只输出 JSON（stdout 可直接 JSON.parse）
 *   node scripts/audit-jobs.mjs --out docs/audit --no-out
 *
 * 参数：
 *   --api <url>       API 站点根，默认 http://127.0.0.1:5200
 *   --pages <n>       抓 1..n 页，默认 3
 *   --limit <n>       每页条数（服务端夹到 1..200），默认 100
 *   --region <text>   透传 region 查询参数，默认不限
 *   --json            机器可读模式：stdout 只有 JSON，人读信息走 stderr
 *   --out <dir>       产物目录，默认 docs/audit；写 jobs-YYYYMMDD-HHmm.{json,md}
 *   --no-out          不写产物文件
 *   --timeout <ms>    单页请求超时，默认 60000
 *   --help / -h
 *
 * 退出码：0 成功；1 API 不可达/超时/响应异常/写文件失败；2 参数错误。
 *
 * 只读：脚本除 --out 目录下的两个审计产物外不写任何文件，不碰业务数据。
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const TOOL = 'audit-jobs';
const VERSION = '1.0.0';

/* ------------------------------------------------------------------ *
 * 阈值与对照基线（改阈值只改这里）
 * ------------------------------------------------------------------ */

const THRESHOLDS = {
  // 首屏 20 条里的唯一公司数下限
  firstScreen20UniqueCompanies: 12,
  // 首屏 20 条里同一公司的最大条数上限（在「去重 + cap=2」后的列表上判定）
  firstScreen20MaxCompany: 2,
  // 合并样本里最大单公司条数占比上限（%）
  mergedTop1SharePct: 15,
  // 薪资覆盖率只记录、不设通过线（见 docs/JOBS-LIST-DATA-AUDIT.md §6 #11）
  salaryCoverageIsRecordOnly: true,
};

// docs/JOBS-LIST-DATA-AUDIT.md 的采样基线，用于自动标注「离审计有多远」。
const REFERENCE = {
  source: 'docs/JOBS-LIST-DATA-AUDIT.md（2026-12-08 13:10-13:21 UTC+8 采样）',
  perPageUniqueCompanies: [20, 34],
  mergedSampleSize: 293,
  firstScreen10Companies: 3,
  cap2Remaining: 107,
};

const DEFAULTS = {
  api: 'http://127.0.0.1:5200',
  pages: 3,
  limit: 100,
  region: '',
  out: 'docs/audit',
  timeoutMs: 60_000,
};

const PLACEHOLDER_REGIONS = new Set(['未注明', '2 locations', '2个地点', 'n/a', 'unknown', '未知']);

/* ------------------------------------------------------------------ *
 * 小工具
 * ------------------------------------------------------------------ */

const norm = (v) => String(v ?? '').trim().toLowerCase();
const top = (list) => String(list ?? '').trim();
const pct = (a, b) => (b > 0 ? round1((a / b) * 100) : 0);
const round1 = (x) => Math.round(x * 10) / 10;
const sum = (arr, fn = (x) => x) => arr.reduce((acc, x) => acc + fn(x), 0);

function filled(v) {
  if (v === null || v === undefined) return false;
  const s = String(v).trim();
  return s !== '' && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined';
}

const companyKey = (j) => norm(j?.company) || '(未注明)';
const companyLabel = (j) => top(j?.company) || '(未注明)';
const regionKey = (j) => norm(j?.region) || '(未注明)';
const regionLabel = (j) => top(j?.region) || '(未注明)';

function tally(jobs, keyFn, labelFn) {
  const map = new Map();
  for (const j of jobs) {
    const key = keyFn(j);
    const hit = map.get(key);
    if (hit) hit.count += 1;
    else map.set(key, { key, name: labelFn(j), count: 1 });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** 按接口顺序找最长「连续同一公司」段。 */
function longestRun(jobs) {
  if (jobs.length === 0) return { company: '', length: 0, startIndex: -1 };
  let best = { company: companyLabel(jobs[0]), length: 1, startIndex: 0 };
  let runStart = 0;
  let runKey = companyKey(jobs[0]);
  for (let i = 1; i < jobs.length; i += 1) {
    const key = companyKey(jobs[i]);
    if (key === runKey) {
      const len = i - runStart + 1;
      if (len > best.length) best = { company: companyLabel(jobs[i]), length: len, startIndex: runStart };
    } else {
      runStart = i;
      runKey = key;
    }
  }
  return best;
}

/** 前 k 条：唯一公司数 + 单公司最大条数（+ 公司清单，便于下钻）。 */
function screenStats(jobs, k) {
  const slice = jobs.slice(0, Math.max(0, Math.min(k, jobs.length)));
  const companies = tally(slice, companyKey, companyLabel);
  const head = companies[0] ?? null;
  return {
    k,
    n: slice.length,
    uniqueCompanies: companies.length,
    maxCompany: head ? { name: head.name, count: head.count } : null,
    companies: companies.map((c) => ({ name: c.name, count: c.count })),
  };
}

/** 一组岗位的公司集中度与首屏指标。 */
function summarize(jobs) {
  const n = jobs.length;
  const companies = tally(jobs, companyKey, companyLabel);
  const head = companies[0] ?? null;
  const top10 = companies.slice(0, 10).map((c) => ({
    name: c.name,
    count: c.count,
    share: pct(c.count, n),
  }));
  return {
    n,
    uniqueCompanies: companies.length,
    avgPerCompany: companies.length > 0 ? round1(n / companies.length) : 0,
    maxCompany: head
      ? { name: head.name, count: head.count, share: pct(head.count, n) }
      : null,
    top3Share: pct(sum(companies.slice(0, 3), (c) => c.count), n),
    top10Share: pct(sum(companies.slice(0, 10), (c) => c.count), n),
    topCompanies: top10,
    longestRun: longestRun(jobs),
    first: { ten: screenStats(jobs, 10), twenty: screenStats(jobs, 20) },
  };
}

function distribution(jobs, keyFn, labelFn, k = 5) {
  const n = jobs.length;
  return tally(jobs, keyFn, labelFn)
    .slice(0, k)
    .map((c) => ({ name: c.name, count: c.count, share: pct(c.count, n) }));
}

function coverageStats(jobs) {
  const n = jobs.length;
  const bump = (bucket, j) => {
    bucket.count += 1;
    bucket.share = pct(bucket.count, n);
  };
  const buckets = {
    salary: { label: '薪资（salary_range / card_v2.salary）', count: 0, share: 0 },
    validThrough: { label: '截止日期（valid_through）', count: 0, share: 0 },
    postedAt: { label: '发布时间（posted_at）', count: 0, share: 0 },
    sponsorshipExplicit: { label: 'Sponsor 明确（explicit / likely）', count: 0, share: 0 },
    sponsorshipYes: { label: 'Sponsor 强筛值 yes', count: 0, share: 0 },
    experienceMin: { label: '经验下限（experience_min_years）', count: 0, share: 0 },
    region: { label: '地区（region）', count: 0, share: 0 },
    regionPlaceholder: { label: '地区占位值（未注明 / 2 Locations）', count: 0, share: 0 },
    firstSeenAt: { label: '首次入库（first_seen_at）', count: 0, share: 0 },
  };

  for (const j of jobs) {
    if (hasSalary(j)) bump(buckets.salary, j);
    if (filled(j?.valid_through)) bump(buckets.validThrough, j);
    if (filled(j?.posted_at)) bump(buckets.postedAt, j);
    if (filled(j?.experience_min_years)) bump(buckets.experienceMin, j);
    if (filled(j?.region)) bump(buckets.region, j);
    if (filled(j?.first_seen_at)) bump(buckets.firstSeenAt, j);

    const kind = norm(
      j?.card_v2?.sponsorship?.kind ?? j?.sponsorship?.kind ?? (typeof j?.sponsorship === 'string' ? j.sponsorship : ''),
    );
    if (kind === 'explicit' || kind === 'likely') bump(buckets.sponsorshipExplicit, j);
    if (kind === 'yes') bump(buckets.sponsorshipYes, j);

    if (PLACEHOLDER_REGIONS.has(regionKey(j))) bump(buckets.regionPlaceholder, j);
  }

  return buckets;
}

function hasSalary(j) {
  if (filled(j?.salary_range)) return true;
  const s = j?.card_v2?.salary ?? j?.salary;
  if (!s || typeof s !== 'object') return false;
  return filled(s.min) || filled(s.max) || filled(s.currency);
}

function duplicateStats(jobs) {
  const n = jobs.length;
  const exact = new Map(); // company|title|region
  const compRegion = new Map(); // company|region
  const titleLoc = new Map(); // company|title -> {count, regions:Set}
  for (const j of jobs) {
    const c = companyKey(j);
    const t = norm(j?.title);
    const r = regionKey(j);
    const eKey = `${c}\u0001${t}\u0001${r}`;
    exact.set(eKey, (exact.get(eKey) ?? 0) + 1);
    const crKey = `${c}\u0001${r}`;
    compRegion.set(crKey, (compRegion.get(crKey) ?? 0) + 1);
    const tlKey = `${c}\u0001${t}`;
    const hit = titleLoc.get(tlKey);
    if (hit) {
      hit.count += 1;
      hit.regions.add(r);
    } else {
      titleLoc.set(tlKey, { count: 1, regions: new Set([r]), company: companyLabel(j), title: top(j?.title) });
    }
  }

  const groupStats = (map, minSize = 2) => {
    const groups = [...map.values()].filter((v) => v >= minSize);
    return {
      groups: groups.length,
      rowsInGroups: sum(groups),
      redundantRows: sum(groups, (v) => v - 1),
    };
  };

  const exactGroups = groupStats(exact);
  const compRegionGroups = groupStats(compRegion);
  const cross = [...titleLoc.values()].filter((v) => v.regions.size > 1);
  const titleCross = {
    groups: cross.length,
    rowsInGroups: sum(cross, (v) => v.count),
    redundantRows: sum(cross, (v) => v.count - 1),
    // 按「1 条 + N 个地点」折叠后，仍冗余的行数
    afterCollapseRows: sum(cross, (v) => 1) + (n - sum(cross, (v) => v.count)),
  };

  const rate = (rows) => pct(rows, n);
  return {
    exact: {
      label: '完全重复（公司 + 标题 + 地点）',
      ...exactGroups,
      redundantRate: rate(exactGroups.redundantRows),
    },
    titleCrossRegion: {
      label: '同标题跨地点（公司 + 标题相同、地点不同）',
      ...titleCross,
      redundantRate: rate(titleCross.redundantRows),
    },
    companyRegion: {
      label: '同公司同地点（>=2 条）',
      ...compRegionGroups,
      redundantRate: rate(compRegionGroups.redundantRows),
      rowRate: rate(compRegionGroups.rowsInGroups),
    },
  };
}

function dedupeByExact(jobs) {
  const seen = new Set();
  const out = [];
  for (const j of jobs) {
    const k = `${companyKey(j)}\u0001${norm(j?.title)}\u0001${regionKey(j)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(j);
  }
  return out;
}

/** 每家公司按出现顺序最多保留 cap 条。 */
function capByCompany(jobs, cap) {
  const used = new Map();
  const out = [];
  for (const j of jobs) {
    const k = companyKey(j);
    const c = used.get(k) ?? 0;
    if (c >= cap) continue;
    used.set(k, c + 1);
    out.push(j);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 取数
 * ------------------------------------------------------------------ */

async function fetchPage(opts, page) {
  const params = new URLSearchParams({ page: String(page), limit: String(opts.limit), summary: '1' });
  if (opts.region) params.set('region', opts.region);
  const url = `${opts.api}/api/jobs?${params}`;
  const started = performance.now();

  let res;
  try {
    res = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
  } catch (err) {
    const cause = err?.cause?.code ?? err?.code ?? err?.name ?? 'UNKNOWN';
    const hint =
      cause === 'ECONNREFUSED'
        ? '目标端口没有服务在监听（旧站没启动？）'
        : cause === 'EHOSTUNREACH' || cause === 'ENOTFOUND'
          ? '主机名解析/路由失败，检查 --api'
          : cause === 'TimeoutError' || err?.name === 'TimeoutError'
            ? `单页超过 ${opts.timeoutMs}ms 未返回，可调大 --timeout`
            : '';
    throw new Error(
      `请求失败：${url}\n  原因：${cause}${hint ? `（${hint}）` : ''}\n  排查：确认旧站已在 ${opts.api} 启动，或用 --api 指向正确地址`,
    );
  }

  const ms = Math.round(performance.now() - started);
  const text = await res.text();

  if (!res.ok) {
    const snippet = text.replace(/\s+/g, ' ').slice(0, 200);
    const hint =
      res.status === 401
        ? '接口要求登录，本脚本不带 token'
        : res.status === 404
          ? '--api 应指向站点根（如 http://127.0.0.1:5200），不是 /api 子路径'
          : '';
    throw new Error(
      `第 ${page} 页 HTTP ${res.status} ${res.statusText}${hint ? `\n  提示：${hint}` : ''}\n  响应：${snippet || '(空)'}`,
    );
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`第 ${page} 页响应不是 JSON（content-type=${res.headers.get('content-type') ?? '未知'}）`);
  }
  if (!Array.isArray(data?.jobs)) {
    throw new Error(`第 ${page} 页响应缺少 jobs 数组（keys=${Object.keys(data ?? {}).join(',') || '空'}）`);
  }

  const pg = data.pagination ?? {};
  return {
    page,
    url,
    httpStatus: res.status,
    cache: res.headers.get('x-jobs-cache'),
    ms,
    jobs: data.jobs,
    pagination: {
      offset: pg.offset ?? (page - 1) * opts.limit,
      limit: pg.limit ?? opts.limit,
      returned: pg.returned ?? data.jobs.length,
      total: pg.total ?? null,
      totalIsEstimate: pg.total_is_estimate ?? null,
      hasMore: pg.has_more ?? null,
    },
    firstId: data.jobs[0]?.id ?? null,
    lastId: data.jobs[data.jobs.length - 1]?.id ?? null,
  };
}

async function fetchAllPages(opts) {
  const pageNums = Array.from({ length: opts.pages }, (_, i) => i + 1);
  const out = [];
  // 并发上限 2：旧站单页可能 30-60s，串行太慢，再高容易把它打满。
  for (let i = 0; i < pageNums.length; i += 2) {
    const batch = pageNums.slice(i, i + 2);
    out.push(...(await Promise.all(batch.map((p) => fetchPage(opts, p)))));
  }
  out.sort((a, b) => a.page - b.page);
  if (out[0].jobs.length === 0) {
    throw new Error(
      `第 1 页返回 0 条岗位（total=${out[0].pagination.total ?? '未知'}）` +
        `${opts.region ? `，region=${opts.region}` : ''}；无筛选却 0 条通常说明接口异常`,
    );
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 汇总
 * ------------------------------------------------------------------ */

function buildResult(opts, rawPages, durationMs) {
  const fetchedJobs = rawPages.flatMap((p) => p.jobs);
  const seenIds = new Set();
  const mergedJobs = [];
  for (const j of fetchedJobs) {
    const id = String(j?.id);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    mergedJobs.push(j);
  }

  const pageOverlap = fetchedJobs.length - mergedJobs.length;

  const pages = rawPages.map((p) => {
    const ids = new Set(p.jobs.map((j) => String(j?.id)));
    return {
      page: p.page,
      url: p.url,
      httpStatus: p.httpStatus,
      cache: p.cache,
      ms: p.ms,
      pagination: p.pagination,
      firstId: p.firstId,
      lastId: p.lastId,
      returned: p.jobs.length,
      uniqueIds: ids.size,
      metrics: summarize(p.jobs),
    };
  });

  const merged = {
    fetched: fetchedJobs.length,
    unique: mergedJobs.length,
    pageOverlap,
    metrics: summarize(mergedJobs),
    duplicates: duplicateStats(mergedJobs),
    coverage: coverageStats(mergedJobs),
  };

  const capped = capByCompany(mergedJobs, 2);
  const exactDeduped = dedupeByExact(mergedJobs);
  const cappedAfterExact = capByCompany(exactDeduped, 2);

  const cap2 = {
    cap: 2,
    input: mergedJobs.length,
    remaining: capped.length,
    ratio: pct(capped.length, mergedJobs.length),
    metrics: summarize(capped),
    afterExactDedupe: {
      input: exactDeduped.length,
      remaining: cappedAfterExact.length,
      ratio: pct(cappedAfterExact.length, exactDeduped.length),
      metrics: summarize(cappedAfterExact),
    },
  };

  const placeholders = mergedJobs.filter((j) => PLACEHOLDER_REGIONS.has(regionKey(j)));

  const result = {
    meta: {
      tool: TOOL,
      version: VERSION,
      generatedAt: new Date().toISOString(),
      generatedAtLocal: localStamp(),
      api: opts.api,
      command: buildCommand(opts),
      params: {
        pages: opts.pages,
        limit: opts.limit,
        region: opts.region || null,
        timeoutMs: opts.timeoutMs,
      },
      node: process.version,
      durationMs,
      thresholds: THRESHOLDS,
      artifacts: null,
    },
    pages,
    merged,
    cap2,
    distributions: {
      region: distribution(mergedJobs, regionKey, regionLabel, 5),
      direction: distribution(mergedJobs, (j) => norm(j?.direction) || '(未注明)', (j) => top(j?.direction) || '(未注明)', 5),
      regionPlaceholders: {
        count: placeholders.length,
        share: pct(placeholders.length, mergedJobs.length),
        values: tally(placeholders, regionKey, regionLabel)
          .slice(0, 8)
          .map((c) => ({ name: c.name, count: c.count, share: pct(c.count, placeholders.length) })),
      },
    },
    thresholds: [],
    reference: REFERENCE,
    notes: [],
    warnings: [],
  };

  // ---- 阈值判定 ----
  const first20 = merged.metrics.first.twenty;
  const capFirst20 = cap2.metrics.first.twenty;
  result.thresholds = [
    {
      id: 1,
      label: '首屏 20 条唯一公司数（去重 + cap2 后）',
      target: `>= ${THRESHOLDS.firstScreen20UniqueCompanies}`,
      actual: capFirst20.uniqueCompanies,
      pass: capFirst20.uniqueCompanies >= THRESHOLDS.firstScreen20UniqueCompanies,
      note: `原始未处理为 ${first20.uniqueCompanies} 条（${first20.maxCompany?.name ?? '-'} 最多 ${first20.maxCompany?.count ?? 0} 条）`,
    },
    {
      id: 2,
      label: '首屏 20 条单公司最大条数（cap=2 后）',
      target: `<= ${THRESHOLDS.firstScreen20MaxCompany}`,
      actual: capFirst20.maxCompany?.count ?? 0,
      pass: (capFirst20.maxCompany?.count ?? 0) <= THRESHOLDS.firstScreen20MaxCompany,
      note: `原始未 cap 为 ${first20.maxCompany?.count ?? 0} 条（${first20.maxCompany?.name ?? '-'}）`,
    },
    {
      id: 3,
      label: '合并样本 Top1 公司占比',
      target: `<= ${THRESHOLDS.mergedTop1SharePct}%`,
      actual: merged.metrics.maxCompany?.share ?? 0,
      unit: '%',
      pass: (merged.metrics.maxCompany?.share ?? 0) <= THRESHOLDS.mergedTop1SharePct,
    },
    {
      id: 4,
      label: '薪资覆盖率',
      target: '仅记录，不判失败',
      actual: merged.coverage.salary.share,
      unit: '%',
      pass: null,
      note: THRESHOLDS.salaryCoverageIsRecordOnly ? '审计建议：覆盖 <90% 时不提供薪资排序' : '',
    },
  ];

  // ---- 与审计基线的对照 ----
  const pageUnique = pages.map((p) => p.metrics.uniqueCompanies);
  const [refLo, refHi] = REFERENCE.perPageUniqueCompanies;
  const lo = Math.min(...pageUnique);
  const hi = Math.max(...pageUnique);
  const pageWithin = lo >= refLo && hi <= refHi + 6; // 审计区间右侧留 6 家的漂移余量
  const fs10 = merged.metrics.first.ten.uniqueCompanies;
  result.notes = [
    `单页唯一公司 ${lo}-${hi} 家（审计基线 ${refLo}-${refHi}）：${pageWithin ? '与基线一致' : '与基线有偏离（数据在变 / 抓取窗口不同）'}`,
    `合并样本首屏 10 条唯一公司 ${fs10} 家（审计基线 ${REFERENCE.firstScreen10Companies} 家）`,
    `去重 + cap2 后 ${mergedJobs.length} -> ${capped.length} 条（审计基线 ${REFERENCE.mergedSampleSize} -> ${REFERENCE.cap2Remaining}）`,
    `阈值 ${result.thresholds.filter((t) => t.pass === false).length} 项未达标、${result.thresholds.filter((t) => t.pass === true).length} 项通过、${result.thresholds.filter((t) => t.pass === null).length} 项仅记录`,
  ];

  // ---- 告警 ----
  if (pageOverlap > 0) {
    result.warnings.push(
      `翻页重叠 ${pageOverlap} 条：数据在持续写入或 API 按 URL 缓存不同快照（审计文档 §1.2），跨页数字有 ±10% 抖动`,
    );
  }
  for (const p of pages) {
    if (p.returned < opts.limit) result.warnings.push(`第 ${p.page} 页只返回 ${p.returned}/${opts.limit} 条（末尾页或服务端夹取）`);
    if (p.pagination.hasMore === false && p.page < opts.pages) {
      result.warnings.push(`第 ${p.page} 页 has_more=false，但请求了 ${opts.pages} 页，后续页可能为空`);
    }
  }

  return { result, mergedJobs };
}

/* ------------------------------------------------------------------ *
 * 输出（人读）
 * ------------------------------------------------------------------ */

function strWidth(s) {
  let width = 0;
  for (const ch of String(s)) {
    const cp = ch.codePointAt(0);
    const wide =
      cp >= 0x1100 &&
      (cp <= 0x115f ||
        cp === 0x2329 ||
        cp === 0x232a ||
        (cp >= 0x2e80 && cp <= 0xa4cf) ||
        (cp >= 0xac00 && cp <= 0xd7a3) ||
        (cp >= 0xf900 && cp <= 0xfaff) ||
        (cp >= 0xfe30 && cp <= 0xfe6f) ||
        (cp >= 0xff00 && cp <= 0xff60) ||
        (cp >= 0xffe0 && cp <= 0xffe6));
    width += wide ? 2 : 1;
  }
  return width;
}

function table(headers, rows) {
  const cells = rows.map((r) => r.map((c) => String(c ?? '')));
  const widths = headers.map((h, i) => Math.max(strWidth(h), ...cells.map((r) => strWidth(r[i] ?? ''))));
  const pad = (s, i) => {
    const gap = ' '.repeat(Math.max(0, widths[i] - strWidth(s)));
    return i === 0 ? s + gap : gap + s;
  };
  const lines = [headers.map((h, i) => pad(h, i)).join('  ').replace(/\s+$/, '')];
  lines.push(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const r of cells) lines.push(r.map((c, i) => pad(c, i)).join('  ').replace(/\s+$/, ''));
  return lines.join('\n');
}

const mark = (pass) => (pass === null ? '记录' : pass ? '通过' : '未达标');
const symbol = (pass) => (pass === null ? '-' : pass ? 'OK' : 'FAIL');

function printConsole(result) {
  const line = (s = '') => process.stdout.write(`${s}\n`);
  const m = result.merged.metrics;
  const p = result.meta.params;

  line(`\n=== 岗位列表数据审计（${TOOL} v${VERSION}）===`);
  line(`API      ${result.meta.api}`);
  line(`参数     pages=${p.pages} limit=${p.limit} summary=1 region=${p.region ?? '(全部)'} timeout=${p.timeoutMs}ms`);
  line(`时间     ${result.meta.generatedAtLocal}   Node ${result.meta.node}   耗时 ${result.meta.durationMs}ms`);

  line('\n[1] 分页样本');
  line(
    table(
      ['页', '返回', '页内唯一 id', '唯一公司', '最大单公司', 'Top3', 'Top10', '最长连续段', '首屏10公司', '首屏20公司', '耗时'],
      result.pages.map((pg) => {
        const mm = pg.metrics;
        return [
          pg.page,
          pg.returned,
          pg.uniqueIds,
          mm.uniqueCompanies,
          mm.maxCompany ? `${mm.maxCompany.name} ${mm.maxCompany.count} (${mm.maxCompany.share}%)` : '-',
          `${mm.top3Share}%`,
          `${mm.top10Share}%`,
          `${mm.longestRun.length}${mm.longestRun.company ? ` (${mm.longestRun.company})` : ''}`,
          mm.first.ten.uniqueCompanies,
          mm.first.twenty.uniqueCompanies,
          `${pg.ms}ms`,
        ];
      }),
    ),
  );

  line(`\n[2] 合并样本（按 id 去重：抓取 ${result.merged.fetched} 条 -> ${result.merged.unique} 条，重叠 ${result.merged.pageOverlap} 条）`);
  line(`唯一公司 ${m.uniqueCompanies} 家，平均 ${m.avgPerCompany} 条/家；最大单公司 ${m.maxCompany?.name ?? '-'} ${m.maxCompany?.count ?? 0} 条 (${m.maxCompany?.share ?? 0}%)`);
  line(`Top3 ${m.top3Share}%   Top10 ${m.top10Share}%   最长连续段 ${m.longestRun.length} 条 (${m.longestRun.company || '-'})`);

  line('\n[3] 首屏公司数');
  line(
    table(
      ['位置', '唯一公司', '单公司最大'],
      [
        ['前 10 条', m.first.ten.uniqueCompanies, m.first.ten.maxCompany ? `${m.first.ten.maxCompany.name} ${m.first.ten.maxCompany.count}` : '-'],
        ['前 20 条', m.first.twenty.uniqueCompanies, m.first.twenty.maxCompany ? `${m.first.twenty.maxCompany.name} ${m.first.twenty.maxCompany.count}` : '-'],
      ],
    ),
  );

  line('\n[4] 重复');
  const d = result.merged.duplicates;
  line(
    table(
      ['类型', '组数', '组内行数', '冗余行数', '冗余率'],
      [
        [d.exact.label, d.exact.groups, d.exact.rowsInGroups, d.exact.redundantRows, `${d.exact.redundantRate}%`],
        [d.titleCrossRegion.label, d.titleCrossRegion.groups, d.titleCrossRegion.rowsInGroups, d.titleCrossRegion.redundantRows, `${d.titleCrossRegion.redundantRate}%`],
        [d.companyRegion.label, d.companyRegion.groups, d.companyRegion.rowsInGroups, d.companyRegion.redundantRows, `${d.companyRegion.redundantRate}%`],
      ],
    ),
  );

  line('\n[5] 字段覆盖（分母 = 合并去重后条数）');
  line(
    table(
      ['字段', '有值', '覆盖率'],
      Object.values(result.merged.coverage).map((b) => [b.label, b.count, `${b.share}%`]),
    ),
  );

  line(`\n[6] 去重 + 同公司 cap=2（输入 ${result.cap2.input} 条）`);
  line(
    table(
      ['口径', '剩余条数', '保留率', '唯一公司', '首屏10公司', '首屏20公司', '首屏20单公司最大', 'Top1 占比'],
      [
        [
          '按 id 去重 + cap2',
          result.cap2.remaining,
          `${result.cap2.ratio}%`,
          result.cap2.metrics.uniqueCompanies,
          result.cap2.metrics.first.ten.uniqueCompanies,
          result.cap2.metrics.first.twenty.uniqueCompanies,
          result.cap2.metrics.first.twenty.maxCompany?.count ?? 0,
          `${result.cap2.metrics.maxCompany?.share ?? 0}%`,
        ],
        [
          '再按公司+标题+地点去重 + cap2',
          result.cap2.afterExactDedupe.remaining,
          `${result.cap2.afterExactDedupe.ratio}%`,
          result.cap2.afterExactDedupe.metrics.uniqueCompanies,
          result.cap2.afterExactDedupe.metrics.first.ten.uniqueCompanies,
          result.cap2.afterExactDedupe.metrics.first.twenty.uniqueCompanies,
          result.cap2.afterExactDedupe.metrics.first.twenty.maxCompany?.count ?? 0,
          `${result.cap2.afterExactDedupe.metrics.maxCompany?.share ?? 0}%`,
        ],
      ],
    ),
  );

  line('\n[7] 分布 Top5');
  line(
    table(
      ['地区', '条数', '占比'],
      result.distributions.region.map((r) => [r.name, r.count, `${r.share}%`]),
    ),
  );
  line('');
  line(
    table(
      ['方向', '条数', '占比'],
      result.distributions.direction.map((r) => [r.name, r.count, `${r.share}%`]),
    ),
  );
  if (result.distributions.regionPlaceholders.count > 0) {
    line(`  （地区占位值 ${result.distributions.regionPlaceholders.count} 条，占 ${result.distributions.regionPlaceholders.share}%）`);
  }

  line('\n[8] 阈值判定');
  line(
    table(
      ['#', '指标', '阈值', '实测', '判定'],
      result.thresholds.map((t) => [t.id, t.label, t.target, `${t.actual}${t.unit ?? ''}`, `${symbol(t.pass)} ${mark(t.pass)}`]),
    ),
  );
  for (const t of result.thresholds) {
    if (t.note) line(`  #${t.id} ${t.note}`);
  }

  line('\n[9] 与审计文档的对照');
  for (const note of result.notes) line(`  - ${note}`);
  if (result.warnings.length > 0) {
    line('\n[!] 告警');
    for (const w of result.warnings) line(`  - ${w}`);
  }

  if (result.meta.artifacts) {
    line(`\n产物：${result.meta.artifacts.json}`);
    line(`      ${result.meta.artifacts.md}`);
  }
  line('');
}

/* ------------------------------------------------------------------ *
 * 输出（Markdown）
 * ------------------------------------------------------------------ */

const mdCell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

function mdTable(headers, rows) {
  const head = `| ${headers.map(mdCell).join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((r) => `| ${r.map(mdCell).join(' | ')} |`);
  return [head, sep, ...body].join('\n');
}

function renderMarkdown(result) {
  const m = result.merged.metrics;
  const p = result.meta.params;
  const lines = [];
  lines.push('# 岗位列表数据审计摘要');
  lines.push('');
  lines.push(`> 自动生成，仅含审计指标，不含业务数据。生成器：\`scripts/audit-jobs.mjs\`（v${result.meta.version}）。`);
  lines.push('');
  lines.push(`- 生成时间：${result.meta.generatedAtLocal}`);
  lines.push(`- API：\`${result.meta.api}\``);
  lines.push(`- 参数：\`${result.meta.command}\``);
  lines.push(`- 样本：抓取 ${result.merged.fetched} 条，按 id 去重后 **${result.merged.unique}** 条（翻页重叠 ${result.merged.pageOverlap} 条）`);
  lines.push(`- 耗时：${result.meta.durationMs}ms（Node ${result.meta.node}）`);
  lines.push('');

  lines.push('## 1. 分页指标');
  lines.push('');
  lines.push(
    mdTable(
      ['页', '返回', '页内唯一 id', '唯一公司', '最大单公司', 'Top3', 'Top10', '最长连续段', '首屏10公司', '首屏20公司'],
      result.pages.map((pg) => {
        const mm = pg.metrics;
        return [
          pg.page,
          pg.returned,
          pg.uniqueIds,
          mm.uniqueCompanies,
          mm.maxCompany ? `${mm.maxCompany.name} ${mm.maxCompany.count}（${mm.maxCompany.share}%）` : '-',
          `${mm.top3Share}%`,
          `${mm.top10Share}%`,
          `${mm.longestRun.length}${mm.longestRun.company ? `（${mm.longestRun.company}）` : ''}`,
          mm.first.ten.uniqueCompanies,
          mm.first.twenty.uniqueCompanies,
        ];
      }),
    ),
  );

  lines.push('');
  lines.push('## 2. 合并样本');
  lines.push('');
  lines.push(
    mdTable(
      ['条数', '唯一公司', '平均/家', '最大单公司', 'Top3', 'Top10', '最长连续段', '首屏10公司', '首屏20公司'],
      [[
        m.n,
        m.uniqueCompanies,
        m.avgPerCompany,
        m.maxCompany ? `${m.maxCompany.name} ${m.maxCompany.count}（${m.maxCompany.share}%）` : '-',
        `${m.top3Share}%`,
        `${m.top10Share}%`,
        `${m.longestRun.length}（${m.longestRun.company || '-'}）`,
        m.first.ten.uniqueCompanies,
        m.first.twenty.uniqueCompanies,
      ]],
    ),
  );

  lines.push('');
  lines.push('## 3. 重复');
  lines.push('');
  const d = result.merged.duplicates;
  lines.push(
    mdTable(
      ['类型', '组数', '组内行数', '冗余行数', '冗余率'],
      [
        [d.exact.label, d.exact.groups, d.exact.rowsInGroups, d.exact.redundantRows, `${d.exact.redundantRate}%`],
        [d.titleCrossRegion.label, d.titleCrossRegion.groups, d.titleCrossRegion.rowsInGroups, d.titleCrossRegion.redundantRows, `${d.titleCrossRegion.redundantRate}%`],
        [d.companyRegion.label, d.companyRegion.groups, d.companyRegion.rowsInGroups, d.companyRegion.redundantRows, `${d.companyRegion.redundantRate}%`],
      ],
    ),
  );

  lines.push('');
  lines.push('## 4. 字段覆盖');
  lines.push('');
  lines.push(
    mdTable(
      ['字段', '有值', '覆盖率'],
      Object.values(result.merged.coverage).map((b) => [b.label, b.count, `${b.share}%`]),
    ),
  );

  lines.push('');
  lines.push('## 5. 去重 + 同公司 cap=2');
  lines.push('');
  lines.push(
    mdTable(
      ['口径', '剩余条数', '保留率', '唯一公司', '首屏10公司', '首屏20公司', '首屏20单公司最大', 'Top1 占比'],
      [
        [
          '按 id 去重 + cap2',
          result.cap2.remaining,
          `${result.cap2.ratio}%`,
          result.cap2.metrics.uniqueCompanies,
          result.cap2.metrics.first.ten.uniqueCompanies,
          result.cap2.metrics.first.twenty.uniqueCompanies,
          result.cap2.metrics.first.twenty.maxCompany?.count ?? 0,
          `${result.cap2.metrics.maxCompany?.share ?? 0}%`,
        ],
        [
          '再按公司+标题+地点去重 + cap2',
          result.cap2.afterExactDedupe.remaining,
          `${result.cap2.afterExactDedupe.ratio}%`,
          result.cap2.afterExactDedupe.metrics.uniqueCompanies,
          result.cap2.afterExactDedupe.metrics.first.ten.uniqueCompanies,
          result.cap2.afterExactDedupe.metrics.first.twenty.uniqueCompanies,
          result.cap2.afterExactDedupe.metrics.first.twenty.maxCompany?.count ?? 0,
          `${result.cap2.afterExactDedupe.metrics.maxCompany?.share ?? 0}%`,
        ],
      ],
    ),
  );

  lines.push('');
  lines.push('## 6. 分布 Top5');
  lines.push('');
  lines.push('**地区**');
  lines.push('');
  lines.push(mdTable(['地区', '条数', '占比'], result.distributions.region.map((r) => [r.name, r.count, `${r.share}%`])));
  lines.push('');
  lines.push('**方向**');
  lines.push('');
  lines.push(mdTable(['方向', '条数', '占比'], result.distributions.direction.map((r) => [r.name, r.count, `${r.share}%`])));

  lines.push('');
  lines.push('## 7. 阈值判定');
  lines.push('');
  lines.push(
    mdTable(
      ['#', '指标', '阈值', '实测', '判定'],
      result.thresholds.map((t) => [t.id, t.label, t.target, `${t.actual}${t.unit ?? ''}`, mark(t.pass)]),
    ),
  );
  for (const t of result.thresholds) {
    if (t.note) lines.push(`- #${t.id} 备注：${t.note}`);
  }

  lines.push('');
  lines.push('## 8. 与审计文档的对照');
  lines.push('');
  for (const note of result.notes) lines.push(`- ${note}`);
  if (result.warnings.length > 0) {
    lines.push('');
    lines.push('**告警**');
    lines.push('');
    for (const w of result.warnings) lines.push(`- ${w}`);
  }

  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push(`阈值常量在 \`scripts/audit-jobs.mjs\` 顶部；基线来自 \`${REFERENCE.source}\`。`);
  lines.push('');
  return lines.join('\n');
}

/* ------------------------------------------------------------------ *
 * 参数与入口
 * ------------------------------------------------------------------ */

class UsageError extends Error {}

function buildCommand(opts) {
  const parts = ['node scripts/audit-jobs.mjs'];
  if (opts.api !== DEFAULTS.api) parts.push(`--api ${opts.api}`);
  if (opts.pages !== DEFAULTS.pages) parts.push(`--pages ${opts.pages}`);
  if (opts.limit !== DEFAULTS.limit) parts.push(`--limit ${opts.limit}`);
  if (opts.region) parts.push(`--region ${opts.region}`);
  if (opts.timeoutMs !== DEFAULTS.timeoutMs) parts.push(`--timeout ${opts.timeoutMs}`);
  if (opts.out !== DEFAULTS.out) parts.push(opts.out ? `--out ${opts.out.replace(/\\/g, '/')}` : '--no-out');
  return parts.join(' ');
}

function parseArgs(argv) {
  const opts = { ...DEFAULTS, json: false, help: false };

  const positiveInt = (name, raw, min, max) => {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new UsageError(`${name} 必须是 ${min}..${max} 的整数，收到：${raw}`);
    }
    return n;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    const eq = raw.startsWith('--') ? raw.indexOf('=') : -1;
    const flag = eq > 0 ? raw.slice(0, eq) : raw;
    const inlineValue = eq > 0 ? raw.slice(eq + 1) : undefined;

    const take = (name) => {
      if (inlineValue !== undefined) return inlineValue;
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new UsageError(`${name} 需要一个值`);
      i += 1;
      return next;
    };

    switch (flag) {
      case '--api': {
        const v = take('--api').trim().replace(/\/+$/, '');
        if (!/^https?:\/\//i.test(v)) throw new UsageError(`--api 需要 http(s):// 开头的地址，收到：${v}`);
        opts.api = v;
        break;
      }
      case '--pages':
        opts.pages = positiveInt('--pages', take('--pages'), 1, 20);
        break;
      case '--limit':
        opts.limit = positiveInt('--limit', take('--limit'), 1, 200);
        break;
      case '--region':
        opts.region = take('--region').trim();
        break;
      case '--timeout':
        opts.timeoutMs = positiveInt('--timeout', take('--timeout'), 1000, 600_000);
        break;
      case '--out':
        opts.out = take('--out').trim();
        break;
      case '--no-out':
        opts.out = '';
        break;
      case '--json':
        opts.json = true;
        break;
      case '--help':
      case '-h':
        opts.help = true;
        break;
      default:
        throw new UsageError(`未知参数：${raw}（用 --help 查看用法）`);
    }
  }
  return opts;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function localStamp(d = new Date()) {
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} (${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)})`;
}

function fileStamp(d = new Date()) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

function displayPath(abs) {
  const rel = relative(process.cwd(), abs);
  return rel && !rel.startsWith('..') ? rel.split('\\').join('/') : abs;
}

function printHelp() {
  process.stdout.write(
    `audit-jobs.mjs v${VERSION} — 岗位列表数据审计（零依赖，Node >= 20）\n\n` +
      `用法：node scripts/audit-jobs.mjs [选项]\n\n` +
      `  --api <url>       API 站点根，默认 ${DEFAULTS.api}\n` +
      `  --pages <n>       抓 1..n 页，默认 ${DEFAULTS.pages}\n` +
      `  --limit <n>       每页条数 1..200，默认 ${DEFAULTS.limit}\n` +
      `  --region <text>   透传 region 参数，默认不限\n` +
      `  --json            stdout 只输出 JSON（可 JSON.parse）\n` +
      `  --out <dir>       产物目录，默认 ${DEFAULTS.out}；写 jobs-YYYYMMDD-HHmm.{json,md}\n` +
      `  --no-out          不写产物文件\n` +
      `  --timeout <ms>    单页超时，默认 ${DEFAULTS.timeoutMs}\n` +
      `  -h, --help\n\n` +
      `退出码：0 成功 / 1 API 或 IO 失败 / 2 参数错误\n`,
  );
}

async function main() {
  const startedAt = Date.now();
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    if (err instanceof UsageError) {
      process.stderr.write(`[audit-jobs] 参数错误：${err.message}\n`);
      process.exit(2);
    }
    throw err;
  }
  if (opts.help) {
    printHelp();
    return;
  }

  let rawPages;
  try {
    rawPages = await fetchAllPages(opts);
  } catch (err) {
    process.stderr.write(`\n[audit-jobs] 失败：${err.message}\n`);
    process.exit(1);
  }

  const durationMs = Date.now() - startedAt;
  const { result } = buildResult(opts, rawPages, durationMs);

  // 产物：先算路径（写进 JSON 的 meta），再落盘。
  if (opts.out) {
    const dir = resolve(process.cwd(), opts.out);
    const stamp = fileStamp();
    const jsonPath = join(dir, `jobs-${stamp}.json`);
    const mdPath = join(dir, `jobs-${stamp}.md`);
    result.meta.artifacts = { json: displayPath(jsonPath), md: displayPath(mdPath) };
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(jsonPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
      writeFileSync(mdPath, renderMarkdown(result), 'utf8');
    } catch (err) {
      process.stderr.write(`\n[audit-jobs] 失败：写产物到 ${dir} 时出错：${err.message}\n`);
      process.exit(1);
    }
  }

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.meta.artifacts) {
      process.stderr.write(`[audit-jobs] 产物：${result.meta.artifacts.json} / ${result.meta.artifacts.md}\n`);
    }
  } else {
    printConsole(result);
  }
}

main().catch((err) => {
  process.stderr.write(`\n[audit-jobs] 未预期错误：${err?.stack ?? err}\n`);
  process.exit(1);
});
