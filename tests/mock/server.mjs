#!/usr/bin/env node
/*
 * Zero-dependency mock backend for the Liorvix workspace E2E suite.
 *
 * Why a real server instead of page.route(): the front-end talks to /api/* on
 * its own origin and server.mjs is what proxies those calls. Running the app
 * behind a second `node server.mjs` with API_ORIGIN pointed here exercises the
 * same static + proxy path as production, and needs no change to app.js,
 * bridge.js, config.js or index.html.
 *
 * Wiring (see tests/README.md):
 *   mock api   node tests/mock/server.mjs          PORT=5410
 *   workspace  node server.mjs                     PORT=5310 API_ORIGIN=http://127.0.0.1:5410
 *
 * Endpoints: /api/jobs (paged fixtures), /api/jobs/:id, /api/jobs/:id/similar,
 * /api/jobs/:id/verify, /api/favorites, /api/credits, /api/resume,
 * /api/account/profile, /api/ai/match (SSE + JSON), /api/ai/match/explain,
 * /api/ai/optimize (SSE + JSON),
 * /api/interview/chat (SSE), /api/interview/summary (SSE).
 *
 * All data is synthetic. No database, no auth, no network.
 */
import http from 'node:http';
import crypto from 'node:crypto';

import {
  atsComparison, atsDiagnose, atsExportFileName, atsHistory, atsOptimize, credits, profile, resume,
} from './fixtures.mjs';
import * as baseDataset from './fixtures.mjs';
import * as bulkDataset from './jobs-bulk.mjs';

/*
 * 数据集：默认 fixtures.mjs（10 条，冒烟/视觉基线用）；MOCK_DATASET=bulk 时换成
 * jobs-bulk.mjs（62 条 / 15 家公司 / 含重复行），给 jobs-list.spec.ts 用。
 */
const DATASET_NAME = process.env.MOCK_DATASET === 'bulk' ? 'bulk' : 'base';
const DATASET = DATASET_NAME === 'bulk' ? bulkDataset : baseDataset;
const {
  jobs,
  favorites: seedFavorites,
  findJob,
  jobDetail,
  similarJobs,
  regionCodeOf,
} = DATASET;

const PORT = Number.parseInt(process.env.PORT || argValue('--port') || '5410', 10) || 5410;
const HOST = process.env.HOST || '127.0.0.1';
const VERBOSE = process.env.MOCK_LOG === '1' || process.argv.includes('--verbose');

const favoriteIds = new Set(seedFavorites.map((item) => Number(item.job_id)));
const mockProfileState = { ...(profile && profile.data ? profile.data : { id: 'demo-user', email: 'demo@example.com', displayName: 'Demo', avatarUrl: null, preferredRegion: 'US' }) };
const MOCK_AVATAR_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

/* Canonical 「今日新增」 fixture. Deliberately different from the two jobs that
 * look fresh in the default page: the workbench must render this server-wide
 * number, never a count derived from the currently loaded/filtered list. */
const MOCK_TODAY_COUNT = 27;

/*
 * 公司基础画像 fixture。
 *
 * 与真实后端契约一致（列表 `card_v2.company` / 详情 `company_profile`）：
 *   oneLiner / employeeRange / employees / listedStatus / ticker / exchange / website
 * 覆盖任务要求的三类边界：
 *   1) 上市公司且 ticker + exchange + website 齐全（Northwind Labs / Vertex Robotics）；
 *   2) listedStatus = 'unknown'（Helio Systems / Kite & Co）—— 前端不能写成「未上市」；
 *   3) 公司字段完全缺失（Harbor Studio）—— 列表不渲染规模/简介/徽标，详情不渲染公司块。
 * 另外补充「只有 exchange 没有 ticker」（Meridian AI）、「只有 ticker」（Quartz Financial）、
 * 「private」（Juniper Health）三种中间态。
 */
const COMPANY_PROFILES = {
  'Vertex Robotics': {
    oneLiner:
      'Vertex Robotics builds warehouse automation cells for mid-size logistics operators across North America and Europe.',
    employees: 1260,
    employeeRange: '1001-5000',
    listedStatus: 'public',
    ticker: 'VRTX',
    exchange: 'NASDAQ',
    website: 'https://vertexrobotics.example.com/',
    industryDetail: 'robotics, industrial automation',
    hqCountry: 'Canada',
    description:
      'Vertex Robotics designs autonomous picking and palletising cells for logistics operators across North America and Europe. Founded in 2014 and listed on NASDAQ, the company combines computer vision, motion control, and fleet orchestration software, shipping turnkey robotic cells to more than 240 warehouses worldwide.',
    domain: 'vertexrobotics.example.com',
  },
  'Northwind Labs': {
    oneLiner:
      'Hiring tools for early-career teams — structured interview kits, pipeline analytics and candidate feedback in one place.',
    employees: 148,
    employeeRange: '51-200',
    listedStatus: 'public',
    ticker: 'NWND',
    exchange: 'NASDAQ',
    website: 'https://northwindlabs.example.com/',
    industryDetail: 'developer tools, hiring software',
    hqCountry: 'Canada',
    description:
      'Northwind Labs sells early-career hiring software to universities and mid-size employers. Listed on NASDAQ under NWND.',
    domain: 'northwindlabs.example.com',
  },
  'Meridian AI': {
    oneLiner: 'Multilingual retrieval for product search teams',
    employees: 42,
    employeeRange: '11-50',
    // 只有交易所、没有股票代码：徽标 title 只能写交易所。
    listedStatus: 'public',
    ticker: null,
    exchange: 'Singapore Exchange',
    website: 'https://meridian.example.com/',
    industryDetail: 'AI, search infrastructure',
    hqCountry: 'Singapore',
    description: 'Meridian AI builds multilingual retrieval models for e-commerce search.',
    domain: 'meridian.example.com',
  },
  'Helio Systems': {
    oneLiner: null,
    employees: 340,
    employeeRange: '201-500',
    // unknown：没有官方证据，前端不许写「未上市」。
    listedStatus: 'unknown',
    ticker: null,
    exchange: null,
    website: 'https://helio.example.com/',
    industryDetail: 'energy, industrial analytics',
    hqCountry: 'Germany',
    description: 'Helio Systems turns plant telemetry into operational decisions for energy utilities.',
    domain: 'helio.example.com',
  },
  'Atlas Grid': {
    oneLiner: 'Keep a multi-region data platform boring and observable.',
    employees: 1560,
    employeeRange: '1001-5000',
    // 上市公司但交易所与代码都缺：徽标 title 只写「上市公司」。
    listedStatus: 'public',
    ticker: null,
    exchange: null,
    website: 'https://atlasgrid.example.com/',
    industryDetail: 'cloud infrastructure',
    hqCountry: 'United States',
    description: 'Atlas Grid runs a managed data platform for regulated industries.',
    domain: 'atlasgrid.example.com',
  },
  'Juniper Health': {
    oneLiner: 'Scheduling and billing services for outpatient clinics',
    employees: 820,
    employeeRange: '501-1000',
    listedStatus: 'private',
    ticker: null,
    exchange: null,
    website: 'https://juniperhealth.example.com/',
    industryDetail: 'healthcare, practice management',
    hqCountry: 'United States',
    description: 'Juniper Health provides scheduling software to independent clinics in the US northeast.',
    domain: 'juniperhealth.example.com',
  },
  'Kite & Co': {
    oneLiner: null,
    employees: 260,
    employeeRange: '201-500',
    listedStatus: 'unknown',
    ticker: null,
    exchange: null,
    website: null,
    industryDetail: 'retail, analytics',
    hqCountry: 'United Kingdom',
    description: 'Kite & Co models revenue data for retail planning teams.',
    domain: null,
  },
  'Pixel Forge': {
    oneLiner: null,
    employees: 38,
    employeeRange: '11-50',
    listedStatus: 'unknown',
    ticker: null,
    exchange: null,
    website: 'javascript:alert(1)',
    industryDetail: 'creative tools',
    hqCountry: 'Australia',
    description: 'Pixel Forge ships browser-based 3D tooling for creative teams.',
    domain: 'pixelforge.example.com',
  },
  'Lumen Works': {
    oneLiner: 'Evaluation harnesses for Japanese-language language models',
    employees: 96,
    employeeRange: '51-200',
    listedStatus: 'public',
    ticker: null,
    exchange: null,
    website: 'https://lumen.example.com/',
    industryDetail: 'AI research',
    hqCountry: 'Japan',
    description: 'Lumen Works research lab focuses on Japanese-language model evaluation.',
    domain: 'lumen.example.com',
  },
  'Quartz Financial': {
    oneLiner: 'Payments infrastructure for cross-border payroll',
    employees: 640,
    employeeRange: '501-1000',
    listedStatus: 'public',
    // 只有代码、没有交易所。
    ticker: 'QRTZ',
    exchange: null,
    website: 'https://quartz.example.com/',
    industryDetail: 'fintech, payments',
    hqCountry: 'United States',
    description: 'Quartz Financial runs cross-border payroll rails for mid-market employers.',
    domain: 'quartz.example.com',
  },
  // 完全缺字段：卡片上不出现简介/规模/徽标，详情也不渲染公司信息块。
  'Harbor Studio': { profileMissing: true },
};

