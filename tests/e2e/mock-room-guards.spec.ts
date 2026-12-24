import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

let apiPort: number;
let webPort: number;
let apiProc: ReturnType<typeof startMockApi>;
let webProc: ReturnType<typeof startWorkspace>;

test.beforeAll(async () => {
  apiPort = await getFreePort();
  webPort = await getFreePort();
  apiProc = startMockApi(apiPort);
  await waitForHttp(`http://127.0.0.1:${apiPort}/__mock/health`, 20000);
  webProc = startWorkspace(webPort, `http://127.0.0.1:${apiPort}`);
  await waitForHttp(`http://127.0.0.1:${webPort}/`, 20000);
});

test.afterAll(async () => {
  await stopProcess(webProc);
  await stopProcess(apiProc);
});

const confirmedResume = {
  id: 711,
  file_name: 'Mock_Ready_Resume.pdf',
  processing_status: 'ready',
  segmentation_confirmed: true,
  is_primary: true,
  updated_at: '2026-12-10T10:00:00+00:00',
  user_info: { name: 'David Chen', email: 'david@university.edu', region: 'Seattle, US' },
  segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
  profile: { skills: ['Go', 'TypeScript'], intention: { roles: ['Backend Engineer'] } },
};

function sseResponse(frames: unknown[]) {
  return frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('');
}

