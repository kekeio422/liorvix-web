# liorvix-web 部署手册（nginx / systemd / Docker）

把 `liorvix-web/`（独立前端仓库）作为站点上线（示例域名 `app.liorvix.com`）：静态页面由
nginx 直出（或 `node server.mjs`），`/api`、`/auth/callback`、`/_next`、`/admin` 反代到
后端 Next（`liorvix.service`，默认 `:5000`）；`/login` 由本仓库的 `login.html` 直接提供。
架构背景与登录态分析见后端仓库 `docs/workspace-app-deploy.md`；上线逐项勾选见
[`CHECKLIST.md`](./CHECKLIST.md)。

**生产必须同域反代。** 工作台的 Supabase 会话存在
`localStorage['liorvix.auth.session.v1']`，按 origin 隔离；把静态站放 CDN/对象存储、
让浏览器跨域直连 API（`Access-Control-Allow-Origin`）会导致「登录了但工作台还是 401」。
同域时不需要 CORS，也不需要 token 交接。

## 0. 两个仓库，两条部署线

| 仓库 | 生产位置（本文约定） | 谁在跑 | 更新方式 |
| --- | --- | --- | --- |
| 后端（Next + `/api` + `/admin`） | `/opt/liorvix`（已经是 git 工作区） | `liorvix.service`，`:5000` | `sudo liorvix-deploy`（见 `docs/deployment.md`） |
| 前端（本仓库） | `/opt/liorvix-web` | nginx 直出，或 `liorvix-workspace.service`（`:5300`） | `git -C /opt/liorvix-web pull --ff-only`，无构建步骤 |

两条线互不覆盖：后端 `liorvix-deploy` 只在 `/opt/liorvix` 里 `git reset --hard` +
`pnpm build`；前端是另一个目录、另一个 git 仓库，由 nginx（或 systemd）读文件，不需要
`pnpm install`，也没有构建产物。

## 1. 产物清单

| 文件 | 用途 |
| --- | --- |
| [`nginx.conf`](./nginx.conf) | 站点 server 块：静态白名单 + `/api/`、`/auth/callback`、`/_next/`、`/admin/`、`/logo.svg`、`/favicon.ico` 反代；`/login` 直出 `login.html`；SSE、12m 上传、安全头、缓存、gzip、HTTPS 注释 |
| [`liorvix-workspace.service`](./liorvix-workspace.service) | systemd unit：`node server.mjs`，`Restart=always` + 加固 |
| [`production.env.example`](./production.env.example) | `/etc/liorvix/workspace.env` 模板（`API_ORIGIN`、`WORKSPACE_ALLOWED_ORIGINS`） |
| [`CHECKLIST.md`](./CHECKLIST.md) | 上线 / 验收 / 回滚逐项清单 |
| [`../Dockerfile`](../Dockerfile) | `node:22-alpine` 镜像，非 root、`EXPOSE 5300`、`HEALTHCHECK /` |
| [`../.dockerignore`](../.dockerignore) | 构建上下文排除 `.env` / `.git` / `tmp` / `deploy` |
| [`../server.mjs`](../server.mjs) | 被部署的服务本体（零依赖，Node ≥ 20） |

## 2. 先选形态（二选一）

| | A. 单进程 node + nginx 反代 | B. nginx 直出静态（nginx.conf 默认） |
| --- | --- | --- |
| 静态文件 | `node server.mjs`（5300）读 `liorvix-web`，自带白名单与缓存头 | nginx 直接读 `liorvix-web`，白名单写在 nginx 里 |
| nginx 需要 | `location /` 反代到 5300（配置见 `nginx.conf` 末尾注释） | 默认形态，不需要 5300 |
| systemd / Docker | 需要 | 不需要（只跑后端 Next） |
| 适用 | 想用一套 Node 逻辑兜住白名单、不依赖 nginx 细节 | 不想多一个 Node 进程，静态交给 nginx |