function profileSeedOf(name) {
  return COMPANY_PROFILES[String(name || '').trim()] || null;
}

/* 列表行：把画像字段并进 card_v2.company，缺的保持 null / 'unknown'，不编造。 */
function withCompanyCard(job) {
  const card = job && job.card_v2;
  const company = card && card.company;
  if (!company) return job;
  const seed = profileSeedOf(company.name || job.company);
  if (!seed) return job;
  // 完全缺字段那家：连 fixture 自带的规模也清掉，卡片上不出现任何画像内容。
  const base = seed.profileMissing
    ? { ...company, oneLiner: null, employeeRange: null, employees: null, listedStatus: 'unknown', ticker: null, exchange: null, website: null }
    : {
        ...company,
        oneLiner: seed.oneLiner ?? null,
        employeeRange: seed.employeeRange ?? null,
        employees: seed.employees ?? null,
        listedStatus: seed.listedStatus || 'unknown',
        ticker: seed.ticker ?? null,
        exchange: seed.exchange ?? null,
        website: seed.website ?? null,
      };
  return { ...job, card_v2: { ...card, company: base } };
}

/* 详情：挂上 company_profile（profile_status='missing' 时前端整块不渲染）。 */
function withCompanyProfile(payload) {
  if (!payload || !payload.job) return payload;
  const name = payload.job.company;
  const seed = profileSeedOf(name);
  const activeJobs = jobs.filter((item) => item && item.company === name).length;
  const sources = seed && !seed.profileMissing
    ? [
        ...(seed.listedStatus === 'public'
          ? [{ kind: 'sec_edgar', label: 'SEC EDGAR', url: 'https://www.sec.gov/edgar/searchedgar/companysearch' }]
          : []),
        { kind: 'wikipedia', label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(String(name).replace(/\s+/g, '_')) },
      ]
    : [];
  const profile = (!seed || seed.profileMissing)
    ? { profile_status: 'missing' }
    : {
        name: String(name),
        domain: seed.domain ?? null,
        logo_url: null,
        description: seed.description ?? null,
        industry: seed.industryDetail ?? null,
        size_band: seed.employeeRange ?? null,
        hq_country: seed.hqCountry ?? null,
        employees: seed.employees ?? null,
        listed_status: seed.listedStatus || 'unknown',
        ticker: seed.ticker ?? null,
        exchange: seed.exchange ?? null,
        website: seed.website ?? null,
        profile_status: 'ok',
        active_jobs: activeJobs > 0 ? activeJobs : null,
        enriched_at: '2026-12-10T00:00:00Z',
        sources,
      };
  const sponsorshipSignal = payload.job.sponsorship_signal || findJob(payload.job.id)?.card_v2?.sponsorship || null;
  return { ...payload, job: { ...payload.job, company_profile: profile, sponsorship_signal: sponsorshipSignal } };
}

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : '';
}

function log(...args) {
  if (VERBOSE) console.log('[mock]', ...args);
}

function baseHeaders(extra = {}) {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  };
}

function reqLocale(req, url) {
  const raw = String(
    (url && url.searchParams && url.searchParams.get('locale'))
    || (req && req.headers && req.headers['x-liorvix-locale'])
    || 'en'
  ).trim().toLowerCase();
  if (raw === 'zh-tw' || raw === 'zh-hant' || raw === 'tw') return 'zh-TW';
  if (raw === 'zh-cn' || raw === 'zh-hans' || raw === 'zh' || raw === 'cn') return 'zh-CN';
  return 'en';
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'authorization,content-type,accept,x-liorvix-locale',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function sendJson(req, res, status, payload, extra = {}) {
  const body = Buffer.from(JSON.stringify(payload) + '\n', 'utf8');
  res.writeHead(
    status,
    baseHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(body.length),
      ...corsHeaders(req),
      ...extra,
    })
  );
  res.end(body);
}

function sendText(req, res, status, text, contentType = 'text/plain; charset=utf-8') {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(
    status,
    baseHeaders({
      'Content-Type': contentType,
      'Content-Length': String(body.length),
      ...corsHeaders(req),
    })
  );
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(''));
  });
}

function parseJsonBody(raw) {
  try {
    return JSON.parse(String(raw || '{}'));
  } catch {
    return {};
  }
}

/* 诊断响应 = 契约 fixture + 请求里的目标 / 简历回显（同一份 fixture，不临时编数据）。 */
function diagnosePayload(resumeId, parsed, job) {
  const out = structuredClone(atsDiagnose);
  const jd = String(parsed.jdContent || '');
  out.target.jobId = parsed.jobId ? Number(parsed.jobId) : null;
  out.target.position = String(parsed.targetPosition || (job && job.title) || out.target.position);
  out.target.company = String(parsed.targetCompany || (job && job.company) || out.target.company);
  out.target.region = String(parsed.targetRegion || out.target.region || '').toLowerCase();
  out.target.jdChars = jd ? jd.length : out.target.jdChars;
  out.target.jdKeywordCount = jd ? out.jdKeywords.length + 18 : out.target.jdKeywordCount;
  out.resume.id = resumeId;
  out.resume.fileName = resume.file_name;
  out.resume.name = (resume.user_info && resume.user_info.name) || out.resume.name;
  out.format.file = { ...out.format.file, name: resume.file_name };
  return out;
}

/* 导出：docx 给一段带 ZIP 头的最小二进制，md / txt 给文本；都带 Content-Disposition。 */
function sendExport(req, res, format, parsed) {
  const base = String(parsed.fileName || atsExportFileName)
    .replace(/[^\w\u4e00-\u9fff-]+/g, '-')
    .replace(/^-+|-+$/g, '') || atsExportFileName;
  const ext = format === 'docx' ? '.docx' : format === 'pdf' ? '.pdf' : format === 'md' ? '.md' : '.txt';
  const name = base + ext;
  const headers = baseHeaders({
    'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name),
    ...corsHeaders(req),
  });
  if (format === 'docx') {
    const buf = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('\nmock ooxml payload for the ATS export e2e\n', 'utf8'),
    ]);
    res.writeHead(200, {
      ...headers,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Length': String(buf.length),
    });
    res.end(buf);
    return;
  }
  if (format === 'pdf') {
    const buf = Buffer.from('%PDF-1.4\n% mock server-side ATS PDF export\n%%EOF\n', 'utf8');
    res.writeHead(200, {
      ...headers,
      'Content-Type': 'application/pdf',
      'Content-Length': String(buf.length),
    });
    res.end(buf);
    return;
  }
  const data = parsed.resumeData || {};
  const lines = [String(data.name || 'Resume'), ''];
  if (data.summary) lines.push(String(data.summary), '');
  (Array.isArray(data.skills) ? data.skills : []).forEach((s) => lines.push('- ' + String(s)));
  if (Array.isArray(data.experience)) {
    data.experience.forEach((e) => {
      lines.push('', '## ' + [e.title, e.company].filter(Boolean).join(' · '));
      (e.highlights || []).forEach((h) => lines.push('- ' + String(h)));
    });
  }
  const buf = Buffer.from(lines.join('\n') + '\n', 'utf8');
  res.writeHead(200, {
    ...headers,
    'Content-Type': format === 'md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8',
    'Content-Length': String(buf.length),
  });
  res.end(buf);
}

