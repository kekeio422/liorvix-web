# 岗位结构整治记录（2026-12-08）

本文记录一次针对「岗位结构混乱」的整治：**前端维度改为服务端词表单一来源**，外加后端 T1
（用工类型单源化）的收尾与复核。诊断与任务卡的来源是后端仓库的
`docs/jobs-audit/00-diagnosis.md`（6 条根因、8 张卡，挂在 W1d 下）。

## 1. 起点：一次事故

上一轮把 `app.js` 的 28 处词表替换写成了整文件正则批处理，其中新插入的
`function serverParams() {` 恰好成为一条惰性匹配的起点，**吞掉约 4500–5000 行**，
文件从约 6150 行剩 770 行，工作台不可用。

恢复结论（已穷尽排查）：

| 尝试 | 结果 |
| --- | --- |
| 磁盘上 >250KB 且当日修改的 js/bak/orig | 只有 node_modules / .next 产物 |
| VS Code 本地历史 `%APPDATA%\Code\User\History` | 无该资源的 entries（目录为空） |
| 回收站 / 卷影副本 | 无 / 无权限 |
| Temp、OneDrive | 无完整副本 |
| DSH 会话库（zstd 分帧） | 解压后最大含 `renderJobs` 的片段仅 52KB，无工具入参 |

因此按 `git show HEAD:app.js` 的原始 blob 逐字节写回（257,625 字节，与 HEAD 零差异）。
**丢失的是上一轮对 app.js 的约 1000 行未提交改动**（新旧模型适配层），已按本文第 3 节重写。
截断版保留在 `tmp2/_recover/app.broken-1555.js`；幸存的新模型代码在
`tmp2/_recover/new-head-reference.js`。

> 教训：`app.js` 是 5000+ 行的单文件，**禁止**对它做整文件正则/切片式重写。
> 定点 `edit` + 每批 `node --check` + 盯行数，是这类改动的唯一安全做法。

## 2. 期间修掉的两个真 bug（`bridge.js`）

| 位置 | 现象 | 修法 |
| --- | --- | --- |
| `countryCode()` | 正则写成 `/^[A-Z]{2]$/`（`]` 位置错），永不匹配 → **165 个国家全被过滤掉**，地区维度长不出来 | 改为 `/^[A-Z]{2}$/` |
| `queryJobs()` | 原始参数直接进 `jobParams()`，少传任一维度就抛 `Cannot read properties of undefined` | 先 `cleanFilters()` 再构造参数 |

## 3. 前端维度：一张表，一个来源

`app.js` 顶部 `DIMS` 是唯一的维度定义（10 项），同一张表驱动四件事：

```
状态键 S[st]  ↔  URL hash 键  ↔  接口参数（bridge cleanFilters 的键）  ↔  词表键
```

| 维度 | 状态键 | 接口参数 | 词表 | 多值 |
| --- | --- | --- | --- | --- |
| 洲 | `continent` | `continent` | `/api/jobs/filters` | ✓ |
| 国家 | `country` | `country` | `/api/jobs/filters` | ✓ |
| 用工类型 | `kind` | `kind` | `/api/jobs/facets` | ✓ |
| 职能 | `func` | `function` | `/api/jobs/facets` | ✓ |
| 方向 | `dir` | `direction` | `/api/configs` | ✓ |
| Sponsor | `sponsor` | `sponsorship` | `/api/jobs/facets` | 单选 |
| 工作方式 | `mode` | `mode` | `/api/jobs/facets` | ✓ |
| 经验 | `band` | `band` | `/api/jobs/facets` | ✓ |
| 发布时间 | `posted` | `posted` | 契约枚举 | 单选 |
| 技能 | `skills` | —（本地） | 已加载数据 | ✓ |

删掉的本地推断：`FL` 手写维度表、`REGION_LABEL` 35 国表、`FN_DIRECTION` 5 项映射、
发中文国家名的旧 `serverParams()`。

**设计取舍（有意的）**：

1. **「届别」下线**：服务端没有 seniority 维度，只有 `experience_band`（年限）。筛选改用「经验」，
   卡片上仍显示级别文案（`card_v2.level`）。