两种形态都是同域；`/api`、`/auth/callback`、`/_next/`、`/admin/` 反代到后端 Next，
`/login` 由本站提供。切换方式见 `nginx.conf` 文件末尾的「备选：交给 server.mjs」注释块。

> 端口口径：`nginx.conf` 的 upstream 默认是**生产 5000**；systemd unit 与
> `/etc/liorvix/workspace.env` 的 `API_ORIGIN` 也是 5000。本机拿 nginx 试配置时才改成
> 开发端口 5200，三处（nginx upstream、unit `API_ORIGIN`、env 文件）必须一致。

## 3. 前置

- Ubuntu 22.04+ / Debian 12+，有 `sudo`
- 域名 A/AAAA 记录指向本机
- 端口 80/443 可访问（证书签发要用 80）
- Node.js ≥ 20（建议 22 LTS）
- nginx ≥ 1.18（`http2 on;` 需要 ≥ 1.25.1；老版本见 `nginx.conf` 注释）
- 后端 Next 已在跑（`liorvix.service`，默认 `:5000`），否则 `/api`、`/admin` 会 502

## 4. 放置目录

前端是独立仓库，生产建议与后端并列放在 `/opt/liorvix-web`：

```bash
sudo mkdir -p /opt/liorvix-web
sudo chown "$USER" /opt/liorvix-web
git clone <前端仓库地址> /opt/liorvix-web
# 已有部署则只需：
# git -C /opt/liorvix-web pull --ff-only
sudo chown -R www-data:www-data /opt/liorvix-web
```

`liorvix-web` 零依赖，**不需要 `pnpm install`、没有构建步骤**。Docker 方式见 §10。

## 5. 环境变量（形态 A）

```bash
sudo install -d -m 0755 /etc/liorvix
sudo tee /etc/liorvix/workspace.env >/dev/null <<'EOF'
NODE_ENV=production
HOST=127.0.0.1
PORT=5300
# 生产 Next：5000（liorvix.service）；本地 dev 是 5200
API_ORIGIN=http://127.0.0.1:5000
WORKSPACE_ALLOWED_ORIGINS=https://app.liorvix.com
EOF
sudo chown root:root /etc/liorvix/workspace.env
sudo chmod 600 /etc/liorvix/workspace.env
```

- 该文件不会进 git（`.gitignore` 已忽略 `.env*`，且路径在 `/etc`）。
- `HOST` 保持 `127.0.0.1`：5300 只给 nginx 用。临时局域网调试才用 `0.0.0.0`。
- `WORKSPACE_ALLOWED_ORIGINS` 由**后端 Next 进程**读取（`admin-origin.ts`、
  `auth-return-to.ts`），所以它同时要出现在 `/opt/liorvix/.env.local` 或
  `liorvix.service` 的 `Environment=` 里；只写本文件不会生效。
- 邮件里的验证 / 重置链接 origin 由后端 `AUTH_SITE_URL` 决定，与本文件无关。

## 6. systemd 启动（形态 A）

```bash
sudo install -m 0644 /opt/liorvix-web/deploy/liorvix-workspace.service \
  /etc/systemd/system/liorvix-workspace.service
sudo systemctl daemon-reload
sudo systemctl enable --now liorvix-workspace.service
sudo systemctl status liorvix-workspace.service --no-pager
```

直连验证（绕开 nginx）：

```bash
curl -fsS -o /dev/null -w 'workspace %{http_code}\n' http://127.0.0.1:5300/
journalctl -u liorvix-workspace.service -n 30 --no-pager   # 起不来时看这里
```

起不来时手工跑一次，报错会直接打印：

```bash
cd /opt/liorvix-web
sudo -u www-data sh -c 'set -a; . /etc/liorvix/workspace.env; exec node server.mjs'
```

> 端口被占（`EADDRINUSE`）通常是 systemd、Docker 和手工进程同时在跑 5300，只留一个。

## 7. nginx 配置

