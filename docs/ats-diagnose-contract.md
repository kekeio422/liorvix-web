# ATS 诊断工作台接口契约（A5-1 ~ A5-3 · 冻结于 2026-12-14）

> 本文是 `#v-ats` 诊断工作台与后端之间的**唯一字段口径**。前端按本文写 mock 与渲染，
> 后端按本文输出。要改字段，先改这里，再改两侧。
> 任务卡见 [`../../docs/MASTER-PLAN.md`](../../docs/MASTER-PLAN.md) 的 A5-1 ~ A5-4。

## 0. 设计原则（决定字段为什么长这样）

1. **诊断零 LLM、零积分、可复现**：同一份简历 + 同一个 JD 永远得到同一个分数。
   因此「优化前 / 优化后」天然同口径，不需要额外校准。
2. **分数只有一个来源**：`overall` 与 `dimensions[].score` 全部由后端引擎算，
   前端不算分、不四舍五入、不拼凑。
3. **零假数据**：不展示「预估得分」；前端不展示档期次数（后端是积分制）；
   引擎名固定为接口返回的 `engine.name` + `engine.version`。
4. **生成必须可溯源**：LLM 产出的每条改动都带 `evidence`（原简历里支撑它的原文片段）
   与 `jd_keywords`（这条改动对齐了哪些 JD 关键词），后端再过一道校验，
   新增数字 / 无依据技能会被标记为 `flagged`，前端默认不勾选。

---

## 1. `POST /api/ai/optimize/diagnose` — 诊断（新增）

调用：`bridge.js` → `window.LXR.diagnoseAts(payload)`。
**不调用模型、不扣积分**，响应通常在 300ms 内。

### 请求

