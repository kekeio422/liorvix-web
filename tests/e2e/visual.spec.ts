import fs from 'node:fs';
import path from 'node:path';

import { test, expect } from '../helpers/diagnostics';
import { VIEWS } from '../helpers/views';
import { freezeClock, setTheme } from '../helpers/clock';
import { pngSize } from '../helpers/png';

/**
 * 视觉基线：8 个视图 × 1440/390 × 亮/暗 = 32 张 PNG。
 *
 * 生成的是「基线」而不是「比对」：每次运行先清空 tests/screenshots/baseline，
 * 再重新截图并写 manifest.json。后续做回归时可以直接拿这些 PNG 做 diff，
 * 或改用 Playwright 的 toHaveScreenshot + --update-snapshots。
 *
 * 稳定性来自：系统 Chrome、冻结 Date、固定 locale/timezone、失败重试 0、
 * 关闭动画/过渡、等待字体与 LXR bootstrap。
 */

const ROOT = process.cwd();
const BASELINE_DIR = path.join(ROOT, 'tests', 'screenshots', 'baseline');
const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;
const THEMES = ['light', 'dark'] as const;

test.beforeAll(() => {
  fs.rmSync(BASELINE_DIR, { recursive: true, force: true });
  fs.mkdirSync(BASELINE_DIR, { recursive: true });
});

for (const view of VIEWS) {
  test(`视觉基线 · ${view.label}（1440/390 × 亮/暗）`, async ({ page, baseURL }) => {
    await freezeClock(page);

    for (const size of SIZES) {
      for (const theme of THEMES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.goto(`${baseURL}/app#${view.id}`, { waitUntil: 'domcontentloaded' });
        await setTheme(page, theme);
        await page.reload({ waitUntil: 'domcontentloaded' });

        await expect(page.locator('html'), '主题已应用').toHaveAttribute('data-theme', theme);
        await page.waitForFunction(
          () => Boolean((window as any).LXR && (window as any).LXR.appReady === true),
          undefined,
          { timeout: 20000 }
        );
        await page.waitForFunction(
          () => Boolean((window as any).LXR && (window as any).LXR.bootstrap),
          undefined,
          { timeout: 20000 }
        );
        await expect(page.locator(`#v-${view.id}`), `${view.label} 视图激活`).toHaveClass(/\bon\b/);

        if (view.id === 'jobs') {
          await expect(page.locator('#rows .job'), '岗位卡数量').toHaveCount(10);
        }

        await page.addStyleTag({
          content:
            '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
        });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            })
        );
        await page.waitForTimeout(150);

        const file = path.join(BASELINE_DIR, `${view.id}-${size.width}-${theme}.png`);
        await page.screenshot({
          path: file,
          fullPage: false,
          animations: 'disabled',
          caret: 'hide',
        });

        const actual = pngSize(file);
        expect(actual, `${path.basename(file)} 尺寸`).toEqual({
          width: size.width,
          height: size.height,
        });
        expect(fs.statSync(file).size, `${path.basename(file)} 非空白图`).toBeGreaterThan(5000);
      }
    }
  });
}

test('视觉基线清单：数量与宽高全部正确', async () => {
  const files = fs
    .readdirSync(BASELINE_DIR)
    .filter((name) => name.endsWith('.png'))
    .sort();

  expect(files, '基线 PNG 数量').toHaveLength(VIEWS.length * SIZES.length * THEMES.length);

  const entries = files.map((name) => {
    const size = pngSize(path.join(BASELINE_DIR, name));
    return {
      file: `tests/screenshots/baseline/${name}`,
      ...size,
    };
  });

  expect(entries.filter((entry) => entry.width === 1440), '1440 宽基线').toHaveLength(
    VIEWS.length * THEMES.length
  );
  expect(entries.filter((entry) => entry.width === 390), '390 宽基线').toHaveLength(
    VIEWS.length * THEMES.length
  );

  const manifest = {
    generatedAt: new Date().toISOString(),
    referenceTime: '2026-12-08T03:00:00Z',
    theme: ['light', 'dark'],
    sizes: SIZES.map((size) => `${size.width}x${size.height}`),
    views: VIEWS.map((view) => view.id),
    entries,
  };
  fs.writeFileSync(
    path.join(BASELINE_DIR, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );
});
