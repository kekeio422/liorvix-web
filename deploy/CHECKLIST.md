# 上线检查清单（liorvix-web + 后端）

按顺序勾，任一项不过就停在上一步。命令都在服务器上执行；`APP` 换成生产域名。

```bash
APP=https://app.liorvix.com
```

## 0. 一页流程

| 阶段 | 动作 | 不过怎么办 |
| --- | --- | --- |
| T-1 天 | 配置（§1）、证书、DNS、迁移 | 缺一项就不上线 |
| 当天 | 后端发布（§2.1）→ 前端发布（§2.2）→ nginx（§2.3） | 回滚对应那条线 |
| 当天 | 验收（§3）全绿 | 见 §4 回滚 |
| 观察 | 1 小时内看后端/nginx 日志 | 有 5xx / 未捕获异常就回滚 |

## 1. 上线前配置（缺一项都会在验收时炸）

- [ ] **后端**（`/opt/liorvix/.env.local` 或 `liorvix.service` 的 `Environment=`）：
  - [ ] `AUTH_SITE_URL=https://app.liorvix.com`（邮件验证 / 重置链接的 origin；不写会落到旧域）
  - [ ] `NEXT_PUBLIC_SITE_URL=https://app.liorvix.com`
  - [ ] `WORKSPACE_ALLOWED_ORIGINS=https://app.liorvix.com`（`admin-origin.ts` / `auth-return-to.ts` 读它）
  - [ ] `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` 指向生产库
- [ ] **Supabase Auth**（自托管 `deploy/supabase/.env` 或云控制台）：
  - [ ] `SITE_URL=https://app.liorvix.com`
  - [ ] `URI_ALLOW_LIST` 含 `https://app.liorvix.com/*`
- [ ] **邮件模板**里的链接用 `{{ .SiteURL }}` / `{{ .RedirectTo }}`，不写死旧域名
- [ ] **数据库迁移**：后端发布不跑迁移，单独执行并留日志
      `cd /opt/liorvix && pnpm db:migrate:admin --dry-run` → 去掉 `--dry-run` 执行
- [ ] **DNS**：`app.liorvix.com` A/AAAA 指向本机；80/443 可达
- [ ] **证书**：`sudo certbot --nginx -d app.liorvix.com`，`nginx -t` 通过
- [ ] **前端目录**：`git -C /opt/liorvix-web rev-parse HEAD` 记录本次上线的 sha
- [ ] **后端版本**：`git -C /opt/liorvix rev-parse HEAD` 记录本次上线的 sha
- [ ] **nginx 备份**：`sudo cp /etc/nginx/sites-available/liorvix-app.conf{,.bak}`

## 2. 发布

### 2.1 后端（Next + `/api` + `/admin`）

```bash
sudo liorvix-deploy <commit|tag>     # 构建 + 重启 + 自带冒烟，失败自动回滚
sudo liorvix-rollback --list         # 失败时看有哪些快照
```

- [ ] 脚本退出码 0，日志里 smoke 全绿（health / login_form / admin / analytics_unauth）
- [ ] `systemctl is-active liorvix.service` = active

### 2.2 前端（静态 + 可选 5300）

```bash
git -C /opt/liorvix-web pull --ff-only
sudo chown -R www-data:www-data /opt/liorvix-web
# 形态 A（systemd 托管 5300）：
sudo systemctl restart liorvix-workspace.service
```

- [ ] 前端没有构建步骤，更新后不需要 `pnpm install`
- [ ] 形态 A：`curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5300/` → 200

### 2.3 nginx（只改配置时）

```bash
sudo cp /opt/liorvix-web/deploy/nginx.conf /etc/nginx/sites-available/liorvix-app.conf
sudoedit /etc/nginx/sites-available/liorvix-app.conf   # server_name、root、upstream
sudo nginx -t && sudo systemctl reload nginx
```

- [ ] `root` 指向 `/opt/liorvix-web`，`upstream` 指向后端真实端口（生产 5000）
- [ ] 配置里有 `/admin`、`/logo.svg`、`/favicon.ico` 反代段（旧版没有）

## 3. 验收（逐条贴结果）