```json
{
  "resumeId": 3,
  "jobId": 12,
  "targetPosition": "Research Intern, NLP",
  "targetCompany": "Meridian",
  "targetRegion": "us",
  "jdContent": "…完整 JD 原文…"
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `resumeId` | ✅ | 必须是 `processing_status=ready` 且 `segmentation_confirmed=true` 的简历 |
| `jobId` | ❌ | 传了就用库里的岗位 JD 补全 `targetPosition/company/region/jdContent` |
| `targetPosition` | ⚠️ | 没有 `jobId` 时必填 |
| `targetCompany` / `targetRegion` | ❌ | 缺省用岗位 / 简历分层推导 |
| `jdContent` | ❌ | 没有 `jobId` 时建议传；不传则只做格式与量化诊断，关键词维度记 `applied=false` |

### 200 响应

```json
{
  "engine": { "name": "Liorvix ATS", "version": "1.0" },
  "target": {
    "jobId": 12,
    "position": "Research Intern, NLP",
    "company": "Meridian",
    "region": "us",
    "jdChars": 3210,
    "jdKeywordCount": 24
  },
  "resume": {
    "id": 3,
    "name": "NYU_SDE_Resume",
    "fileName": "NYU_2025_SDE_Resume_Sample(1).pdf",
    "fileType": "pdf",
    "sizeBytes": 2048,
    "pages": 1,
    "language": "en"
  },
  "score": {
    "overall": 68,
    "grade": "risk",
    "label": "待优化",
    "verdict": "被 ATS 初筛淘汰风险较高，主要原因是核心技能缺口。",
    "primaryReason": "keywords",
    "dimensions": [
      {
        "key": "ats",
        "label": "格式解析",
        "labelEn": "ATS Formatting",
        "score": 96,
        "weight": 0.2,
        "applied": true,
        "note": "文字可完整提取，单栏结构，无表格"
      },
      {
        "key": "keywords",
        "label": "关键词匹配",
        "labelEn": "Keyword Match",
        "score": 52,
        "weight": 0.3,
        "applied": true,
        "note": "14 个硬技能命中 8 个"
      },
      {
        "key": "experience",
        "label": "经历相关度",
        "labelEn": "Experience Relevance",
        "score": 71,
        "weight": 0.2,
        "applied": true,
        "note": "3 段经历与目标岗位方向一致"
      },
      {
        "key": "evidence",
        "label": "成果量化",
        "labelEn": "Impact Quantification",
        "score": 58,
        "weight": 0.2,
        "applied": true,
        "note": "9 条要点中 4 条带数字结果"
      },
      {
        "key": "region",
        "label": "地区适配",
        "labelEn": "Region Fit",
        "score": 82,
        "weight": 0.1,
        "applied": true,
        "note": "符合美国校招简历惯例"
      },
      {
        "key": "profile_fit",
        "label": "画像契合",
        "labelEn": "Profile Fit",
        "score": 0,
        "weight": 0,
        "applied": false,
        "note": "缺少岗位职级信息，本维度未参与评分"
      }
    ]
  },
  "keywords": {
    "coverage": 0.57,
    "hard": {
      "total": 14,
      "matchedCount": 8,
      "missingCount": 6,
      "matched": [
        {
          "name": "Python",
          "category": "tool",
          "importance": "must_have",
          "matched": true,
          "matchKind": "exact",
          "matchedText": "Python",
          "sections": ["skills", "experience"]
        }
      ],
      "missing": [
        {
          "name": "LLM",
          "category": "technical",
          "importance": "must_have",
          "matched": false,
          "matchKind": "none",
          "matchedText": null,
          "sections": []
        }
      ]
    },
    "soft": { "total": 4, "matchedCount": 3, "missingCount": 1, "matched": [], "missing": [] }
  },
  "format": {
    "score": 96,
    "checks": [
      { "key": "text_extractable", "label": "文字可提取率", "status": "pass", "detail": "100%" },
      { "key": "layout_columns", "label": "多栏 / 表格", "status": "pass", "detail": "单栏，无表格" },
      { "key": "heading_hierarchy", "label": "段落层级", "status": "pass", "detail": "H1 / H2 规整" },
      { "key": "contact_block", "label": "联系方式", "status": "pass", "detail": "邮箱与电话在正文区" },
      { "key": "file_pages", "label": "篇幅", "status": "warn", "detail": "1 页，校招建议 ≤ 1 页" }
    ],
    "file": { "name": "NYU_2025_SDE_Resume_Sample(1).pdf", "type": "pdf", "sizeBytes": 2048, "pages": 1 }
  },
  "impact": {
    "score": 58,
    "bulletCount": 9,
    "quantifiedCount": 4,
    "strongOpenerCount": 5,
    "issues": [
      {
        "id": "impact-1",
        "section": "experience",
        "entry": "Meridian — Research Intern",
        "text": "Responsible for training NLP models on research datasets.",
        "kind": "no_metric",
        "note": "这条要点没有量化结果，ATS 与 HR 都无法判断影响大小"
      }
    ]
  },
  "jdKeywords": [
    { "name": "LLM", "category": "technical", "importance": "must_have" },
    { "name": "PyTorch", "category": "tool", "importance": "must_have" }
  ],
  "suggestions": ["优先补齐 JD 硬技能缺口：LLM、Quantization、FlashAttention"],
  "warnings": []
}
```

### 枚举与语义

- `score.grade`：`pass`（≥80）/ `risk`（60–79）/ `fail`（<60）。
- `score.primaryReason`：`ats | keywords | experience | evidence | region | profile_fit | null`。
- `dimensions` **恒为 6 条、顺序固定**（`ats, keywords, experience, evidence, region, profile_fit`）。
  `applied=false` 表示该维度本次无法评估（例如没有 JD 时的 `keywords`、没有职级时的 `profile_fit`），
  此时 `weight=0`，**其余维度的 weight 已重新归一化**（互相相加等于 1）。
- `matchKind`：`exact`（字面命中）/ `version`（带版本号，如 `Python 3.11` 命中 `Python`）/
  `alias`（同义词组命中，如 `K8s` 命中 `Kubernetes`）/ `none`。
- `keywords.hard` 放硬技能（技术 / 工具 / 方法 / 领域，含 `must_have` 与 `nice_to_have`），
  `soft` 放软技能。**分数只用 `hard` 计算**：软技能只展示，不参与关键词维度，
  否则「沟通能力」会把技术覆盖率稀释。
- `jdKeywords` 的抽取是确定性的三段：词表扫描 → 需求句式捕获（`experience with X` /
  `熟悉 Y`）→ **词频兜底**。当词表 + 句式只得到 < 10 个硬关键词时（营销 / 运营 / 财务 / HR
  等非技术 JD 常见），从 JD 每行按重复度抽取 2–3 词短语与高频实词（过滤停用词、职级词与
  已有词条片段，归入 `domain`）；技术 JD 通常不触发，关键词规模不变。词频兜底目前只处理
  拉丁字母词，中文仍依赖词表与需求句式。
- `A/B Testing` 这类带斜杠的词条只保留完整词条，不再产出 `B testing` 碎片。
- `format.checks[].status`：`pass | warn | fail`。**没有真实文件可解析时必须降级**：
  对应检查项置 `warn`，并在 `warnings` 里写一句人话（不要假装通过）。
- `impact.issues[].kind`：`weak_opener | no_metric | vague | too_long | repeated_verb`。
- `warnings`：字符串数组，可为空。前端有内容时在左栏底部显示为浅色提示条。

### 错误码

| 状态 | 场景 |
| --- | --- |
| `400` | `resumeId` 非法；既无 `jobId` 又无 `targetPosition`；`jobId` 非法 |
| `401` | 未登录 |
| `404` | 简历不存在 / 岗位不存在或已下架 |
| `409` | 简历未解析完成或求职画像未确认（沿用 `requireConfirmedResume` 文案） |
| `500` | 引擎异常（不应发生；日志里带 `ats-diagnose` 前缀） |

---

## 2. `POST /api/ai/optimize` — 生成（在原接口上扩展，不破坏旧字段）

原有请求字段不变。**新增可选字段**：

| 字段 | 说明 |
| --- | --- |
| `focusKeywords` | `string[]`，用户在诊断里点选的「优先覆盖关键词」，会作为硬约束写进提示词 |

响应在原字段基础上**新增**（旧字段一个都不删）：

```json
{
  "optimized_content": "…",
  "resume_data": { "…": "…" },
  "change_items": [
    {
      "id": "change-1",
      "section": "experience",
      "title": "把培训职责改写成可验证的工程结果",
      "before": "Responsible for training NLP models on research datasets.",
      "after": "Trained 7B LLM with LoRA and DeepSpeed on NYU cluster, cutting VRAM footprint by 34%.",
      "rationale": "对齐 JD 的 LLM / LoRA / DeepSpeed 要求，并用原简历已有的 34% 显存数据",
      "evidence": "reduced VRAM footprint by 34%",
      "jd_keywords": ["LLM", "LoRA", "DeepSpeed"],
      "status": "pending"
    }
  ],
  "diagnosis": {
    "before": { "…": "与第 1 节 200 响应同构，去掉 target/resume/warnings" },
    "after": { "…": "同上" }
  },
  "verification": {
    "flaggedCount": 1,
    "flagged": [
      {
        "changeId": "change-2",
        "kind": "new_number",
        "detail": "“提升 42%” 在原简历里找不到出处，默认不勾选"
      }
    ],
    "engineVersion": "1.0"
  }
}
```

- `change_items[].evidence`：原简历里逐字可查的支撑片段；**为空字符串表示模型没给依据**。
- `change_items[].jd_keywords`：这条改动对齐的 JD 关键词（可空数组）。字段名是 snake_case，
  与 `before` / `after` / `rationale` 保持一致。
- `verification.flagged[].kind`：
  - `new_number`：改写出原简历没有的数字；
  - `unsupported_skill`：改写出原简历没有依据的技能；
  - `empty_evidence`：没给依据，或给的依据在原简历里找不到原文；
  - `unsupported_fact`：改写给候选人加了原简历没有的**事实性身份信息**（签证 / 工作许可 / 绿卡 / 安全审查）。
    这类信息写错比写弱更严重，一律默认不勾选。
- 一条改动可能命中多条标记；前端显示条数时按 `changeId` 去重。
  被标记的条目 `status` 初始为 `pending`，**前端默认不勾选**（其余默认勾选）。
- 响应新增头 `x-ats-engine: 1.0`（便于实测区分引擎路径）。

---

## 3. `POST /api/ai/optimize/score` — 同口径重评（改造）

请求不变：`{ optimizationId }`。

> 前端调用时机：先 `PATCH` 保存当前采纳版，再调用本接口；保存成功会自动调用一次。
> 未保存时不要展示评分按钮——该接口读库里的 `reviewed_content`，否则算的是生成时
> 的全量版本，不是用户此刻逐条采纳后的版本。

- 记录里有引擎快照（`diagnosis` + `jd_keywords` 列，迁移 `0193`）→ **引擎重评，零积分**：
  返回体多一个 `engine: { name, version, mode: "engine" }`。
- 旧记录没有快照 → 回退原 LLM 评分，返回 `engine: { …, mode: "llm" }`。

`comparison` 形状与旧版**完全一致**（`optimization-score-contract`）：

```json
{
  "original": { "match_score": 68, "score_breakdown": { "ats": 96, "keywords": 52, "experience": 71, "evidence": 58, "region": 82, "profile_fit": 0 } },
  "optimized": { "match_score": 84, "score_breakdown": { "ats": 96, "keywords": 79, "experience": 76, "evidence": 74, "region": 82, "profile_fit": 0 } },
  "summary": "关键词覆盖从 8/14 提升到 11/14，量化要点从 4 条增加到 7 条。",
  "key_changes": ["补齐 LLM / LoRA / Quantization 三个 JD 硬技能"]
}
```

---

## 4. `POST /api/ai/optimize/export` — 导出（新增）

请求：

```json
{ "optimizationId": 88, "format": "docx", "resumeData": { "…": "可选，当前采纳版" }, "fileName": "Meridian-Research-Intern" }
```

- `resumeData` 存在就用它（前端当前采纳后的版本）；不存在则用 `optimizationId`
  对应的 `reviewed_content`（校验归属，`404` 表示不是本人的记录）。
- `format`：`docx`（真 OOXML，ATS 可解析）/ `md` / `txt`。
- 响应：`docx` → `application/vnd.openxmlformats-officedocument.wordprocessingml.document`；
  其余 → `text/plain; charset=utf-8` / `text/markdown; charset=utf-8`。
  都带 `Content-Disposition: attachment; filename*=UTF-8''<encoded>`。
- `docx` 用单栏、标准标题层级、纯文本段落（不塞文本框 / 表格 / 图片），
  保证 ATS 与自带 `docx-reader` 能还原全部段落。本仓 `mammoth@1.12` 与
  `@xmldom/xmldom@0.9` 不兼容，验收以 `docx-reader` 为准（见 MASTER-PLAN A5-3 备注）。
- 错误：`400` 参数非法或 `format` 不支持、`401`、`404`。

> PDF 不走服务端：前端用「单栏打印视图 + `window.print()`」导出真实文字 PDF
> （ATS 可读，不是截图）。

---

## 5. 前端需要新增的 `window.LXR` 方法

| 方法 | 对应接口 |
| --- | --- |
| `diagnoseAts(payload)` | `POST /api/ai/optimize/diagnose` |
| `exportOptimization(payload)` | `POST /api/ai/optimize/export`，返回 `Blob` + 文件名 |
| `saveOptimization(id, resumeData, changeItems)` | 已存在，签名不变 |
| `scoreOptimization(id)` | 已存在，签名不变 |
| `optimizeResume(payload, opts)` | 已存在，新增可选 `payload.focusKeywords` |