```bash
sudo cp /opt/liorvix-web/deploy/nginx.conf \
  /etc/nginx/sites-available/liorvix-app.conf
sudo ln -sf /etc/nginx/sites-available/liorvix-app.conf \
  /etc/nginx/sites-enabled/liorvix-app.conf
sudo cp /etc/nginx/sites-available/liorvix-app.conf \
  /etc/nginx/sites-available/liorvix-app.conf.bak     # 回滚用
sudoedit /etc/nginx/sites-available/liorvix-app.conf  # server_name、root、上游
sudo nginx -t && sudo systemctl reload nginx
```

必须按环境改的三处：

1. `server_name app.liorvix.com;` → 实际域名
2. `root /opt/liorvix-web;` → 实际目录
3. `upstream liorvix_next { server 127.0.0.1:5000; }` → 后端 Next 的真实端口

证书（可选，签发后按 `nginx.conf` 里注释的 443 段放开）：

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d app.liorvix.com
sudo nginx -t && sudo systemctl reload nginx
```

> 形态 A（交给 5300）要按 `nginx.conf` 末尾注释：删掉 `root` 与静态白名单/兜底
> `location`，换成反代 `location /`；`/api`、`/auth/callback`、`/_next/`、`/admin/`
> 四段保持不变（登录页此时由 5300 直出）。

## 8. 验证（可整段复制）

```bash
APP=https://app.liorvix.com     # 生产域名；形态 A 未配 nginx 时可先用 http://127.0.0.1:5300
```

```bash
# 1) 静态首页 200
curl -fsS -o /dev/null -w 'GET / -> %{http_code}\n' "$APP/"

# 2) HTML 不缓存（no-store）
curl -fsSI "$APP/" | grep -qi '^cache-control: no-store' && echo 'html no-store ok'

# 3) assets 缓存 1h
curl -fsSI "$APP/assets/favicon.svg" | grep -qi '^cache-control: public, max-age=3600' \
  && echo 'assets max-age=3600 ok'

# 4) API 反代通（后端在跑才有 200；502 说明上游/端口没对上）
curl -fsS -o /dev/null -w 'GET /api/jobs?limit=1 -> %{http_code}\n' "$APP/api/jobs?limit=1"

# 5) 登录页 / 后台 / 后台品牌资源
curl -fsS -o /dev/null -w 'GET /login -> %{http_code}\n' "$APP/login"
curl -fsS -o /dev/null -w 'GET /admin -> %{http_code}\n' "$APP/admin"
curl -fsS -o /dev/null -w 'GET /logo.svg -> %{http_code}\n' "$APP/logo.svg"

# 6) 白名单外必须 404
curl -fsS -o /dev/null -w 'GET /server.mjs -> %{http_code}\n' "$APP/server.mjs"

# 7) 服务状态
systemctl is-active liorvix-workspace.service   # 形态 B 跳过
```

期望：`/`、`/api/jobs`、`/login`、`/admin`、`/logo.svg` 都是 200；`/server.mjs` 是 404；
两条 `grep` 都打印 ok；服务 `active`。逐项勾选与登录 / 邮件 / SSE 验收见
[`CHECKLIST.md`](./CHECKLIST.md)。

## 9. 更新与回滚

**更新**（前端没有构建步骤）：

```bash
git -C /opt/liorvix-web pull --ff-only
sudo chown -R www-data:www-data /opt/liorvix-web
sudo systemctl restart liorvix-workspace.service      # 形态 A 必须重启
sudo nginx -t && sudo systemctl reload nginx          # 只有 nginx.conf 改了才需要
```

静态文件原地替换，5300 对 html/js/css 发 `no-store`，用户刷新即生效，不存在
「旧 HTML 配新 JS」的缓存问题。

**回滚**（不动数据）：

```bash
# 1) 前端代码回到上一版（前端仓库独立，git checkout 即完成）
git -C /opt/liorvix-web checkout <上一个可用 sha>
sudo systemctl restart liorvix-workspace.service

# 2) nginx 配置回到上一版
sudo cp /etc/nginx/sites-available/liorvix-app.conf.bak \
        /etc/nginx/sites-available/liorvix-app.conf
