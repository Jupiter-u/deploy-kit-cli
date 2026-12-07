# deploy-kit-cli

一套配置驱动的「构建产物发布 + 部署」命令行工具：把前端打包产物严格替换到后端仓库并推送 Git，再同步部署到远程服务器。

- npm 包名：`@wujiabao/deploy-kit-cli`
- 终端命令：`deploy-kit`
- 脚本只依赖 Node.js 内置模块；远程部署额外依赖系统的 `tar`、`ssh`、`scp`（Windows 10+ 自带 OpenSSH 即可）

## 安装

```bash
npm i -g @wujiabao/deploy-kit-cli
deploy-kit --help
```

## 快速开始

在目标项目根目录执行（自动完成：拷贝部署脚本、生成 `deploy.config.json`、往 `package.json` 加 4 条命令、把配置加入 `.gitignore`、追加 README 说明）：

```bash
cd D:\proj\app
deploy-kit --dist=dist --repo=../server --target=../server/public --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public
```

不想切目录可用 `--cwd=D:\proj\app` 指定项目根。未传的服务器参数会写成 `<...>` 占位符，之后手动补全即可。

**记不住参数？**

```bash
deploy-kit --print            # 打印参数模板
deploy-kit --copy             # 复制参数模板到剪贴板
deploy-kit --install-completion  # 安装 PowerShell Tab 补全
```

## 参数说明

| 参数 | 说明 | 默认值 |
| --- | --- | --- |
| `--cwd=` | 目标项目根目录 | 当前目录 |
| `--dist=` | 打包产物目录 | `dist` |
| `--repo=` | 后端 git 仓库目录（相对配置文件） | `.` |
| `--target=` | 产物覆盖到仓库里的哪个目录 | `public` |
| `--tracked=` | git add 范围，相对 `repo` | `public` |
| `--host=` / `--user=` / `--pass=` | SSH 连接信息 | 占位符 `<...>` |
| `--remote=` | 服务器上被覆盖的目录 | 占位符 `<...>` |
| `--force` | 覆盖已存在的配置和脚本 | 不覆盖 |

## 使用

接入完成后，在项目里执行：

```bash
npm run build:publish   # 构建 + 本地发布(git) + 远程部署，一次到位
npm run publish:php     # 只做本地覆盖 + git 提交推送
npm run deploy:test     # 只打包上传到服务器
```

成功标志：依次看到 `[publish] 发布完成` 和 `[deploy] 远程部署完成`。

## 配置说明

所有路径都相对于 `deploy.config.json` 所在目录，支持 `..`：

```json
{
  "distDir": "dist",
  "publish": {
    "repoDir": "../server",
    "targetDir": "../server/public",
    "trackedPath": "public"
  },
  "remote": {
    "host": "SERVER_IP",
    "user": "SSH_USER",
    "password": "SSH_PASS",
    "target": "/var/www/PROJECT/public"
  }
}
```

| 字段 | 说明 |
| --- | --- |
| `distDir` | 构建产物目录，默认 `dist` |
| `publish.repoDir` / `publish.targetDir` | 目标 git 仓库目录 / 产物替换目标目录 |
| `publish.trackedPath` | 提交范围，相对 `repoDir` |
| `publish.maxPushAttempts` | 推送失败自动重试次数，默认 5 |
| `remote.host/user/password` | SSH 连接信息 |
| `remote.target` | 远端替换目标目录 |
| `remote.archiveDir` | 远端临时存放上传包的目录，默认 `/tmp` |

环境变量覆盖（优先级高于配置文件）：

```bash
DEPLOY_HOST / DEPLOY_USER / DEPLOY_PASS / DEPLOY_PATH / DEPLOY_CONFIG
```

> 安全提示：`deploy.config.json` 内含服务器密码，务必加入 `.gitignore` 不入库；也可只通过 `DEPLOY_PASS` 环境变量提供密码。

## 注意事项

- `distDir` 必须是**完整**的站点产物目录；顶层的每个条目都会被整体替换（先删后复制，不保留旧文件）。
- git 推送冲突时脚本会暂停等待人工解决冲突后按 Enter 继续。
- Windows 下 `tar`、`ssh`、`scp` 需在 PATH 中（Win10 1809+ 默认自带）。

## License

MIT