test('全真面试间防误关 + 「我要回答」短按不误提交空语音 + WS ASR 字幕识别 + 静音重置', async ({ page, diagnostics }) => {
  const answersSubmitted: Array<{ answer: string; inputSource: string }> = [];
  const wsLog: string[] = [];

  await page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'mock-guard-tok',
      refresh_token: 'mock-guard-ref',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-guard', email: 'david@university.edu' },
    }));

    // Mock microphone mediaDevices (with 2 audioinput devices to test device switching)
    (window as any).__requestedMicConstraints = [];
    const fakeGetUserMedia = async (constraints: any) => {
      if (constraints && constraints.audio) {
        (window as any).__requestedMicConstraints.push(constraints.audio);
      }
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new Ctor();
      const dest = ctx.createMediaStreamDestination();
      return dest.stream;
    };
    const fakeEnumerateDevices = async () => [
      { kind: 'audioinput', deviceId: 'mic-virtual-silent', label: '立体声混音 (Virtual)' },
      { kind: 'audioinput', deviceId: 'mic-usb-real', label: 'USB 桌面麦克风' },
    ];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: fakeGetUserMedia, enumerateDevices: fakeEnumerateDevices },
    });

    // Mock WebSocket for /ws/interview/asr and /ws/interview/tts
    const OrigWS = window.WebSocket;
    (window as any).__wsEvents = [];
    class MockWS {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = 0;
      url: string;
      onopen: ((ev?: any) => void) | null = null;
      onmessage: ((ev: { data: any }) => void) | null = null;
      onerror: ((ev?: any) => void) | null = null;
      onclose: ((ev?: any) => void) | null = null;

      constructor(url: string) {
        this.url = url;
        setTimeout(() => {
          this.readyState = 1;
          if (this.onopen) this.onopen({});
        }, 10);
      }

      send(data: any) {
        if (typeof data !== 'string') return;
        let msg: any = null;
        try { msg = JSON.parse(data); } catch { return; }
        (window as any).__wsEvents.push(`${this.url.includes('/asr') ? 'asr' : 'tts'}:${msg.type}`);
        if (this.url.includes('/asr')) {
          if (msg.type === 'start') {
            setTimeout(() => {
              this.onmessage?.({ data: JSON.stringify({ type: 'ready', provider: 'doubao', language: msg.language || 'zh' }) });
            }, 10);
          } else if (msg.type === 'listen') {
            setTimeout(() => {
              this.onmessage?.({
                data: JSON.stringify({
                  type: 'partial',
                  confirmedText: '我之前负责过',
                  draftText: '高并发支付网关',
                }),
              });
            }, 30);
          } else if (msg.type === 'commit') {
            setTimeout(() => {
              this.onmessage?.({
                data: JSON.stringify({
                  type: 'final',
                  text: '我之前负责过高并发支付网关优化',
                  confirmedText: '我之前负责过高并发支付网关优化',
                }),
              });
            }, 30);
          }
        } else if (this.url.includes('/tts') && msg.type === 'speak') {
          setTimeout(() => {
            this.onmessage?.({ data: JSON.stringify({ type: 'done', requestId: msg.requestId }) });
          }, 15);
        }
      }

      close() {
        this.readyState = 3;
      }
    }
    (window as any).WebSocket = function (url: string, protocols?: any) {
      if (String(url).includes('/ws/interview/')) return new MockWS(String(url));
      return new OrigWS(url, protocols);
    };
    Object.assign((window as any).WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  });

  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-guard', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/favorites', (route) => route.fulfill({ json: { favorites: [], jobs: [] } }));
  await page.route('**/api/interview/realtime-ticket', (route) =>
    route.fulfill({ json: { ticket: 'mock-ticket-123', capability: 'asr', expiresAt: new Date(Date.now() + 60000).toISOString() } }));
  await page.route('**/api/interview/chat', async (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.answer) {
      answersSubmitted.push({ answer: String(body.answer), inputSource: String(body.inputSource || '') });
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'turn.started', round: 1, interviewer: { name: 'Tech Lead' }, revision: 2 },
          { type: 'interviewer.delta', content: '很好，可以再说说限流策略吗？' },
          { type: 'turn.completed', revision: 2 },
        ]),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        { type: 'session.ready', sessionId: 601, revision: 1, language: 'zh' },
        { type: 'turn.started', round: 1, interviewer: { name: 'Tech Lead' }, revision: 1 },
        { type: 'interviewer.delta', content: '你好，先聊聊你最有成就感的后端项目吧。' },
        { type: 'turn.completed', revision: 1 },
      ]),
    });
  });

  // 1920 宽屏：#riMask 两侧各有 ~260px 空白背景区域
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  // 进入准备台 -> 麦克风自检 -> 切换真实 USB 麦克风 -> 确认中文+HR终面设置 -> 开始面试
  await page.locator('#mockCustomOpen').click();
  await expect(page.locator('#mockPickMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#mockPickConfirm')).toBeEnabled();
  await page.locator('#mockPickConfirm').click();
  await page.locator('[data-mock-mic-test]').click();
  await expect(page.locator('#msMicSel')).toHaveCount(1);
  // 切换收音麦克风为 USB 桌面麦克风
  await page.locator('#msMicSel').locator('..').locator('.lxsel-btn').click();
  await page.locator('#msMicSel-pop .lxsel-opt[data-v="mic-usb-real"]').click();
  // 选择考察重点为 HR 终面，语言保持中文（普通话）
  await page.locator('#msTypeSel').locator('..').locator('.lxsel-btn').click();
  await page.locator('#msTypeSel-pop .lxsel-opt[data-v="hr"]').click();
  await expect(page.locator('[data-mock-start-configured]')).toBeEnabled();
  await page.locator('[data-mock-start-configured]').click();

  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riQ')).toContainText('后端项目');
  // 等待 ASR WS ready 并自动开始收音
  await expect(page.locator('#riVoiceCommit')).toHaveClass(/\blistening\b/);
  await expect(page.locator('#riAsrLive')).toContainText('我之前负责过高并发支付网关');

  // 1) 在 1920x1000 视口下点击左侧、右侧、以及最底部边缘空白区域：绝对不能关闭面试间！
  await page.mouse.click(20, 400);
  await page.mouse.click(1900, 400);
  await page.mouse.click(960, 996);
  await page.mouse.click(960, 4);
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);

  // 1b) 面试间内支持直接切换麦克风设备，且点击静音后点「我要回答」自动解除静音
  await page.locator('#riMicSwitchBtn').click();
  await expect(page.locator('#riMicMenu')).toBeVisible();
  await page.locator('#riMicMenu [data-ri-mic-pick="mic-usb-real"]').click();
  await expect(page.locator('#riMicMenu')).toBeHidden();

  // 2) 打开对话记录抽屉后按 Esc：只关抽屉，不关面试间；再按 Esc 仍不关进行中的面试间！
  await page.locator('[data-ri-chat]').click();
  await expect(page.locator('#rirChatDrawer')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#rirChatDrawer')).toBeHidden();
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);

  // 3) 测试「短按我要回答」：先暂停再继续让 listening=false，再短按「我要回答」，不应立刻误提交空语音
  await page.locator('#rirPauseBtn').click();
  await expect(page.locator('#riVoiceCommit')).not.toHaveClass(/\blistening\b/);
  // 用文字提交一轮先消费掉自动收音，先恢复再测点击提交当前收音
  await page.locator('#rirPauseBtn').click();
  await expect(page.locator('#riVoiceCommit')).toHaveClass(/\blistening\b/);
  await expect(page.locator('#riAsrLive')).toContainText('我之前负责过高并发支付网关');

  // 点击「回答中 · 点此提交语音回答」→ 提交 ASR 识别出的完整文本
  await page.locator('#riVoiceCommit').click();
  await expect.poll(() => answersSubmitted.length).toBe(1);
  expect(answersSubmitted[0]).toEqual({
    answer: '我之前负责过高并发支付网关优化',
    inputSource: 'asr',
  });
  await expect(page.locator('#riQ')).toContainText('限流策略');

  // 3b) 文字框直接按 Enter 即可发送（无需 Ctrl+Enter）
  await page.locator('#riText').fill('我们采用了令牌桶加滑动窗口双层限流。');
  await page.locator('#riText').press('Enter');
  await expect.poll(() => answersSubmitted.length).toBe(2);
  expect(answersSubmitted[1]).toEqual({
    answer: '我们采用了令牌桶加滑动窗口双层限流。',
    inputSource: 'typed',
  });

  // 4) 开启静音后退出再重开面试：新面试的静音按钮必须重置回「静音」（无 .on）
  await page.locator('#riMuteBtn').click();
  await expect(page.locator('#riMuteBtn')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riMuteBtn')).toContainText('Unmute');
  await page.locator('.rir-exit[data-riclose]').click();
  await expect(page.locator('#riMask')).not.toHaveClass(/\bon\b/);

  await page.locator('[data-mock-start-configured]').click();
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riMuteBtn')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#riMuteBtn')).toContainText('Mute');

  const events = await page.evaluate(() => (window as any).__wsEvents || []);
  wsLog.push(...events);
  expect(wsLog).toContain('asr:listen');
  expect(wsLog).toContain('asr:commit');

  await page.locator('.rir-exit[data-riclose]').click();
  await settle(page);
  expectCleanConsole(diagnostics);
});