sudo nginx -t && sudo systemctl reload nginx

# 3) 或直接摘掉站点（访问回落旧站 / 404）
sudo rm -f /etc/nginx/sites-enabled/liorvix-app.conf
sudo nginx -t && sudo systemctl reload nginx

# 4) 后端回滚走它自己的脚本（不要用前端目录的 git）
sudo liorvix-rollback --list
sudo liorvix-rollback <commit|tag>
```

回滚后确认后端仍正常：`curl -fsS -o /dev/null -w '%{http_code}\n' https://liorvix.com/`。

## 10. Docker（可选，与 systemd 二选一）

构建上下文是 `liorvix-web/` 本身（`Dockerfile` 就在里面）：

```bash
cd /opt/liorvix-web
docker build -t liorvix-workspace:local .
docker run -d --name liorvix-workspace \
  -p 127.0.0.1:5300:5300 \
  -e API_ORIGIN=http://host.docker.internal:5000 \
  --add-host=host.docker.internal:host-gateway \
  --restart unless-stopped \
  liorvix-workspace:local
curl -fsS -o /dev/null -w 'workspace %{http_code}\n' http://127.0.0.1:5300/
docker inspect --format '{{.State.Health.Status}}' liorvix-workspace   # healthy
```

- 容器里的 `127.0.0.1` 是容器自己，不能指向宿主上的 Next；Linux 用
  `--add-host=host.docker.internal:host-gateway`（上面已给），Next 也在 Docker 同一网络时
  直接写服务名，如 `-e API_ORIGIN=http://liorvix:5000`。
- 镜像以非 root 用户 `node` 运行，只读静态文件，不需要 volume。
- `-p 127.0.0.1:5300:5300` 表示只绑回环，对外仍由 nginx 负责。
- Docker 和 systemd 都占 5300，只能留一个。

## 11. 故障排查

| 现象 | 常见原因 | 处理 |
| --- | --- | --- |
| `/api` 返回 502 `api_unavailable` | `API_ORIGIN`/upstream 端口错，或后端没起 | `curl -sI http://127.0.0.1:5000/api/health`；对照 `systemctl status liorvix.service` |
| `/admin` 404（nginx 直出形态） | `nginx.conf` 是旧版，缺 `/admin` 反代段 | 用本目录当前版本，确认 `location ~ ^/admin(?:/\|$)` 存在 |
| 后台左上角没有 logo、Console 里 `/logo.svg` 404 | 缺 `/logo.svg`、`/favicon.ico` 反代 | 同上，确认两个精确匹配 `location =` 存在 |
| `/login` 白屏或样式丢失 | 静态白名单漏了 `login.html` / `assets/**`，或 `/login` 仍反代到后端 | 检查 `location = /login` 与白名单正则 |
| OAuth 回跳页白屏、Console 里 `/_next/*` 404 | 没反代 `/_next/` | 检查 `location ^~ /_next/` 是否被注释 |
| 面试回答最后一次性整段出现 | 中间层开了缓冲/压缩 | 确认 `/api/` 命中 `proxy_buffering off;`，且 `gzip_proxied off` |
| `502 upstream_timeout`（登录资源） | Next 无响应/很慢 | 看 Next 日志；这是 10s 空闲超时，不是总时长 |
| 5300 启动失败 `EADDRINUSE` | 多个进程抢端口 | `ss -ltnp '( sport = :5300 )'` 后只留一个 |
| 静态 403/404 | `root` 路径错，或访问白名单外文件 | 这是预期保护；检查 `root` 指向 `liorvix-web` 目录 |
| 登录成功后仍 401 | 登录页与工作台不同域 | 必须同域反代；见后端 `docs/workspace-app-deploy.md` §4 |
| nginx `unknown directive "http2"` | nginx < 1.25.1 | 改成 `listen 443 ssl http2;` |

上线前逐项勾选、验收与回滚步骤见 [`CHECKLIST.md`](./CHECKLIST.md)。