function sseStart(req, res) {
  res.writeHead(
    200,
    baseHeaders({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...corsHeaders(req),
    })
  );
  res.flushHeaders?.();
}

function sseData(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function sseStream(req, res, frames, { closeDelayMs = 40, delayMs = 8 } = {}) {
  sseStart(req, res);
  for (const frame of frames) {
    if (res.writableEnded) return;
    sseData(res, frame);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  await new Promise((resolve) => setTimeout(resolve, closeDelayMs));
  if (!res.writableEnded) res.end();
}

const ATS_SSE_DELAY_MS = (() => {
  const value = Number(process.env.MOCK_ATS_SSE_DELAY_MS);
  return Number.isFinite(value) && value >= 0 ? value : 45;
})();

/* 优化流的事件序列：stage → generate/真实累计字数 → verify/score/save → result。
   测试可通过 x-mock-ats-error 让开流后返回 error 事件，x-mock-ats-delay 控制帧间隔。 */
function atsOptimizeFrames(out, { error = '' } = {}) {
  const resumeText = JSON.stringify((out && out.resume_data) || {});
  const expectedChars = Math.max(1, resumeText.length);
  const progress = (ratio) => ({
    type: 'progress',
    stage: 'generate',
    chars: Math.round(expectedChars * ratio),
  });
  const frames = [
    { type: 'stage', stage: 'precheck' },
    { type: 'stage', stage: 'diagnose' },
    { type: 'stage', stage: 'generate', expectedChars },
    progress(0.2),
    progress(0.45),
  ];
  if (error) {
    frames.push({ type: 'error', error, status: 502, code: 'MOCK_OPTIMIZE_FAILED' });
    return frames;
  }
  frames.push(
    progress(0.7),
    progress(0.9),
    progress(1),
    { type: 'stage', stage: 'verify' },
    { type: 'stage', stage: 'score' },
    { type: 'stage', stage: 'save' },
    { type: 'result', data: out }
  );
  return frames;
}

function filterJobs(query) {
  const search = String(query.get('search') || '').trim().toLowerCase();
  const companyExact = query.getAll('company_exact').filter(Boolean).map((v) => v.trim().toLowerCase());
  const countries = query.getAll('country').filter(Boolean).map((v) => v.trim().toUpperCase());
  const kinds = query.getAll('kind').filter(Boolean).map((v) => v.trim());
  const modes = query.getAll('mode').filter(Boolean).map((v) => v.trim().toLowerCase());
  const regions = query.getAll('region').filter(Boolean).map((value) => value.toUpperCase());
  const domains = query.getAll('domain').flatMap((v) => v.split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const tracks = query.getAll('track').flatMap((v) => v.split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const directions = query.getAll('direction').concat(query.getAll('direction_code')).filter(Boolean).map((v) => v.trim().toLowerCase());
  const skills = query.getAll('skill').flatMap((v) => v.split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const perks = query.getAll('perk').flatMap((v) => v.split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const langs = query.getAll('lang').flatMap((v) => v.split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const cohorts = query.getAll('cohort').flatMap((v) => v.split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const sponsorship = String(query.get('sponsorship') || '').trim().toLowerCase();
  const salaryMin = Number.parseInt(query.get('salary_min') || '', 10);
  const salaryMax = Number.parseInt(query.get('salary_max') || '', 10);
  const salaryIncludeEst = query.get('salary_include_est') === '1' || query.get('salary_include_est') === 'true';

  return jobs.filter((job) => {
    if (companyExact.length) {
      if (!companyExact.includes(String(job.company || '').trim().toLowerCase())) return false;
      if (countries.length && !countries.includes(regionCodeOf(job))) return false;
      if (kinds.length) {
        const jk = String(job.employment_kind || job.job_type || job.card_v2?.employment || '').trim();
        if (!kinds.includes(jk)) return false;
      }
      if (modes.length) {
        const jm = String(job.workplace_type || job.card_v2?.location?.workModel || '').trim().toLowerCase();
        if (!modes.includes(jm)) return false;
      }
    }
    if (search) {
      const haystack = `${job.title} ${job.company} ${job.region}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    if (regions.length && !regions.includes(regionCodeOf(job))) return false;
    if (directions.length) {
      const jd = String(job.direction || '').trim().toLowerCase();
      if (!directions.includes(jd)) return false;
    }
    if (domains.length || tracks.length) {
      const tLow = String(job.title || '').toLowerCase();
      const jobTracks = Array.isArray(job.specialty_tags) ? job.specialty_tags : (
        /backend|distributed|infrastructure|platform|software/.test(tLow) ? ['cs_swe', 'cs_backend']
          : /machine learning|ai\b|ml\b/.test(tLow) ? ['cs_ai_ml']
          : /data/.test(tLow) ? ['cs_data_science', 'cs_data_eng']
          : /quant/.test(tLow) ? ['fin_quant']
          : /invest|bank|finance|m&a/.test(tLow) ? ['fin_ibd_cm', 'fin_corp_fpa']
          : ['cs_swe']
      );
      const want = new Set(tracks);
      if (domains.includes('tech')) ['cs_swe', 'cs_backend', 'cs_frontend', 'cs_fullstack', 'cs_mobile', 'cs_qa_sdet', 'cs_ai_ml', 'cs_data_science', 'cs_data_eng', 'cs_data_analyst', 'cs_infra_cloud', 'cs_security', 'cs_embedded_chip', 'cs_pm_design'].forEach((t) => want.add(t));
      if (domains.includes('finance')) ['fin_ibd_cm', 'fin_pe_vc', 'fin_quant', 'fin_st_trading', 'fin_am_research', 'fin_corp_fpa', 'fin_risk_actuary', 'fin_corp_banking', 'fin_acct_audit_tax'].forEach((t) => want.add(t));
      if (domains.includes('other')) ['other_consulting', 'other_marketing', 'other_sales', 'other_operations', 'other_legal', 'other_hr'].forEach((t) => want.add(t));
      if (!jobTracks.some((t) => want.has(t))) return false;
    }
    if (skills.length) {
      const jobSkills = (job.card_v2?.skills || []).map((s) => String(typeof s === 'string' ? s : s?.name || '').trim().toLowerCase());
      if (!skills.some((sk) => jobSkills.includes(sk))) return false;
    }
    if (perks.length) {
      const jobPerks = Array.isArray(job.perks) ? job.perks.map((p) => String(p).toLowerCase()) : ['equity', 'relocation'];
      if (!perks.every((pk) => jobPerks.includes(pk))) return false;
    }
    if (langs.length) {
      const jobLangs = Array.isArray(job.langTags) ? job.langTags.map((l) => String(l).toLowerCase()) : ['en', 'english_only'];
      if (!langs.some((lg) => jobLangs.includes(lg))) return false;
    }
    if (cohorts.length) {
      const titleLow = String(job.title || '').toLowerCase();
      const jobCohorts = Array.isArray(job.cohortTags) ? job.cohortTags.map((c) => String(c).toLowerCase()) : (titleLow.includes('2027') ? ['2027', 'summer_2027', 'summer'] : ['2026', 'summer_2026']);
      if (!cohorts.some((c) => jobCohorts.includes(c))) return false;
    }
    if ((Number.isFinite(salaryMin) && salaryMin > 0) || (Number.isFinite(salaryMax) && salaryMax > 0)) {
      const sal = job.card_v2?.salary;
      let lo = sal && typeof sal.min === 'number'
        ? (sal.interval === 'hour' ? sal.min * 2080 : sal.interval === 'month' ? sal.min * 12 : sal.min)
        : null;
      let hi = sal && typeof sal.max === 'number'
        ? (sal.interval === 'hour' ? sal.max * 2080 : sal.interval === 'month' ? sal.max * 12 : sal.max)
        : lo;
      if (lo === null && salaryIncludeEst && job.salary_benchmark && typeof job.salary_benchmark.p50 === 'number') {
        lo = Number(job.salary_benchmark.p25 || job.salary_benchmark.p50);
        hi = Number(job.salary_benchmark.p75 || job.salary_benchmark.p50);
      }
      if (lo === null) return false;
      if (Number.isFinite(salaryMin) && salaryMin > 0 && hi < salaryMin) return false;
      if (Number.isFinite(salaryMax) && salaryMax > 0 && lo > salaryMax) return false;
    }
    if (sponsorship) {
      const kind = String(job.card_v2?.sponsorship?.kind || 'unknown').toLowerCase();
      if (sponsorship === 'supported') {
        if (kind !== 'explicit' && kind !== 'likely' && kind !== 'yes') return false;
      } else if (sponsorship === 'explicit') {
        if (kind !== 'explicit' && kind !== 'yes') return false;
      } else if (sponsorship === 'exclude_no') {
        if (kind === 'no') return false;
      } else if (kind !== sponsorship) {
        return false;
      }
    }
    return true;
  });
}

async function handle(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';
  log(method, pathname, url.search);

  if (method === 'OPTIONS') {
    res.writeHead(204, baseHeaders(corsHeaders(req)));
    res.end();
    return;
  }

  if (pathname === '/__mock/health' || pathname === '/api/health') {
    sendJson(req, res, 200, { ok: true, dataset: DATASET_NAME, jobs: jobs.length, favorites: [...favoriteIds] });
    return;
  }

  if (pathname === '/api/jobs/stats' && method === 'GET') {
    sendJson(req, res, 200, {
      today: MOCK_TODAY_COUNT,
      thisWeek: MOCK_TODAY_COUNT + 11,
      thisMonth: MOCK_TODAY_COUNT + 43,
      total: jobs.length,
      regionBreakdown: {},
      date: '2026-12-08',
      timeZone: 'Asia/Shanghai',
      todayExact: true,
      estimated: true,
    });
    return;
  }

  if (pathname === '/api/jobs/showcase' && method === 'GET') {
    const rawLimit = Number.parseInt(url.searchParams.get('limit') || '24', 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(32, Math.max(8, rawLimit)) : 24;
    const seen = new Set();
    const picked = [];
    for (const item of jobs) {
      if (picked.length >= limit) break;
      const co = String(item.company || '').trim().toLowerCase();
      if (!co || seen.has(co)) continue;
      seen.add(co);
      picked.push(withCompanyCard(item));
    }
    sendJson(req, res, 200, {
      jobs: picked,
      pagination: {
        total: jobs.length,
        limit,
        returned: picked.length,
        has_more: jobs.length > picked.length,
      },
      meta: {
        curated: true,
        sectors: ['tech', 'finance'],
        distinctCompanies: picked.length,
        techCount: Math.ceil(picked.length / 2),
        financeCount: Math.floor(picked.length / 2),
        generated_at: new Date().toISOString(),
      },
    });
    return;
  }

  if (pathname === '/api/jobs/trend' && method === 'GET') {
    const rawDays = Number.parseInt(url.searchParams.get('days') || '14', 10);
    const days = Number.isFinite(rawDays) ? Math.min(30, Math.max(7, rawDays)) : 14;
    const pattern = [420, 510, 480, 540, 390, 120, 260, 590, 620, 580, 640, 460, 150, MOCK_TODAY_COUNT];
    const series = [];
    for (let i = 0; i < days; i++) {
      const dayNum = 25 - (days - 1 - i);
      const dd = String(Math.max(1, dayNum)).padStart(2, '0');
      const isToday = i === days - 1;
      const count = isToday ? MOCK_TODAY_COUNT : pattern[i % pattern.length];
      series.push({
        date: `2026-12-${dd}`,
        label: `12/${dd}`,
        count,
        isToday,
      });
    }
    const totalAdded = series.reduce((sum, p) => sum + p.count, 0);
    const peak = series.reduce((best, p) => (!best || p.count > best.count ? p : best), null);
    sendJson(req, res, 200, {
      days: series.length,
      date: series[series.length - 1].date,
      timeZone: 'Asia/Shanghai',
      today: MOCK_TODAY_COUNT,
      totalAdded,
      avgDaily: Math.round(totalAdded / series.length),
      peak: peak ? { date: peak.date, label: peak.label, count: peak.count } : null,
      series,
      generated_at: new Date().toISOString(),
    });
    return;
  }

  if (pathname === '/api/jobs/suggest' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim();
    const norm = q.toLowerCase();
    const companyCounts = new Map();
    for (const j of jobs) {
      if (j.is_active === false) continue;
      companyCounts.set(j.company, (companyCounts.get(j.company) || 0) + 1);
    }
    const companies = [...companyCounts.entries()]
      .filter(([name]) => !norm || name.toLowerCase().includes(norm))
      .sort((a, b) => {
        const aExact = a[0].toLowerCase() === norm ? 0 : a[0].toLowerCase().startsWith(norm) ? 1 : 2;
        const bExact = b[0].toLowerCase() === norm ? 0 : b[0].toLowerCase().startsWith(norm) ? 1 : 2;
        return aExact - bExact || b[1] - a[1];
      })
      .slice(0, 6)
      .map(([name, jobCount]) => ({
        name,
        jobCount,
        logoUrl: null,
        ticker: (COMPANY_PROFILES[name] && COMPANY_PROFILES[name].ticker) || null,
        matchType: name.toLowerCase() === norm ? 'exact' : 'prefix',
      }));
    const cities = [
      { label: 'San Francisco', query: 'San Francisco', countryCode: 'US' },
      { label: 'London', query: 'London', countryCode: 'GB' },
      { label: 'Singapore', query: 'Singapore', countryCode: 'SG' },
    ].filter((c) => !norm || c.label.toLowerCase().includes(norm));
    const roles = [
      { label: 'Software Engineer', query: 'Software Engineer' },
      { label: 'Quant', query: 'Quant' },
    ].filter((r) => !norm || r.label.toLowerCase().includes(norm));
    sendJson(req, res, 200, { query: q, companies, cities, roles });
    return;
  }

  if (pathname === '/api/jobs/company' && method === 'GET') {
    const rawName = String(url.searchParams.get('name') || '').trim();
    if (!rawName) {
      sendJson(req, res, 400, { error: 'Missing company name' });
      return;
    }
    const matching = jobs.filter((j) => j && String(j.company || '').trim().toLowerCase() === rawName.toLowerCase());
    const canonicalName = matching[0]?.company || rawName;
    const seed = profileSeedOf(canonicalName);
    if (!seed && matching.length === 0) {
      sendJson(req, res, 404, { error: 'Company not found' });
      return;
    }
    const cMap = new Map();
    const kMap = new Map();
    const dMap = new Map();
    let internJobs = 0;
    let newgradJobs = 0;
    let remoteJobs = 0;
    for (const j of matching) {
      const cc = regionCodeOf(j);
      if (cc) cMap.set(cc, (cMap.get(cc) || 0) + 1);
      const k = String(j.employment_kind || j.job_type || '').trim();
      if (k) {
        kMap.set(k, (kMap.get(k) || 0) + 1);
        if (k === '实习') internJobs += 1;
        if (k === '校招') newgradJobs += 1;
      }
      const m = String(j.workplace_type || j.card_v2?.location?.workModel || '').toLowerCase();
      if (m === 'remote') remoteJobs += 1;
      if (j.direction) dMap.set(j.direction, (dMap.get(j.direction) || 0) + 1);
    }
    const toSorted = (mp) => [...mp.entries()].sort((a, b) => b[1] - a[1]).map(([code, count]) => ({ code, count }));
    const sources = seed && !seed.profileMissing
      ? [
          ...(seed.listedStatus === 'public'
            ? [{ kind: 'sec_edgar', label: 'SEC EDGAR', url: 'https://www.sec.gov/edgar/searchedgar/companysearch' }]
            : []),
          { kind: 'wikipedia', label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(canonicalName.replace(/\s+/g, '_')) },
        ]
      : [];
    const sponsorship = [];
    if (canonicalName === 'Northwind Labs' || canonicalName === 'Vertex Robotics') {
      sponsorship.push(
        {
          country_code: 'US',
          program: 'us_h1b',
          status: 'verified',
          qualifies_likely: true,
          sponsorship_tier: 'strong',
          filings_3yr: 184,
          initial_approvals_3yr: 62,
          continuing_approvals_3yr: 122,
          approval_rate: 0.985,
          license_rating: null,
          fiscal_years: ['2022', '2023', '2024'],
          source_name: 'USCIS H-1B Employer Data Hub',
          source_url: 'https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub',
        },
        {
          country_code: 'GB',
          program: 'uk_skilled_worker',
          status: 'verified',
          qualifies_likely: true,
          sponsorship_tier: 'strong',
          filings_3yr: 0,
          initial_approvals_3yr: 0,
          continuing_approvals_3yr: 0,
          approval_rate: null,
          license_rating: 'A-rating',
          fiscal_years: ['2026'],
          source_name: 'UK Home Office Register of Licensed Sponsors',
          source_url: 'https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers',
        },
      );
    }
    sendJson(req, res, 200, {
      company: {
        id: 1,
        name: canonicalName,
        logo_url: null,
        logo_fallback_url: null,
        quality_tier: seed && seed.listedStatus === 'public' ? 'S' : 'A',
        description: seed && !seed.profileMissing ? (seed.description ?? null) : null,
        industry: seed && !seed.profileMissing ? (seed.industryDetail ?? null) : null,
        size_band: seed && !seed.profileMissing ? (seed.employeeRange ?? null) : null,
        hq_country: seed && !seed.profileMissing ? (seed.hqCountry ?? null) : null,
        website: seed && !seed.profileMissing ? (seed.website ?? null) : null,
        domain: seed && !seed.profileMissing ? (seed.domain ?? null) : null,
        listed_status: seed && !seed.profileMissing ? (seed.listedStatus || 'unknown') : 'unknown',
        ticker: seed && !seed.profileMissing ? (seed.ticker ?? null) : null,
        exchange: seed && !seed.profileMissing ? (seed.exchange ?? null) : null,
        employees: seed && !seed.profileMissing ? (seed.employees ?? null) : null,
        sources,
      },
      sponsorship,
      stats: {
        active_jobs: matching.length,
        sampled_jobs: matching.length,
        intern_jobs: internJobs,
        newgrad_jobs: newgradJobs,
        remote_jobs: remoteJobs,
        countries: toSorted(cMap),
        kinds: toSorted(kMap),
        directions: toSorted(dMap),
      },
    });
    return;
  }

  if (pathname === '/api/jobs' && method === 'GET') {
    const filtered = filterJobs(url.searchParams).slice();
    const sort = String(url.searchParams.get('sort') || '').trim().toLowerCase();
    if (sort === 'posted' || sort === 'new' || sort === 'latest') {
      const tsOf = (j) => {
        const raw = j && (j.posted_at || j.card_v2?.postedAt || j.first_seen_at || j.created_at);
        const ms = raw ? Date.parse(raw) : NaN;
        return Number.isFinite(ms) ? ms : -Infinity;
      };
      filtered.sort((a, b) => tsOf(b) - tsOf(a) || Number(b.id || 0) - Number(a.id || 0));
    } else if (sort === 'salary') {
      const hasSal = (j) => Boolean(j && (j.card_v2?.salary || j.salary_range));
      const tsOf = (j) => {
        const raw = j && (j.posted_at || j.card_v2?.postedAt || j.first_seen_at || j.created_at);
        const ms = raw ? Date.parse(raw) : NaN;
        return Number.isFinite(ms) ? ms : -Infinity;
      };
      filtered.sort((a, b) => (hasSal(b) ? 1 : 0) - (hasSal(a) ? 1 : 0) || tsOf(b) - tsOf(a));
    }
    /* 与生产路由统一默认 40 条，同时保留显式 ?limit=1..200。 */
    const limit = Math.max(1, Math.min(Number(url.searchParams.get('limit')) || 40, 200));
    const rawOffset = url.searchParams.get('offset');
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const offset =
      rawOffset !== null && rawOffset !== '' && Number.isFinite(Number(rawOffset)) && Number(rawOffset) >= 0
        ? Number(rawOffset)
        : (page - 1) * limit;
    const slice = filtered.slice(offset, offset + limit);
    sendJson(req, res, 200, {
      jobs: slice.map(withCompanyCard),
      pagination: {
        offset,
        limit,
        returned: slice.length,
        total: filtered.length,
        has_more: offset + slice.length < filtered.length,
        total_is_estimate: false,
        total_is_unknown: false,
      },
    });
    return;
  }

  if (pathname === '/api/jobs/recommendation-context' && method === 'GET') {
    sendJson(req, res, 200, {
      status: 'ready',
      resumeId: 401,
      profileVersion: 3,
      segmentationConfirmed: true,
      processingStatus: 'ready',
      markets: ['us'],
      filters: {
        country: ['US'],
        kind: ['校招'],
        band: ['0-1'],
        function: ['engineering'],
        direction: [],
      },
      retrievalDirections: ['SDE'],
      unmapped: [{ dimension: 'direction', reason: 'direction_hidden_d3' }],
    });
    return;
  }

  if (pathname === '/api/jobs/recommendations' && method === 'GET') {
    const refresh = url.searchParams.get('refresh') === '1';
    const loc = reqLocale(req, url);
    const recCopy = loc === 'zh-TW'
      ? {
          reasons: ['職位方向與目標職務直接匹配', '命中履歷技能：TypeScript、Go'],
          gap: '職位未明示簽證支持，建議核對雇主歷史紀錄',
          disclaimer: '依履歷硬條件估算，非錄用機率',
          scopeNote: '依履歷全市場估算 Top30，不受目前列表篩選條件影響',
        }
      : loc === 'zh-CN'
        ? {
            reasons: ['岗位方向与目标职位直接匹配', '命中简历技能：TypeScript、Go'],
            gap: '岗位未明示签证支持，建议核对雇主历史记录',
            disclaimer: '按简历硬条件估算，非录用概率',
            scopeNote: '按简历全市场估算 Top30，不受当前列表筛选条件影响',
          }
        : {
            reasons: ['Role direction matches your target position', 'Matches resume skills: TypeScript, Go'],
            gap: 'Visa sponsorship not specified — verify employer filing history',
            disclaimer: 'Estimated from resume requirements, not an offer probability',
            scopeNote: 'Estimated Top 30 across all markets from your resume, independent of current list filters',
          };
    const top = jobs.slice(0, 5).map((job, idx) => ({
      ...withCompanyCard(job),
      recommendation: {
        rank: idx + 1,
        display_score: 94 - idx * 3,
        tier: 0,
        reasons: recCopy.reasons,
        gap: idx === 0 ? null : recCopy.gap,
      },
    }));
    sendJson(req, res, 200, {
      status: 'ready',
      items: top,
      meta: {
        runId: 'mock-rec-run-1',
        resumeId: 401,
        profileVersion: 3,
        markets: ['us'],
        scoreVersion: 'signals-2.0.0:rec-1.0',
        showScore: true,
        disclaimer: recCopy.disclaimer,
        scopeNote: recCopy.scopeNote,
        cached: !refresh,
        cachedAt: '2026-12-16T02:00:00.000Z',
        retrievedCount: 100,
        suitableCount: top.length,
        droppedInactiveCount: 0,
        latencyMs: refresh ? 120 : 28,
      },
    });
    return;
  }

  if (pathname === '/api/jobs/filters' && method === 'GET') {
    sendJson(req, res, 200, {
      total: jobs.length,
      continents: [{ value: 'north_america', jobs: jobs.length, countries: 2 }],
      countries: [
        { code: 'KR', name: 'South Korea', continent: 'asia', jobs: 3600 },
        { code: 'FR', name: 'France', continent: 'europe', jobs: 16900 },
        { code: 'TW', name: 'Taiwan', continent: 'asia', jobs: 5400 },
        { code: 'NL', name: 'Netherlands', continent: 'europe', jobs: 10000 },
        { code: 'HK', name: 'Hong Kong', continent: 'asia', jobs: 2500 },
        { code: 'JP', name: 'Japan', continent: 'asia', jobs: 7900 },
        { code: 'AU', name: 'Australia', continent: 'oceania', jobs: 7700 },
        { code: 'SG', name: 'Singapore', continent: 'asia', jobs: 11400 },
        { code: 'DE', name: 'Germany', continent: 'europe', jobs: 22800 },
        { code: 'CA', name: 'Canada', continent: 'north_america', jobs: 24200 },
        { code: 'GB', name: 'United Kingdom', continent: 'europe', jobs: 36300 },
        { code: 'US', name: 'United States', continent: 'north_america', jobs: jobs.length },
      ],
      subdivisions: [
        { country: 'CA', token: 'alberta', name: 'Alberta' },
        { country: 'CA', token: 'british columbia', name: 'British Columbia' },
        { country: 'US', token: 'california', name: 'California' },
      ],
    });
    return;
  }

  if (pathname === '/api/jobs/facets' && method === 'GET') {
    sendJson(req, res, 200, {
      dimensions: {
        employment_kind: [{ value: '社招', jobs: jobs.length }],
        workplace_mode: [{ value: 'remote', jobs: jobs.length }],
        experience_band: [{ value: '0-1', jobs: jobs.length }],
        job_function: [{ value: 'engineering', jobs: jobs.length }],
        specialty_domain: [
          { value: 'tech', jobs: 68400 },
          { value: 'finance', jobs: 21800 },
          { value: 'other', jobs: 45200 },
        ],
        specialty_track: [
          { value: 'cs_swe', jobs: 15120 },
          { value: 'cs_backend', jobs: 3140 },
          { value: 'cs_ai_ml', jobs: 8120 },
          { value: 'fin_ibd_cm', jobs: 1500 },
          { value: 'fin_quant', jobs: 1190 },
        ],
        sponsorship: [{ value: 'unknown', jobs: jobs.length }],
      },
    });
    return;
  }

  if (pathname === '/api/configs' && method === 'GET') {
    sendJson(req, res, 200, {
      configs: {
        direction: [{ config_value: 'SDE' }, { config_value: 'Data' }],
      },
    });
    return;
  }

  const jobMatch = pathname.match(/^\/api\/jobs\/(\d+)(?:\/(similar|verify|open))?$/);
  if (jobMatch) {
    const [, id, action] = jobMatch;
    if (!action && method === 'GET') {
      const detail = withCompanyProfile(jobDetail(id));
      if (!detail) sendJson(req, res, 404, { error: 'job_not_found' });
      else sendJson(req, res, 200, detail);
      return;
    }
    if (action === 'similar' && method === 'GET') {
      if (!findJob(id)) {
        sendJson(req, res, 404, { error: 'job_not_found' });
        return;
      }
      sendJson(req, res, 200, { jobs: similarJobs(id, url.searchParams.get('limit')) });
      return;
    }
    if (action === 'verify' && method === 'POST') {
      if (!findJob(id)) {
        sendJson(req, res, 404, { error: 'job_not_found' });
        return;
      }
      await readBody(req);
      sendJson(req, res, 200, {
        verify: {
          status: 200,
          availability: 'valid',
          health: 'healthy',
          closed: false,
          wouldClose: false,
          jobClosed: false,
          dryRun: url.searchParams.get('dryRun') === '1',
          checkedAt: '2026-12-08T02:30:00+00:00',
        },
      });
      return;
    }
    if (action === 'open' && method === 'GET') {
      const job = findJob(id);
      if (!job) {
        sendJson(req, res, 404, { error: 'job_not_found' });
        return;
      }
      res.writeHead(302, { Location: job.job_url, ...corsHeaders(req) });
      res.end();
      return;
    }
  }

  if (pathname === '/api/favorites' && method === 'GET') {
    const ids = [...favoriteIds];
    sendJson(req, res, 200, {
      favorites: ids.map((jobId) => ({ job_id: jobId, created_at: '2026-12-08T02:00:00+00:00' })),
      jobs: ids.map((jobId) => findJob(jobId)).filter(Boolean),
    });
    return;
  }
  if (pathname === '/api/favorites' && (method === 'POST' || method === 'DELETE')) {
    const raw = await readBody(req);
    let parsed = {};
    try {
      parsed = JSON.parse(raw || '{}');
    } catch {
      /* keep empty */
    }
    const jobId = Number(parsed.job_id);
    if (!Number.isFinite(jobId)) {
      sendJson(req, res, 400, { error: 'invalid_job_id' });
      return;
    }
    if (method === 'POST') favoriteIds.add(jobId);
    else favoriteIds.delete(jobId);
    sendJson(req, res, 200, {
      ok: true,
      job_id: jobId,
      favorites: [...favoriteIds].map((id) => ({ job_id: id })),
    });
    return;
  }

  if (pathname === '/api/credits' && method === 'GET') {
    sendJson(req, res, 200, credits);
    return;
  }

  if (pathname === '/api/resume' && method === 'GET') {
    sendJson(req, res, 200, { resumes: [resume] });
    return;
  }
  if (pathname === '/api/resume' && method === 'POST') {
    await readBody(req);
    sendJson(req, res, 200, { resume, processing_status: 'ready' });
    return;
  }
  if (pathname === '/api/resume/active' && (method === 'GET' || method === 'PATCH')) {
    const body = method === 'PATCH' ? JSON.parse((await readBody(req)).toString('utf8') || '{}') : {};
    sendJson(req, res, 200, { resumeId: Number(body.resumeId) || resume.id, resume });
    return;
  }
  if (pathname === '/api/resume/reparse' && method === 'POST') {
    await readBody(req);
    sendJson(req, res, 200, { resume, processing_status: 'ready' });
    return;
  }
  const resumeMatch = pathname.match(/^\/api\/resume\/(\d+)$/);
  if (resumeMatch) {
    if (String(resume.id) !== resumeMatch[1]) {
      sendJson(req, res, 404, { error: 'resume_not_found' });
      return;
    }
    if (method === 'PATCH') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      const updated = {
        ...resume,
        segmentation_confirmed: body.confirm === true ? true : resume.segmentation_confirmed,
        segmentation_overrides: body.overrides || resume.segmentation_overrides || null,
      };
      sendJson(req, res, 200, { resume: updated });
      return;
    }
    if (method === 'DELETE') {
      sendJson(req, res, 200, { ok: true });
      return;
    }
    sendJson(req, res, 200, { resume });
    return;
  }

  if (pathname === '/api/auth/config' && method === 'GET') {
    sendJson(req, res, 200, {
      url: 'https://supabase.test',
      anonKey: 'anon-test',
      captchaEnabled: true,
      devAuth: true,
    });
    return;
  }

  if (pathname === '/api/auth/captcha' && method === 'GET') {
    sendJson(req, res, 200, {
      algorithm: 'SHA-256',
      challenge: '0'.repeat(64),
      maxnumber: 1000,
      salt: 'mock-salt',
      signature: '0'.repeat(64),
    });
    return;
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    sendJson(req, res, 200, {
      authenticated: true,
      user: {
        id: mockProfileState.id || 'demo-user',
        email: mockProfileState.email || 'demo@example.com',
        displayName: mockProfileState.displayName || null,
        avatarUrl: mockProfileState.avatarUrl || null,
        preferredRegion: mockProfileState.preferredRegion || 'US',
      },
      hasResume: true,
      onboardingCompleted: true,
    });
    return;
  }

  if (pathname === '/api/account/profile' && method === 'GET') {
    sendJson(req, res, 200, { data: { ...mockProfileState }, error: null });
    return;
  }

  if (pathname === '/api/account/profile' && method === 'PATCH') {
    const raw = await readBody(req);
    let parsed = {};
    try { parsed = raw ? JSON.parse(raw) : {}; } catch {}
    if (Object.prototype.hasOwnProperty.call(parsed, 'displayName')) {
      mockProfileState.displayName = typeof parsed.displayName === 'string' && parsed.displayName.trim()
        ? parsed.displayName.trim().slice(0, 120)
        : null;
    }
    if (Object.prototype.hasOwnProperty.call(parsed, 'avatarUrl')) {
      mockProfileState.avatarUrl = typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.trim()
        ? parsed.avatarUrl.trim()
        : null;
    }
    if (Object.prototype.hasOwnProperty.call(parsed, 'preferredRegion')) {
      mockProfileState.preferredRegion = parsed.preferredRegion || null;
    }
    mockProfileState.updatedAt = new Date().toISOString();
    sendJson(req, res, 200, { data: { ...mockProfileState }, error: null });
    return;
  }

  if (pathname === '/api/account/avatar' && method === 'POST') {
    await readBody(req);
    mockProfileState.avatarUrl = MOCK_AVATAR_DATA_URL;
    mockProfileState.updatedAt = new Date().toISOString();
    sendJson(req, res, 200, { data: { ...mockProfileState }, error: null });
    return;
  }

  if (pathname === '/api/account/avatar' && method === 'DELETE') {
    mockProfileState.avatarUrl = null;
    mockProfileState.updatedAt = new Date().toISOString();
    sendJson(req, res, 200, { data: { ...mockProfileState }, error: null });
    return;
  }

  if (pathname === '/api/ai/match' && method === 'GET') {
    const qJobId = Number(url.searchParams.get('jobId'));
    if (qJobId) {
      sendJson(req, res, 200, {
        match: {
          job_id: qJobId,
          match_score: 86,
          recommendation_type: 'apply_now',
          match_reason: '技能与岗位要求高度重合，只缺一项部署经验。',
          resume_profile_version: 1,
        },
        resume_profile_version: 1,
      });
      return;
    }
    sendJson(req, res, 200, {
      match: null,
      matches: [],
      restored: false,
      resume_profile_version: 1,
      match_summary: null,
    });
    return;
  }
  if (pathname === '/api/ai/match/feedback' && method === 'POST') {
    await readBody(req);
    sendJson(req, res, 200, { ok: true });
    return;
  }
  if (pathname === '/api/ai/match' && method === 'POST') {
    await readBody(req);
    await sseStream(req, res, [
      { type: 'stage', stage: 'ranked', message: 'fixture 排序完成' },
      { type: 'ranked', items: jobs.slice(0, 3).map((job, index) => ({ jobId: String(job.id), score: 92 - index * 4 })) },
      { type: 'done', total: jobs.length },
    ]);
    return;
  }
  if (pathname === '/api/ai/match/explain' && method === 'POST') {
    await readBody(req);
    sendJson(req, res, 200, { explanations: [], error: null });
    return;
  }

  if (pathname === '/api/interview/chat' && method === 'POST') {
    await readBody(req);
    await sseStream(req, res, [
      { type: 'delta', text: '先做个自我介绍，' },
      { type: 'delta', text: '重点讲一个你负责的项目。' },
      { type: 'done', sessionId: 1 },
    ]);
    return;
  }
  if (pathname === '/api/interview/summary' && method === 'POST') {
    await readBody(req);
    await sseStream(req, res, [
      { type: 'summary', text: '表达清晰，项目细节还可以再具体一些。' },
      { type: 'done', sessionId: 1 },
    ]);
    return;
  }

  if (pathname === '/api/interview/jobs' && method === 'GET') {
    const company = (url.searchParams.get('company') || '').trim();
    if (company) {
      sendJson(req, res, 200, {
        jobs: jobs.filter((j) => j.company === company).map((j) => ({ id: j.id, title: j.title, company: j.company })),
      });
      return;
    }
    const companies = Array.from(new Set(jobs.map((j) => j.company).filter(Boolean)));
    sendJson(req, res, 200, { companies });
    return;
  }
  if (pathname === '/api/interview/favorites' && method === 'GET') {
    const favJob = jobs.find((j) => Number(j.id) === 1003) || jobs[0];
    sendJson(req, res, 200, {
      favorites: favJob ? [{ id: favJob.id, title: favJob.title, company: favJob.company, region: favJob.region }] : [],
    });
    return;
  }
  if (pathname === '/api/company-dna' && method === 'GET') {
    const name = (url.searchParams.get('name') || 'Stripe').trim();
    sendJson(req, res, 200, {
      company: name,
      available: true,
      source: 'curated',
      version: 2,
      tagline: '重视高并发工程落地与结构化沟通深度',
      focusAreas: [
        { dimension: '系统设计', weight: 0.35 },
        { dimension: '编码实践', weight: 0.35 },
        { dimension: '行为表达', weight: 0.3 },
      ],
      tone: '严谨务实',
      cultureKeywords: ['Ownership', 'Clarity', 'Reliability'],
      signatureQuestions: ['谈谈你在生产环境中排查过最棘手的一次性能问题。'],
    });
    return;
  }
  if (pathname === '/api/interview/realtime-ticket' && method === 'POST') {
    const raw = await readBody(req);
    const body = raw ? JSON.parse(raw) : {};
    sendJson(req, res, 200, {
      ticket: 'mock-ticket-1',
      capability: body.capability === 'tts' ? 'tts' : 'asr',
      expiresAt: '2027-01-01T00:00:00Z',
    });
    return;
  }
  if (pathname === '/api/interview/turn-plan' && method === 'POST') {
    await readBody(req);
    sendJson(req, res, 200, {
      plan: {
        version: 1,
        action: 'probe',
        intentKey: 'probe.latency.metric',
        dimension: '系统设计',
        scenarioKey: 'distributed-cache',
        angle: '量化延迟收益与容量评估',
        evidenceIds: ['proj-1'],
      },
      token: 'mock_plan_token_0123456789abcdef',
    });
    return;
  }
  if (pathname === '/api/interview/asr' && method === 'POST') {
    await readBody(req);
    sendJson(req, res, 200, { text: '我们在网关层引入了多级缓存，把 p99 延迟降低了 42%。' });
    return;
  }
  if (pathname === '/api/interview/tts' && method === 'POST') {
    await readBody(req);
    sendText(req, res, 200, '', 'audio/mpeg');
    return;
  }
  if (pathname === '/api/interview/feedback' && method === 'POST') {
    const raw = await readBody(req);
    const body = raw ? JSON.parse(raw) : {};
    const score = Number(body.realismScore || 8);
    sendJson(req, res, 200, { success: true, status: score < 6 ? 'pending_review' : 'high_quality' });
    return;
  }
  if ((pathname === '/api/dashboard' || pathname === '/api/dashboard/interviews') && method === 'GET') {
    sendJson(req, res, 200, {
      interviews: [
        {
          id: 901,
          job_id: 101,
          job_title: 'Senior Backend Engineer',
          target_company: 'Northwind Cloud',
          mode: 'gauntlet',
          total_rounds: 2,
          report_grade: 'A',
          overall_score: 88,
          has_report: true,
          created_at: '2026-12-10T10:00:00Z',
        },
      ],
    });
    return;
  }
  if (pathname === '/api/dashboard/interviews/901' && method === 'GET') {
    sendJson(req, res, 200, {
      interview: {
        id: 901,
        target_company: 'Northwind Cloud',
        mode: 'gauntlet',
        total_rounds: 2,
        report_grade: 'A',
        overall_score: 88,
        messages: [
          { role: 'interviewer', interviewerName: 'Staff Engineer', content: '请讲一次你解决高并发瓶颈的经历。' },
          { role: 'candidate', content: '我主导重构了异步任务队列，峰值吞吐提升 3 倍。' },
        ],
        report: {
          verdict: { pass: true, grade: 'A', overallScore: 88, hireLevel: 'Strong Hire', vote: '2/2 PASS', headline: '结构清晰、指标意识强' },
          radar: [
            { dimension: '技术深度', score: 90, diagnosis: '能讲清锁竞争与队列背压取舍' },
            { dimension: '系统设计', score: 86, diagnosis: '容量估算合理' },
            { dimension: '问题拆解', score: 88, diagnosis: '定位路径严谨' },
            { dimension: '沟通表达', score: 87, diagnosis: '重点突出' },
            { dimension: '项目实证', score: 91, diagnosis: '量化数据充分' },
            { dimension: '文化匹配', score: 85, diagnosis: '主动承担跨组协作' },
          ],
          highlights: { best: { title: '背压保护方案拆解', reason: '完整对比了令牌桶与动态并发窗口' }, mistakes: ['容量估算可以补充存储增长曲线'] },
          actionPlan: { immediate: ['整理 2 个高可用演练案例'], practice: ['补充多区域容灾问答题'], reading: ['DDIA 第 11 章'] },
        },
      },
    });
    return;
  }
  if (pathname.startsWith('/vad/') && (method === 'GET' || method === 'HEAD')) {
    sendText(req, res, 200, 'vad-ok', 'application/octet-stream');
    return;
  }

  if (pathname === '/api/optimize/job-options' && method === 'GET') {
    /* ATS 诊断要一个真实目标：默认拿收藏夹里最新的岗位。 */
    const fav = findJob(1003) || jobs[0] || null;
    const app = findJob(1001) || null;
    sendJson(req, res, 200, {
      favorites: fav ? [{
        id: Number(fav.id),
        title: fav.title,
        company: fav.company,
        region: fav.region,
        source: 'favorite',
      }] : [],
      applications: app ? [{
        id: Number(app.id),
        title: app.title,
        company: app.company,
        region: app.region,
        source: 'application',
      }] : [],
    });
    return;
  }
  if (pathname === '/api/jobs/search-jd' && method === 'POST') {
    await readBody(req);
    sendJson(req, res, 200, { success: true, matches: [], source: null, matchQuality: 'none', jdContent: '', length: 0 });
    return;
  }
  if (pathname === '/api/ai/optimize' && method === 'GET') {
    const rawLimit = Number(url.searchParams.get('limit'));
    const rawOffset = Number(url.searchParams.get('offset'));
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 20) : 20;
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
    const page = atsHistory.slice(offset, offset + limit + 1);
    sendJson(req, res, 200, { optimizations: page.slice(0, limit), hasMore: page.length > limit });
    return;
  }
  if (pathname === '/api/ai/optimize/diagnose' && method === 'POST') {
    const parsed = parseJsonBody(await readBody(req));
    const resumeId = Number(parsed.resumeId);
    if (!Number.isFinite(resumeId) || resumeId <= 0) {
      sendJson(req, res, 400, { error: 'resumeId 非法' });
      return;
    }
    const job = parsed.jobId ? findJob(parsed.jobId) : null;
    if (parsed.jobId && !job) {
      sendJson(req, res, 404, { error: '目标岗位不存在或已下架' });
      return;
    }
    if (!job && !String(parsed.jdContent || '').trim()) {
      /* 契约允许「只传 targetPosition、不带 JD」，但那样关键词维度不可评；
         mock 不模拟这一支，直接说清楚，避免给出与契约不同构的响应。 */
      sendJson(req, res, 400, { error: 'mock 需要 jobId 或 jdContent 才能给出同构诊断' });
      return;
    }
    sendJson(req, res, 200, diagnosePayload(resumeId, parsed, job));
    return;
  }
  if (pathname === '/api/ai/optimize/export' && method === 'POST') {
    const parsed = parseJsonBody(await readBody(req));
    const format = String(parsed.format || '');
    if (format !== 'docx' && format !== 'pdf' && format !== 'md' && format !== 'txt') {
      sendJson(req, res, 400, { error: 'format 只支持 docx / pdf / md / txt' });
      return;
    }
    if (!parsed.optimizationId && !parsed.resumeData) {
      sendJson(req, res, 400, { error: 'optimizationId 与 resumeData 至少传一个' });
      return;
    }
    sendExport(req, res, format, parsed);
    return;
  }
  if (pathname === '/api/ai/optimize' && method === 'POST') {
    const parsed = parseJsonBody(await readBody(req));
    if (!Number(parsed.resumeId)) {
      sendJson(req, res, 400, { error: 'resumeId 必填' });
      return;
    }
    const out = structuredClone(atsOptimize);
    const focus = Array.isArray(parsed.focusKeywords) ? parsed.focusKeywords.map(String).filter(Boolean) : [];
    if (focus.length) {
      /* 用户点选的「优先覆盖」会带进第一条改动的 jd_keywords，断言用得上。 */
      out.change_items[0].jd_keywords = Array.from(new Set([...focus, ...(out.change_items[0].jd_keywords || [])]));
      out.focusKeywords = focus;
    }
    const accept = String(req.headers.accept || '');
    const wantsSse = parsed.stream === true || accept.includes('text/event-stream');
    if (wantsSse) {
      const requestedDelay = Number(req.headers['x-mock-ats-delay']);
      const delayMs = Number.isFinite(requestedDelay) && requestedDelay >= 0
        ? Math.min(requestedDelay, 5000)
        : ATS_SSE_DELAY_MS;
      const fail = Boolean(req.headers['x-mock-ats-error']);
      const frames = atsOptimizeFrames(out, {
        error: fail ? 'AI 优化暂时失败，请稍后重试（mock）' : '',
      });
      await sseStream(req, res, frames, { delayMs, closeDelayMs: 20 });
      return;
    }
    sendJson(req, res, 200, out, { 'x-ats-engine': '1.0' });
    return;
  }
  if (pathname === '/api/ai/optimize' && method === 'PATCH') {
    const parsed = parseJsonBody(await readBody(req));
    sendJson(req, res, 200, {
      optimization: { id: Number(parsed.optimizationId) || 1201, reviewed: true },
    });
    return;
  }
  if (pathname === '/api/ai/optimize' && method === 'DELETE') {
    const parsed = parseJsonBody(await readBody(req));
    sendJson(req, res, 200, {
      success: true,
      optimization_id: Number(parsed.optimizationId) || 0,
    });
    return;
  }
  if (pathname === '/api/ai/optimize/score' && method === 'POST') {
    await readBody(req);
    sendJson(req, res, 200, {
      optimization_id: 1,
      engine: { name: 'Liorvix ATS', version: '1.0', mode: 'engine' },
      comparison: atsComparison,
    });
    return;
  }

  if (pathname === '/api/site/visit' && method === 'POST') {
    await readBody(req);
    res.writeHead(204, baseHeaders({ ...corsHeaders(req), 'Cache-Control': 'no-store' }));
    res.end();
    return;
  }

  sendJson(req, res, 404, { error: 'not_found', path: pathname });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error('[mock] unhandled', error);
    if (!res.headersSent) sendJson(req, res, 500, { error: 'mock_internal_error' });
    else res.destroy();
  });
});

function sendWsFrame(socket, text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  const header = len < 126
    ? Buffer.from([0x81, len])
    : Buffer.from([0x81, 126, (len >> 8) & 0xff, len & 0xff]);
  socket.write(Buffer.concat([header, payload]));
}

server.on('upgrade', (req, socket) => {
  const pathname = (req.url || '/').split('?')[0];
  if (pathname !== '/ws/interview/asr' && pathname !== '/ws/interview/tts') {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  const protos = String(req.headers['sec-websocket-protocol'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  const hdrs = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
  ];
  if (protos[0]) hdrs.push(`Sec-WebSocket-Protocol: ${protos[0]}`);
  socket.write(hdrs.join('\r\n') + '\r\n\r\n');

  if (pathname === '/ws/interview/asr') {
    sendWsFrame(socket, JSON.stringify({ type: 'ready', provider: 'mock', language: 'zh' }));
  }
  socket.on('data', (chunk) => {
    if (chunk.length < 6) return;
    const masked = (chunk[1] & 0x80) !== 0;
    let len = chunk[1] & 0x7f;
    let off = 2;
    if (len === 126 && chunk.length >= 4) { len = chunk.readUInt16BE(2); off = 4; }
    if (!masked || chunk.length < off + 4 + len || (chunk[0] & 0x0f) !== 1) return;
    const mask = chunk.subarray(off, off + 4);
    const data = Buffer.alloc(len);
    for (let i = 0; i < len; i++) data[i] = chunk[off + 4 + i] ^ mask[i % 4];
    try {
      const msg = JSON.parse(data.toString('utf8'));
      if (pathname === '/ws/interview/tts' && msg.type === 'speak') {
        sendWsFrame(socket, JSON.stringify({ type: 'done', requestId: msg.requestId }));
      } else if (pathname === '/ws/interview/asr' && msg.type === 'commit') {
        sendWsFrame(socket, JSON.stringify({ type: 'final', confirmedText: '我通过多级缓存降低了延迟。' }));
      }
    } catch {}
  });
  socket.on('error', () => {});
});

server.on('clientError', (error, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.listen(PORT, HOST, () => {
  console.log(`[mock] http://${HOST}:${PORT}`);
  console.log(`[mock] fixture jobs: ${jobs.length}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