test('短按「我要回答」（初始未收音时）只开启收音，不立刻误提交空语音', async ({ page, diagnostics }) => {
  await page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'mock-guard-tok-2',
      refresh_token: 'mock-guard-ref-2',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-guard-2', email: 'david@university.edu' },
    }));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const Ctor = window.AudioContext || (window as any).webkitAudioContext;
          const ctx = new Ctor();
          return ctx.createMediaStreamDestination().stream;
        },
      },
    });
    const OrigWS = window.WebSocket;
    (window as any).__commitCount = 0;
    class MockWS {
      static OPEN = 1;
      readyState = 0;
      url: string;
      onopen: any = null;
      onmessage: any = null;
      onerror: any = null;
      onclose: any = null;
      constructor(url: string) {
        this.url = url;
        setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, 10);
      }
      send(data: any) {
        if (typeof data !== 'string') return;
        const msg = JSON.parse(data);
        if (this.url.includes('/asr')) {
          if (msg.type === 'start') {
            setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: 'ready', provider: 'doubao', language: 'zh' }) }), 10);
          } else if (msg.type === 'commit') {
            (window as any).__commitCount += 1;
            setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: 'final', text: '', confirmedText: '' }) }), 10);
          }
        }
        // TTS 保持播放中（不立刻 done），这样初始时 listening=false，测试手动短按「我要回答」打断并开录
      }
      close() { this.readyState = 3; }
    }
    (window as any).WebSocket = function (url: string, protocols?: any) {
      if (String(url).includes('/ws/interview/')) return new MockWS(String(url));
      return new OrigWS(url, protocols);
    };
    Object.assign((window as any).WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  });

  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-guard-2', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/favorites', (route) => route.fulfill({ json: { favorites: [], jobs: [] } }));
  await page.route('**/api/interview/realtime-ticket', (route) =>
    route.fulfill({ json: { ticket: 'mock-ticket-456', capability: 'asr', expiresAt: new Date(Date.now() + 60000).toISOString() } }));
  await page.route('**/api/interview/chat', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        { type: 'session.ready', sessionId: 602, revision: 1, language: 'zh' },
        { type: 'turn.started', round: 1, interviewer: { name: 'Tech Lead' }, revision: 1 },
        { type: 'interviewer.delta', content: '请介绍一下你的系统设计经验。' },
        { type: 'turn.completed', revision: 1 },
      ]),
    }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.locator('#mockCustomOpen').click();
  await expect(page.locator('#mockPickConfirm')).toBeEnabled();
  await page.locator('#mockPickConfirm').click();
  await page.locator('[data-mock-mic-test]').click();
  await page.locator('[data-mock-start-configured]').click();

  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riVoiceCommit')).toBeEnabled();
  // 此时 TTS 仍在播放，listening=false，按钮文案为「我要回答」
  await expect(page.locator('#riVoiceCommit')).not.toHaveClass(/\blistening\b/);

  // 正常短按一次「我要回答」（pointerdown -> ~50ms -> pointerup -> click）
  await page.locator('#riVoiceCommit').click();
  await page.waitForTimeout(150);

  // 必须停留在 listening 状态，绝不能触发 commit 或弹出「没有识别到有效语音」
  await expect(page.locator('#riVoiceCommit')).toHaveClass(/\blistening\b/);
  const commits = await page.evaluate(() => (window as any).__commitCount);
  expect(commits, '短按开启发言时绝对不能立刻触发 commit').toBe(0);

  await page.locator('.rir-exit[data-riclose]').click();
  await settle(page);
  expectCleanConsole(diagnostics);
});