2. **发布时间**由区间滑块改成 `24h / 7d / 30d` 单选——这是服务端唯一支持的形态。
3. **技能**是唯一允许的本地维度，界面明说「只在已加载的岗位里过滤」。
4. **卡片地区不用国家码**：`country_code` 在默认列表路径上填充率实测 0/100，改用
   `card_v2.location.label`（99/100 有值）；国家码只在有值时用来补中文国名。
5. **计数不自己算**：选项与数字都来自 `LXR.vocab()`（3 个接口、内存缓存 5 分钟），
   替代原先「每个筛选项一个计数请求」的并发风暴。

## 4. 验收（2026-12-08 17:0x 实测，本地 5300 + 5200，真实数据）

- 探针 `tmp2/_lead/verify.mjs --expect-app`：**exit 0，failures 为空**。
  逐项比对浏览器内 `LXR.filterJobs()` 与直连接口的 total（带 ±10 条漂移容忍）：
  `kind 实习 / 校招 / 实习+校招 / function finance / engineering / country US /
  continent north_america / mode remote / band 0-1 / direction SDE / sponsorship yes /
  country US + kind 社招 / 无条件基线` 全部一致；页面 10 张卡、抽屉 6 个主维度、0 pageerror。
- 深链：`#jobs?kind=实习` → 13,676；`#jobs?function=finance` → 14,145；
  `#jobs?country=US&kind=社招` → 180,762。刷新后条件保留、条件 chip 正常。
  （库在持续同步，几十分钟就会涨几十条；上表的数字是当天某一刻的实测，别当常量断言。）
- `node --check app.js` 通过；旧符号（`FL.region` / `REGION_LABEL` / `FN_DIRECTION` /
  `S.region` …）grep 归零。
- `node scripts/preflight.mjs`：**8 PASS / 0 WARN / 0 FAIL**。
- 截图：`tmp2/_lead/final-jobs-1440.png`、`final-jobs-390.png`、`final-drawer-1440.png`。

## 5. 仍存在的缺口（不在本次范围，已量化）

| 缺口 | 实测 | 归属 |
| --- | --- | --- |
| 筛选面板的非用工类型计数是预计算旧值（刷新钩子 2026-12-04 停更） | remote +4.44%、经验 0-1 **−10.55%**、engineering +3.48%、Sponsor +0.87%；用工类型 0%（实时） | 后端 P1（诊断 §5.1 已挂账） |
| **`unknown` 桶可选性不一致**：`kind=unknown` / `sponsorship=unknown` 谓词生效（146,750 / 485,470），但 `mode=unknown`、`band=unknown`、`country=unknown`、`function=unknown` **被服务端静默忽略、返回全库**。facets 却照常给这些桶计数：`workplace_mode=unknown` **291,744（56%）**、`experience_band=unknown` 244,478 | 前端已按维度差异处理：`mode`/`band` 的 `unknown` 不进选项，`ALLOWED` 白名单不含它们（手写链接里的该值会被清洗掉）；`kind`/`sponsor` 的 `unknown` 保留 | 后端（谓词与词表要对齐） |
| **非法枚举值不报错**：`?band=xyz` / `?kind=不存在` / `?mode=` 一律返回全库（524,346），不返回 400 | — | 后端（契约应显式 400 或忽略并回显剔除项） |
| 默认列表路径不返回 `country_code` | 0/100 填充 | 后端（视图缺列） |
| 方向兜底值占比高（`direction` 分类质量） | 诊断 T2 未动 | 后端 T2 |
| `0181_job_taxonomy.sql` 未落库 | 字典表 / `jobs_v3.employment_kind` / 计数 RPC 均不存在 | 运维（需写凭据 + 低峰 + 回填） |

## 6. 自查命令

```powershell
node --check app.js                                  # 语法
node tmp2/_lead/verify.mjs --expect-app              # 数据层 + 页面层探针（exit 0 才算过）
node tmp2/_lead/deeplink.mjs                         # 深链
node scripts/preflight.mjs                           # 上线前 8 项
```

`tmp2/` 是临时目录，不入库；探针脚本如需长期使用，应移入 `tests/`。
