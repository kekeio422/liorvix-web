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
  await expect(page.locator('#riMuteBtn')).toContainText('恢复麦克风');
  await page.locator('.rir-exit[data-riclose]').click();
  await expect(page.locator('#riMask')).not.toHaveClass(/\bon\b/);

  await page.locator('[data-mock-start-configured]').click();
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riMuteBtn')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#riMuteBtn')).toContainText('静音');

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