```bash
# 静态与缓存
curl -fsS -o /dev/null -w '/ -> %{http_code}\n' "$APP/"
curl -fsSI "$APP/" | grep -qi '^cache-control: no-store' && echo 'html no-store ok'
curl -fsSI "$APP/assets/favicon.svg" | grep -qi 'public, max-age=3600' && echo 'assets cache ok'

# 白名单：站外文件必须 404
for p in server.mjs package.json docs/ deploy/nginx.conf; do
  printf '%s -> ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "$APP/$p"
done

# API / 后台 / 登录
curl -fsS -o /dev/null -w '/api/jobs?limit=1 -> %{http_code}\n' "$APP/api/jobs?limit=1"
curl -fsS -o /dev/null -w '/api/auth/config -> %{http_code}\n' "$APP/api/auth/config"
curl -fsS -o /dev/null -w '/login -> %{http_code}\n' "$APP/login"
curl -fsS -o /dev/null -w '/admin -> %{http_code}\n' "$APP/admin"
curl -fsS -o /dev/null -w '/logo.svg -> %{http_code}\n' "$APP/logo.svg"
```

| 验收项 | 期望 |
| --- | --- |
| `/`、`/app`、`/about` | 200；`/about` 302 到 `/#about-us` |
| `/login` | 200，`login.html` 的样式与 ALTCHA 组件都加载（不是裸 HTML） |
| `/admin` | 200 或 307 到后台登录；后台左上角有 logo |
| `/api/health`、`/api/jobs?limit=1` | 200 |
| `/api/admin/*` 未登录 | 401（不是 200，也不是 500） |
| 白名单外文件 | 404 |
| HTML 响应头 | `Cache-Control: no-store`；assets 为 `public, max-age=3600` |
| `/_next/*` | 回跳页 / 后台的 JS/CSS 200，没有 404 |
| 注册 → 收信 → 点链接 | 链接域名是 `https://app.liorvix.com`，回跳后落在 `/login?verify=1` 或 `/auth/callback`，不是旧域 |
| 登录后刷新 | 仍是登录态（同域 localStorage），不跳登录 |
| 岗位板 → 详情 → 收藏 | 数据来自生产接口，没有前端假数据兜底 |
| AI 选岗 / 面试 | 文字逐字出现（SSE 未被缓冲）；超时/断流表现为可读错误，不是空白 |
| 移动端 390×844 | 无横向溢出（岗位板、登录、后台至少要过一遍） |
| 日志 | `journalctl -u liorvix.service -n 100`、`tail /var/log/nginx/liorvix-app.error.log` 无未捕获异常 / 5xx 尖峰 |

> 生产环境匿名读接口按 `NODE_ENV=production` 应返回 401；如果 `preflight.mjs` 报 WARN
> 说明你在开发模式，别拿它当生产结论。

## 4. 回滚

按“先止血、再定位”的顺序，每一步都是独立可用的：

```bash
# 1) 前端代码回上一版（秒级，无构建）
git -C /opt/liorvix-web checkout <上一个可用 sha>
sudo systemctl restart liorvix-workspace.service     # 形态 A

# 2) nginx 回上一版
sudo cp /etc/nginx/sites-available/liorvix-app.conf.bak \
        /etc/nginx/sites-available/liorvix-app.conf
sudo nginx -t && sudo systemctl reload nginx

# 3) 后端回上一版（用它自己的快照，秒级）
sudo liorvix-rollback <commit|tag>

# 4) 整站摘除：新站下线、请求不再命中
sudo rm -f /etc/nginx/sites-enabled/liorvix-app.conf
sudo nginx -t && sudo systemctl reload nginx
```

回滚后复验：`$APP/` 与 `$APP/login`、`/api/health`，以及后端旧站 `https://liorvix.com/`。

**哪些不能靠回滚解决**：数据库迁移（回滚代码不回滚 schema，迁移必须前向兼容）、
Supabase Auth 的 `SITE_URL` / `URI_ALLOW_LIST`、已发出的验证邮件。这三类改错要单独修配置。

## 5. 已知风险 / 上线前要确认的遗留

1. **邮件链接 origin**：`AUTH_SITE_URL` 若仍指向旧域，注册 / 重置邮件会落旧站。上线前
   按 §1 改，并发一封测试邮件确认。
2. **`WORKSPACE_ALLOWED_ORIGINS` 只写前端 env 不生效**：它由后端 Next 读取，两处都要写。
3. **nginx 静态直出形态必须显式放行 `/admin`、`/logo.svg`、`/favicon.ico`**：旧版
   `nginx.conf` 没有，后台会 404 / 没 logo；本次已补，部署时用当前仓库版本。
4. **目录约定**：后端在 `/opt/liorvix`，前端在 `/opt/liorvix-web`，两条部署线互不覆盖。
5. **前端零构建**：没有 “构建失败” 这一步，发布风险集中在 nginx 配置和缓存头；改
   `server.mjs` 必须重启 5300。
6. **迁移与后端发布分离**：`liorvix-deploy` 只 build + 重启，迁移按 §1 单独执行；
   忘了这一步会在验收时表现为接口 500。