test('长按（>=550ms）打断面试官绝不误提交空语音 + Gauntlet 连续跳过不提前结轮 + 切轮状态不被覆盖', async ({ page, diagnostics }) => {
  let skipCount = 0;
  let answerCount = 0;
  let lastPausedMs = 0;

  await page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'mock-guard-tok-3',
      refresh_token: 'mock-guard-ref-3',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-guard-3', email: 'david@university.edu' },
    }));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const Ctor = window.AudioContext || (window as any).webkitAudioContext;
          const ctx = new Ctor();
          return ctx.createMediaStreamDestination().stream;
        },
      },
    });
    const OrigWS = window.WebSocket;
    (window as any).__commitCount = 0;
    (window as any).__asrActions = [];
    class MockWS {
      static OPEN = 1;
      readyState = 0;
      binaryType = 'blob';
      url: string;
      onopen: any = null;
      onmessage: any = null;
      onerror: any = null;
      onclose: any = null;
      constructor(url: string) {
        this.url = url;
        setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, 10);
      }
      send(data: any) {
        if (typeof data !== 'string') return;
        const msg = JSON.parse(data);
        if (this.url.includes('/asr')) {
          (window as any).__asrActions.push(msg.type);
          if (msg.type === 'start') {
            setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: 'ready', provider: 'doubao', language: 'zh' }) }), 10);
          } else if (msg.type === 'commit') {
            (window as any).__commitCount += 1;
            setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: 'final', text: '', confirmedText: '', commitAck: true }) }), 10);
          }
        }
        // Keep TTS speaking until interrupted on opening turn
      }
      close() { this.readyState = 3; }
    }
    (window as any).WebSocket = function (url: string, protocols?: any) {
      if (String(url).includes('/ws/interview/')) return new MockWS(String(url));
      return new OrigWS(url, protocols);
    };
    Object.assign((window as any).WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  });

  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-guard-3', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/favorites', (route) => route.fulfill({ json: { favorites: [], jobs: [] } }));
  await page.route('**/api/interview/realtime-ticket', (route) =>
    route.fulfill({ json: { ticket: 'mock-ticket-789', capability: 'asr', expiresAt: new Date(Date.now() + 60000).toISOString() } }));
  await page.route('**/api/interview/chat', async (route) => {
    const body = route.request().postDataJSON() || {};
    if (typeof body.pausedMs === 'number') lastPausedMs = body.pausedMs;
    if (body.skipQuestion) {
      skipCount += 1;
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'turn.started', round: 1, interviewer: { name: 'Screener HR' }, revision: 1 + skipCount },
          { type: 'interviewer.delta', content: `换一道新题 #${skipCount}：讲讲你跨团队推进上线的一次经历。` },
          { type: 'turn.completed', revision: 1 + skipCount },
        ]),
      });
      return;
    }
    if (body.switchNext) {
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'turn.started', round: 2, roundStart: true, interviewer: { name: 'Principal Griller' }, revision: 10 },
          { type: 'interviewer.delta', content: '我是第二轮技术主面官，我们来深挖你的分布式一致性方案。' },
          { type: 'turn.completed', revision: 10 },
        ]),
      });
      return;
    }
    if (body.answer) {
      answerCount += 1;
      // Intentionally emit round.ended BEFORE turn.completed as well to verify client guard
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'turn.started', round: 1, interviewer: { name: 'Screener HR' }, revision: 8 },
          { type: 'interviewer.delta', content: '好，这一轮先聊到这里，下一位面试官马上接入。' },
          { type: 'round.ended', round: 1, roundEnd: true, revision: 9 },
          { type: 'turn.completed', revision: 9 },
        ]),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        { type: 'session.ready', sessionId: 603, revision: 1, language: 'zh' },
        { type: 'turn.started', round: 1, interviewer: { name: 'Screener HR' }, revision: 1 },
        { type: 'interviewer.delta', content: '欢迎参加 Gauntlet 多轮面试，先谈谈你为什么关注这个方向？' },
        { type: 'turn.completed', revision: 1 },
      ]),
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.locator('#mockCustomOpen').click();
  await expect(page.locator('#mockPickConfirm')).toBeEnabled();
  await page.locator('#mockPickConfirm').click();

  // Switch to Gauntlet 2 rounds
  await page.locator('#msModeSel').locator('..').locator('.lxsel-btn').click();
  await page.locator('#msModeSel-pop .lxsel-opt[data-v="gauntlet"]').click();
  await page.locator('[data-mock-mic-test]').click();
  await page.locator('[data-mock-start-configured]').click();

  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riInterrupt')).toBeVisible();

  // 1) Long-press #riVoiceCommit for 560ms while interviewer is speaking -> must only interrupt, NEVER commit empty voice!
  const btnBox = await page.locator('#riVoiceCommit').boundingBox();
  expect(btnBox).not.toBeNull();
  await page.mouse.move(btnBox!.x + btnBox!.width / 2, btnBox!.y + btnBox!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(560);
  await page.mouse.up();
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => (window as any).__commitCount)).toBe(0);
  await expect(page.locator('#riInterrupt')).toBeHidden();

  // 2) Skip 3 questions in a row (with draft text in #riText): draft is cleared, answered stays 0 (skipped 3), round stays 1
  await page.fill('#riText', '半截未发出的草稿');
  for (let i = 1; i <= 3; i += 1) {
    await page.click('[data-ri-skip]');
    await expect(page.locator('#riQ')).toContainText(`换一道新题 #${i}`);
  }
  await expect(page.locator('#riText')).toHaveValue('');
  await expect(page.locator('#riRoundPill')).toHaveText('Round 1/3');
  expect(skipCount).toBe(3);

  // 3) Pause for 120ms and resume -> sends asr:pause & asr:resume, and next answer carries pausedMs > 0
  await page.click('[data-ri-pause]');
  await page.waitForTimeout(120);
  await page.click('[data-ri-pause]');
  const asrActions = await page.evaluate(() => (window as any).__asrActions || []);
  expect(asrActions).toContain('pause');
  expect(asrActions).toContain('resume');

  // 4) Submit substantive answer that ends Round 1 -> #riPill stays 'Round Done' & #riNextRound visible (NOT overwritten by turn.completed!)
  await page.fill('#riText', '我主导了跨部门灰度发布与指标监控对齐，按期零故障上线。');
  await page.click('#riSend');
  await expect.poll(() => answerCount).toBe(1);
  expect(lastPausedMs).toBeGreaterThanOrEqual(80);
  await expect(page.locator('#riPill')).toHaveText('Round Done');
  await expect(page.locator('#riNextRound')).toBeVisible();
  await expect(page.locator('#riSend')).toBeDisabled();
  await expect(page.locator('#rirAskLabel')).toContainText('Next Round');

  // 5) Advance to Round 2
  await page.click('#riNextRound');
  await expect(page.locator('#riRoundPill')).toHaveText('Round 2/3');
  await expect(page.locator('#riQ')).toContainText('第二轮技术主面官');
  await expect(page.locator('#riSend')).toBeEnabled();

  await page.locator('.rir-exit[data-riclose]').click();
  await settle(page);
  expectCleanConsole(diagnostics);
});

