# deploy-kit-cli

一套配置驱动的「源码提交 → 构建 → 产物发布 → 远程部署 → 发布校验」命令行工具：

- **源码仓库**：`git add` → commit → `pull --rebase` → push，冲突暂停等人工处理
- **产物仓库**：把打包产物**增量同步**进后端仓库（只拷变化的文件、只删过期文件）并推送
- **远程部署**：tar 打包 → scp 上传 → 服务器端替换目标目录
- **发布校验**：产物一致性、两个仓库是否干净、可选比对线上 `version.json`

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

在目标项目根目录执行（自动完成：拷贝 4 个部署脚本、生成 `deploy.config.json`、往 `package.json` 加 8 条命令、把配置加入 `.gitignore`、追加 README 说明）：

```bash
cd D:\proj\app
deploy-kit --dist=dist --repo=../server --target=../server/public --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public
```

`--source=` 是**源码仓库**目录（默认 `.`，即当前项目自己就是源码仓库）；源码在别的仓库时才需要写，例如 `--source=../web`。提交范围默认 `--source-paths=.`，可写成 `--source-paths=src,public,config`。
`--build=build` 指定 `release` 里串联的构建脚本名，项目用 `vite`、`build:prod` 时改这里。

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
| `--build=` | `release` 串联的构建脚本名（`npm run <build>`） | `build` |
| `--repo=` | 产物所在 git 仓库目录（相对配置文件） | `.` |
| `--target=` | 产物覆盖到仓库里的哪个目录 | `public` |
| `--tracked=` | git add 范围，相对 `repo` | `public` |
| `--source=` | 源码 git 仓库目录（相对配置文件） | `.` |
| `--source-paths=` | 源码提交范围，逗号分隔，相对 `source` | `.` |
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
npm run release         # 完整发布：源码推送 → 构建 → 产物发布 → 部署
npm run verify          # 发布后校验：产物一致性 + 仓库是否干净/已推送
npm run verify:remote   # 额外比对服务器上的 version.json 与本地是否一致
npm run build:publish   # 不动源码仓库：构建 + 产物发布 + 部署
npm run publish:repo    # 只提交推送源码仓库
npm run publish:php     # 只把产物同步到目标仓库并推送
npm run deploy:test     # 只打包上传到服务器
```

成功标志：依次看到 `[repo] 源码仓库发布完成`、`[publish] 发布完成`、`[deploy] 远程部署完成`，最后 `npm run verify` 输出 `校验通过 ✔`。
`verify` 的退出码可用于 CI：全部通过 0，有问题 1。

单个脚本支持这些参数：

```bash
node scripts/publish-repo.js -m "fix: 取号机下拉展示"   # 自定义提交信息（自动追加时间戳）
node scripts/publish-php.js --dry-run                  # 只列出将要新增/更新/删除的文件
node scripts/publish-php.js --no-delete                # 只覆盖，不删过期文件
node scripts/publish-php.js --fast                     # 只比大小不比内容（快，但同大小内容变更会漏）
node scripts/publish-php.js --full                     # 回到整目录先删后拷（大批量删除）
```

## 配置说明

所有路径都相对于 `deploy.config.json` 所在目录，支持 `..`：

```json
{
  "distDir": "dist",
  "source": {
    "repoDir": ".",
    "paths": ["."],
    "commitMessage": "chore: 更新源码 {time}"
  },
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
| `source.repoDir` / `source.paths` | 源码仓库目录（相对配置文件）/ 提交范围（相对 `repoDir`） |
| `source.commitMessage` | 源码提交信息模板，`{time}` 替换为当前时间 |
| `source.maxPushAttempts` | 源码推送失败重试次数，默认 5 |
| `publish.repoDir` / `publish.targetDir` | 产物 git 仓库目录 / 产物替换目标目录 |
| `publish.trackedPath` | 提交范围，相对 `repoDir` |
| `publish.maxPushAttempts` | 推送失败自动重试次数，默认 5 |
| `publish.commitMessage` | 提交信息模板，`{time}` 会替换为当前时间 |
| `remote.host/user/password` | SSH 连接信息 |
| `remote.target` | 远端替换目标目录 |
| `remote.archiveDir` | 远端临时存放上传包的目录，默认 `/tmp` |
| `remote.dirMode` / `remote.fileMode` | 部署后统一设置的目录 / 文件权限，默认 `755` / `644`，置空则跳过 |

`source` 段整体可省略，省略时等价于「源码仓库就是配置文件所在目录、提交范围 `.`」。

环境变量覆盖对应配置项（优先级高于配置文件）：

```bash
DEPLOY_HOST / DEPLOY_USER / DEPLOY_PASS / DEPLOY_PATH   # 覆盖 remote.host / user / password / target
DEPLOY_CONFIG                                          # 指定另一个配置文件路径，默认 ./deploy.config.json
```

> 安全提示：`deploy.config.json` 内含服务器密码，务必加入 `.gitignore` 不入库；也可只通过 `DEPLOY_PASS` 环境变量提供密码。

## 注意事项

- `distDir` 必须是**完整**的站点产物目录；顶层每个条目都会参与同步，`distDir` 里没有的顶层条目保持不动。
- **产物同步是增量的**：按「目标缺失 / 大小不同 / 大小相同但内容不同」判断是否拷贝，只删除「本次产物里已不存在」的旧文件。一次发布通常只动几个文件，不会像整目录替换那样白删几百个未变文件，也不会触发系统/IDE 的批量删除保护。
- 文件名带 hash 的产物同名即同内容；`index.html`、`version.json` 这类不带 hash 的文件靠**分块内容比对**兜住，不会出现「大小没变、内容变了」却漏同步的情况。追求速度可加 `--fast`（只比大小，有漏同步风险）。
- 需要旧行为（整目录先删后拷）时加 `--full`；只覆盖不删加 `--no-delete`（旧 hash 文件会堆积在仓库里）。
- git 推送冲突时脚本会暂停等待人工解决冲突后按 Enter 继续；源码仓库与产物仓库的处理方式一致。
- `release` 会在源码仓库执行 `git add -A`（范围由 `source.paths` 控制），提交前请确认没有不该提交的临时文件。
- Windows 下 `tar`、`ssh`、`scp` 需在 PATH 中（Win10 1809+ 默认自带）。
- Windows 自带的是 bsdtar（`C:\Windows\System32\tar.exe`），不支持 GNU 专有参数 `--force-local`；脚本已按「先不带该参数打包，失败再用它重试」兼容 bsdtar 与 GNU tar 两种实现，无需手工处理。

## 常见问题

**`--remote=/var/www/...` 写进配置后变成了 `D:/.../var/www/...`**

在 Git Bash 里执行时，MSYS 会把看起来像 Unix 绝对路径的**参数值**自动转成 Windows 路径。改用 PowerShell / cmd 执行，或加前缀：

```bash
MSYS_NO_PATHCONV=1 deploy-kit --remote=/var/www/PROJECT/public ...
```

bootstrap 检测到这种被转换过的 `--remote` 会打印 WARN 提示。

**发布很慢 / 提示批量删除被拦截**

默认是增量同步，只会拷贝变化的文件、删除本次产物里已不存在的旧文件；出现大批量删除说明用了 `--full`（整目录替换）。去掉它即可。只想覆盖不删时用 `--no-delete`。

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
