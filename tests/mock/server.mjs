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
 * /api/interview/chat (SSE), /api/interview/summary (SSE).
 *
 * All data is synthetic. No database, no auth, no network.
 */
import http from 'node:http';

import { credits, profile, resume } from './fixtures.mjs';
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

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'authorization,content-type,accept',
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

async function sseStream(req, res, frames, { closeDelayMs = 40 } = {}) {
  sseStart(req, res);
  for (const frame of frames) {
    if (res.writableEnded) return;
    sseData(res, frame);
    await new Promise((resolve) => setTimeout(resolve, 8));
  }
  await new Promise((resolve) => setTimeout(resolve, closeDelayMs));
  if (!res.writableEnded) res.end();
}

function filterJobs(query) {
  const search = String(query.get('search') || '').trim().toLowerCase();
  const regions = query.getAll('region').filter(Boolean).map((value) => value.toUpperCase());
  const directions = query.getAll('direction').filter(Boolean);
  const sponsorship = String(query.get('sponsorship') || '').trim().toLowerCase();

  return jobs.filter((job) => {
    if (search) {
      const haystack = `${job.title} ${job.company} ${job.region}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    if (regions.length && !regions.includes(regionCodeOf(job))) return false;
    if (directions.length && !directions.includes(job.direction)) return false;
    if (sponsorship) {
      const kind = String(job.card_v2?.sponsorship?.kind || 'unknown').toLowerCase();
      if (kind !== sponsorship) return false;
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

  if (pathname === '/__mock/health') {
    sendJson(req, res, 200, { ok: true, dataset: DATASET_NAME, jobs: jobs.length, favorites: [...favoriteIds] });
    return;
  }

  if (pathname === '/api/jobs' && method === 'GET') {
    const filtered = filterJobs(url.searchParams);
    /* bridge.js 每批预取 200 条（去重 + 交错需要宽窗口）；这里与服务端口径一致，
       夹到 1..200，旧的 limit=100 调用方行为不变。 */
    const limit = Math.max(1, Math.min(Number(url.searchParams.get('limit')) || 100, 200));
    const rawOffset = url.searchParams.get('offset');
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const offset =
      rawOffset !== null && rawOffset !== '' && Number.isFinite(Number(rawOffset)) && Number(rawOffset) >= 0
        ? Number(rawOffset)
        : (page - 1) * limit;
    const slice = filtered.slice(offset, offset + limit);
    sendJson(req, res, 200, {
      jobs: slice,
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

  if (pathname === '/api/jobs/filters' && method === 'GET') {
    sendJson(req, res, 200, {
      total: jobs.length,
      continents: [{ value: 'north_america', jobs: jobs.length, countries: 2 }],
      countries: [
        { code: 'US', name: 'United States', continent: 'north_america', jobs: jobs.length },
        { code: 'CA', name: 'Canada', continent: 'north_america', jobs: jobs.length },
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
      const detail = jobDetail(id);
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
    sendJson(req, res, 200, {
      favorites: [...favoriteIds].map((jobId) => ({ job_id: jobId, created_at: '2026-12-08T02:00:00+00:00' })),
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
  const resumeMatch = pathname.match(/^\/api\/resume\/(\d+)$/);
  if (resumeMatch) {
    if (String(resume.id) !== resumeMatch[1]) {
      sendJson(req, res, 404, { error: 'resume_not_found' });
      return;
    }
    if (method === 'DELETE') {
      sendJson(req, res, 200, { ok: true });
      return;
    }
    sendJson(req, res, 200, { resume });
    return;
  }

  if (pathname === '/api/account/profile' && method === 'GET') {
    sendJson(req, res, 200, profile);
    return;
  }

  if (pathname === '/api/ai/match' && method === 'GET') {
    sendJson(req, res, 200, {
      match: {
        job_id: Number(url.searchParams.get('jobId')) || null,
        match_score: 86,
        recommendation_type: 'apply_now',
        match_reason: '技能与岗位要求高度重合，只缺一项部署经验。',
        resume_profile_version: 1,
      },
      resume_profile_version: 1,
    });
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

  if (pathname === '/api/ai/optimize') {
    sendJson(req, res, 501, { error: 'not_implemented_in_mock', message: 'mock 不覆盖 ATS 优化，测试用不到。' });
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