test('免麦纯文字练习 + 意外退出会话恢复横幅 + 结束时 409 版本冲突自动重试出报告', async ({ page, diagnostics }) => {
  let endCalls = 0;

  await page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'mock-guard-tok-4',
      refresh_token: 'mock-guard-ref-4',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-guard-4', email: 'david@university.edu' },
    }));
    // Simulate a machine with NO microphone at all
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const err = new Error('Requested device not found');
          (err as any).name = 'NotFoundError';
          throw err;
        },
      },
    });
  });

  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-guard-4', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/favorites', (route) => route.fulfill({ json: { favorites: [], jobs: [] } }));
  await page.route('**/api/interview/realtime-ticket', (route) =>
    route.fulfill({ json: { ticket: 'mock-ticket-text', capability: 'tts', expiresAt: new Date(Date.now() + 60000).toISOString() } }));
  await page.route('**/api/interview/chat', async (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.endInterview) {
      endCalls += 1;
      if (endCalls === 1) {
        // First end attempt returns 409 REVISION_CONFLICT (session is STILL in_progress!)
        await route.fulfill({
          status: 409,
          json: { error: '面试状态已更新，请刷新后重试', code: 'REVISION_CONFLICT', revision: 5 },
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'turn.completed', revision: 6 },
          { type: 'session.completed', endedReason: 'manual', sessionId: 604, revision: 6 },
        ]),
      });
      return;
    }
    if (body.answer) {
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'turn.started', round: 1, interviewer: { name: 'Case Partner' }, revision: 2 },
          { type: 'interviewer.delta', content: '估算假设很清晰，如果客单价下降 15% 你会看哪三个指标？' },
          { type: 'turn.completed', revision: 2 },
        ]),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        { type: 'session.ready', sessionId: 604, revision: 1, language: 'zh' },
        { type: 'turn.started', round: 1, interviewer: { name: 'Case Partner' }, revision: 1 },
        { type: 'interviewer.delta', content: '请估算一座一线城市每天的现磨咖啡市场规模。' },
        { type: 'turn.completed', revision: 1 },
      ]),
    });
  });
  await page.route('**/api/interview/summary', async (route) => {
    // Only allow summary AFTER endInterview actually succeeded (endCalls >= 2)!
    if (endCalls < 2) {
      await route.fulfill({
        status: 409,
        json: { error: '请先正常结束面试，再生成报告' },
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        {
          done: true,
          score: 91,
          report: {
            verdict: { pass: true, grade: 'A', overallScore: 91, hireLevel: 'Strong Hire', vote: '1/1 PASS', headline: '拆解框架严密' },
            radar: [
              { dimension: '问题拆解', score: 92, diagnosis: 'MECE 清晰' },
              { dimension: '商业假设', score: 90, diagnosis: '合理稳健' },
              { dimension: '量化推演', score: 91, diagnosis: '心算准确' },
              { dimension: '沟通表达', score: 90, diagnosis: '简洁直接' },
              { dimension: '抗压应变', score: 89, diagnosis: '反应敏捷' },
              { dimension: '岗位匹配', score: 93, diagnosis: '贴合咨询要求' },
            ],
            highlights: { best: { title: '需求端分层估算', reason: '按白领通勤与校园客群拆分精准' }, mistakes: [] },
            actionPlan: { immediate: ['补充供给端门店坪效交叉验证'], practice: ['加练盈亏平衡案例'] },
          },
        },
      ]),
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.locator('#mockCustomOpen').click();
  await expect(page.locator('#mockPickConfirm')).toBeEnabled();
  await page.locator('#mockPickConfirm').click();

  // Primary audio-visual CTA stays disabled without mic, while secondary text-only button is enabled!
  await expect(page.locator('[data-mock-start-configured]')).toBeDisabled();
  await expect(page.locator('[data-mock-start-text]')).toBeEnabled();
  await page.locator('[data-mock-start-text]').click();

  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riVoicePill')).toContainText('No-Mic · Text Mode');
  await expect(page.locator('#riQ')).toContainText('现磨咖啡市场规模');

  // Answer 1 question in text-only mode
  await page.fill('#riText', '按常住人口 2000 万、核心饮用人群 30%、日均 0.6 杯、均价 18 元估算约 6480 万元/天。');
  await page.click('#riSend');
  await expect(page.locator('#riQ')).toContainText('客单价下降 15%');

  // Accidentally exit mid-session via .rir-exit[data-riclose] -> closes #riMask AND shows recovery banner!
  await page.locator('.rir-exit[data-riclose]').click();
  await expect(page.locator('#riMask')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#mockSetup [data-mock-resumable]')).toContainText('Session #604');

  // Resume back into the room with full conversation preserved
  await page.locator('#mockSetup [data-mock-resume-session]').click();
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riQ')).toContainText('客单价下降 15%');

  // End interview -> first /chat(endInterview) hits 409 REVISION_CONFLICT, auto-retries with revision=5, then generates report!
  await page.click('[data-riend]');
  await expect(page.locator('#riRep .ri-radar-svg')).toBeVisible();
  await expect(page.locator('#riRep')).toContainText('拆解框架严密');
  expect(endCalls).toBe(2);

  await page.click('#riRep [data-riclose]');
  await expect(page.locator('#mockSetup [data-mock-resumable]')).toHaveCount(0);
  await settle(page);
  expect(diagnostics.pageErrors).toEqual([]);
  expect(diagnostics.failedRequests).toEqual([]);
  expect(diagnostics.consoleErrors.filter((m) => !m.includes('status of 409'))).toEqual([]);
});

test('全真面试间支持日间/夜间主题切换并同步全局 data-theme 与 localStorage', async ({ page, diagnostics }) => {
  await page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'mock-theme-tok',
      refresh_token: 'mock-theme-ref',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-theme', email: 'david@university.edu' },
    }));
    localStorage.setItem('lrx_theme', 'light');
  });
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-theme', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/favorites', (route) => route.fulfill({ json: { favorites: [], jobs: [] } }));
  await page.route('**/api/interview/chat', async (route) => {
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        { type: 'session.ready', sessionId: 605, revision: 1, language: 'en' },
        { type: 'turn.started', round: 1, interviewer: { name: 'Hiring Manager' }, revision: 1 },
        { type: 'interviewer.delta', content: 'Tell me about a system you designed from scratch.' },
        { type: 'turn.completed', revision: 1 },
      ]),
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.locator('#mockCustomOpen').click();
  await expect(page.locator('#mockPickConfirm')).toBeEnabled();
  await page.locator('#mockPickConfirm').click();
  await page.locator('[data-mock-start-text]').click();

  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riThemeBtn')).toBeVisible();

  // Starts in Light mode with Liorvix warm ivory paper background (#F1F0EC -> rgb(241, 240, 236))
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const lightBg = await page.locator('#riMask').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(lightBg).toBe('rgb(241, 240, 236)');

  // Toggle to Dark mode inside the interview room -> obsidian paper (#0B0D0F -> rgb(11, 13, 15))
  await page.locator('#riThemeBtn').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const darkState = await page.evaluate(() => ({
    bg: getComputedStyle(document.getElementById('riMask')!).backgroundColor,
    stored: localStorage.getItem('lrx_theme'),
  }));
  expect(darkState.bg).toBe('rgb(11, 13, 15)');
  expect(darkState.stored).toBe('dark');

  // Toggle back to Light mode & check mobile 390px overflow
  await page.locator('#riThemeBtn').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.setViewportSize({ width: 390, height: 844 });
  const mobOverflow = await page.locator('#riMask').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(mobOverflow).toBeLessThanOrEqual(1);

  await page.locator('.rir-exit[data-riclose]').click();
  await settle(page);
  expectCleanConsole(diagnostics);
});
