# deploy-kit-cli

一套配置驱动的「构建产物发布 + 部署」命令行工具：把前端打包产物严格替换到后端仓库并推送 Git，再同步部署到远程服务器。

- npm 包名：`@wujiabao/deploy-kit-cli`
- 终端命令：`deploy-kit`
- 脚本只依赖 Node.js 内置模块；远程部署额外依赖系统的 `tar`、`ssh`、`scp`（Windows 10+ 自带 OpenSSH，macOS 自带，均无需额外安装）

## 安装

```bash
npm i -g @wujiabao/deploy-kit-cli
deploy-kit --v       # 查看版本（-v、--version 等价）
deploy-kit --help
```

## 快速开始

在目标项目根目录执行（自动完成：拷贝部署脚本、生成 `deploy.config.json`、往 `package.json` 加 4 条命令、把配置加入 `.gitignore`、追加 README 说明）：

```bash
cd D:\proj\app
deploy-kit --dist=dist --repo=../server --target=../server/public --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public
```

不想切目录可用 `--cwd=D:\proj\app` 指定项目根。未传的服务器参数会写成 `<...>` 占位符，之后手动补全即可。

直接执行 `deploy-kit`（不带任何参数）只会打印提示和帮助，不对当前目录做任何改动。

**记不住参数？**

```bash
deploy-kit --print            # 打印参数模板
deploy-kit --copy             # 复制参数模板到剪贴板
deploy-kit --install-completion  # 安装 Tab 补全（Windows: PowerShell，macOS: zsh）
```

## 参数说明

参数必须写成 `--key=value` 形式；用空格分隔（如 `--dist dist`）或只写 `--dist` 会直接报错退出，不会生成或修改任何文件。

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
| `--v` / `-v` / `--version` | 输出 CLI 版本 | - |
| `--print` | 只打印参数模板，不改动任何文件 | - |
| `--copy` | 把参数模板复制到剪贴板（Windows `clip` / macOS `pbcopy`） | - |
| `--install-completion` | 写入 Tab 补全（Windows 写 PowerShell `$PROFILE`，macOS 写 `~/.zshrc`） | - |
| `--help` | 显示帮助 | - |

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
| `publish.commitMessage` | 提交信息模板，`{time}` 会替换为当前时间 |
| `remote.host/user/password` | SSH 连接信息 |
| `remote.target` | 远端替换目标目录 |
| `remote.archiveDir` | 远端临时存放上传包的目录，默认 `/tmp` |
| `remote.dirMode` / `remote.fileMode` | 部署后统一设置的目录 / 文件权限，默认 `755` / `644`，置空则跳过 |

环境变量覆盖对应配置项（优先级高于配置文件）：

```bash
DEPLOY_HOST / DEPLOY_USER / DEPLOY_PASS / DEPLOY_PATH   # 覆盖 remote.host / user / password / target
DEPLOY_CONFIG                                          # 指定另一个配置文件路径，默认 ./deploy.config.json
```

> 安全提示：`deploy.config.json` 内含服务器密码，务必加入 `.gitignore` 不入库；也可只通过 `DEPLOY_PASS` 环境变量提供密码。

## 注意事项

- `distDir` 必须是**完整**的站点产物目录；顶层的每个条目都会被整体替换（先删后复制，不保留旧文件）。
- git 推送冲突时脚本会暂停等待人工解决冲突后按 Enter 继续。
- Windows 下 `tar`、`ssh`、`scp` 需在 PATH 中（Win10 1809+ 默认自带）。
- Windows 自带的是 bsdtar（`C:\Windows\System32\tar.exe`），不支持 GNU 专有参数 `--force-local`；脚本已按「先不带该参数打包，失败再用它重试」兼容 bsdtar 与 GNU tar 两种实现，无需手工处理。

## 常见问题

**每次打开终端都报 `...completion.ps1 项识别为 cmdlet、函数...`**

`$PROFILE` 里还留着 deploy-kit 搬家／重装前的旧路径（旧目录已不存在），PowerShell 每次启动都会去 dot-source 这个不存在的文件。修复：

```powershell
deploy-kit --install-completion
```

该命令会把 profile 里所有 deploy-kit 补全引用行去重后就地替换成一行**运行时定位**的加载器，不再写死绝对路径：

```powershell
. { $dkCmd = Get-Command deploy-kit -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($dkCmd) { $dkFile = Join-Path (Split-Path $dkCmd.Source) 'node_modules/@wujiabao/deploy-kit-cli/completion.ps1' }; if (-not $dkFile -or -not (Test-Path $dkFile)) { $dkFile = '<安装时的绝对路径>' }; if (Test-Path $dkFile) { . $dkFile }; Remove-Variable dkCmd, dkFile -ErrorAction SilentlyContinue }
```

它每次都按 `deploy-kit` 命令在 PATH 里的实际位置反推补全脚本，因此 CLI 搬家、`npm i -g` 重装、nvm 切换 node 版本（全局目录跟着变）都不会再失效；只有命令完全找不到时才回退到安装时记录的绝对路径，且找不到时静默跳过，不会报错。

**`tar: Option --force-local is not supported`**

旧版本（≤1.0.4）在 Windows 下无条件给 tar 加 `--force-local`，而 Windows 自带的 bsdtar 不认识该参数，打包阶段直接失败。1.0.5 起已改为失败回退，直接升级即可：

```bash
npm i -g @wujiabao/deploy-kit-cli@latest
```

## License

MIT
