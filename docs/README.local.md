# deploy-kit-cli

一套配置驱动的「构建产物发布 + 部署」命令行工具：把前端打包产物严格替换到后端仓库并推送 Git，再同步部署到远程服务器。

- npm 包名：`@wujiabao/deploy-kit-cli`
- 终端命令：`deploy-kit`

## 安装

```bash
npm i -g @wujiabao/deploy-kit-cli
deploy-kit --help
```

## 目录结构

```
deploy-kit-cli/
├── package.json                # npm 包配置（bin: deploy-kit）
├── bootstrap.js                # 一键接入脚本：自动生成配置、脚本、npm 命令、README 说明
├── completion.ps1              # PowerShell Tab 补全（Windows 可选）
├── completion.zsh              # zsh Tab 补全（macOS 可选）
├── deploy.config.template.json # 配置模板（带占位符）
├── scripts/
│   ├── publish-repo.js         # 源码仓库提交推送（add → commit → pull --rebase → push）
│   ├── publish-to-php.js       # 产物增量同步到目标仓库 + git 提交推送（冲突时暂停等人工处理）
│   ├── deploy-to-test.js       # 产物打包上传到远程服务器并替换
│   └── verify-release.js       # 发布后校验：产物一致性 + 仓库干净 + 可选比对线上 version.json
├── LICENSE
└── README.md
```

脚本只依赖 Node.js 内置模块；远程部署额外依赖系统的 `tar`、`ssh`、`scp`（Windows 10+ 自带 OpenSSH 即可）。

## 接入新项目

### 方式一：一键生成（推荐）

**首次一次性安装全局命令**：

```bash
npm i -g @wujiabao/deploy-kit-cli
```

本地开发这个包时，也可以在包目录执行 `npm link`。

之后在任意项目里直接用短命令，自动完成：拷贝 4 个脚本、生成 `deploy.config.json`、往 `package.json` 加 8 条命令、把配置加入 `.gitignore`、在 `README.md` 中补充发布部署说明（无 README 则新建，已有则追加；内容用 `<!-- deploy-kit:start/end -->` 标记，重复执行只更新这一节）。

```bash
cd D:\proj\app
deploy-kit --dist=dist --repo=../server --target=../server/public --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public
```

也可以不切目录，用 `--cwd` 指定目标项目：

```bash
deploy-kit --cwd=D:\proj\app --dist=dist --repo=../server --target=../server/public
```

不想装全局命令的话，也可以在 PowerShell 里加个别名（写进 `$PROFILE` 只需一次）：

```powershell
function deploy-kit { node D:\path\to\deploy-kit-cli\bootstrap.js @args }
```

卸载：`npm uninstall -g @wujiabao/deploy-kit-cli`。

#### 记不住参数？三种偷懒方式

**方式 A：Tab 补全**（输入 `deploy-kit` + Tab，直接补出参数模板）

```powershell
# 自动写入 $PROFILE（推荐，执行一次即可）
# 会向 powershell / pwsh 询问真实的 $PROFILE（Documents 被 OneDrive 接管也能定位），
# 写入的是一行“运行时按 deploy-kit 命令位置定位 completion.ps1”的加载器，
# 并且会把指向旧路径的历史行就地替换，不会出现“每次开终端都报错”
deploy-kit --install-completion

# 若提示找不到可写入的配置（如 Documents 被 OneDrive 接管/只读），手动执行：
$pkgDir = Get-ChildItem (npm root -g) -Directory -Filter '*deploy-kit*' | Select-Object -First 1
$completion = Join-Path $pkgDir.FullName 'completion.ps1'
New-Item -ItemType Directory -Force (Split-Path $completion) | Out-Null
Add-Content $PROFILE "if (Test-Path '$completion') { . '$completion' }"

# 只让当前窗口临时生效
$pkgDir = Get-ChildItem (npm root -g) -Directory -Filter '*deploy-kit*' | Select-Object -First 1
$completion = Join-Path $pkgDir.FullName 'completion.ps1'
. $completion
```

补全效果：

- 输入 `deploy-k` 按 Tab → 补全命令名 `deploy-kit`（不带 `.ps1/.cmd` 扩展名）
- 输入 `deploy-kit ` 按 Tab → 补出参数模板（只补参数，不会重复命令名）
  `--dist=dist --repo=../server --target=../server/public --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public`
- 已有参数时按 Tab → 只提示 `--xxx=` 选项；`--h` + Tab → `--host=`、`--help`

**方式 B：打印模板**（无需任何配置）

```bash
deploy-kit --print
# deploy-kit --dist=dist --repo=../server --target=../server/public --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public
```

**方式 C：复制模板到剪贴板**

```bash
deploy-kit --copy    # 直接 Ctrl+V 粘贴到终端改值
```

`deploy-kit --help` 可查看全部参数。

参数说明：

| 参数 | 说明 | 默认值 |
| --- | --- | --- |
| `--cwd=` | 目标项目根目录 | 当前目录 |
| `--dist=` | 打包产物目录 | `dist` |
| `--build=` | `release` 串联的构建脚本名（`npm run <build>`） | `build` |
| `--repo=` | 产物 git 仓库目录（相对配置文件） | `.` |
| `--target=` | 产物覆盖到仓库里的哪个目录 | `public` |
| `--tracked=` | git add 范围，相对 `repo` | `public` |
| `--source=` | 源码 git 仓库目录（相对配置文件） | `.` |
| `--source-paths=` | 源码提交范围，逗号分隔，相对 `source` | `.` |
| `--host=` / `--user=` / `--pass=` | SSH 连接信息 | 占位符 `<...>` |
| `--remote=` | 服务器上被覆盖的目录 | 占位符 `<...>` |
| `--force` | 覆盖已存在的配置和脚本 | 不覆盖 |

未传的服务器参数会写成 `<...>` 占位符，之后再手动补全；已存在的文件默认不覆盖，可加 `--force`。

### 方式二：手动拷贝

1. 把 `deploy.config.template.json` 拷到项目根目录，重命名为 `deploy.config.json`，填好模板里的占位符（字段含义见「配置说明」）。
2. 把 `scripts/publish-to-php.js`、`scripts/deploy-to-test.js` 拷到项目的 `scripts/` 目录。
3. 在 `package.json` 增加命令：

```json
{
  "scripts": {
    "publish:repo": "node scripts/publish-repo.js",
    "publish:php": "node scripts/publish-to-php.js",
    "deploy:test": "node scripts/deploy-to-test.js",
    "publish:all": "node scripts/publish-to-php.js && node scripts/deploy-to-test.js",
    "build:publish": "npm run build && node scripts/publish-to-php.js && node scripts/deploy-to-test.js",
    "release": "node scripts/publish-repo.js && npm run build && node scripts/publish-to-php.js && node scripts/deploy-to-test.js",
    "verify": "node scripts/verify-release.js",
    "verify:remote": "node scripts/verify-release.js --remote"
  }
}
```

4. 把配置文件加入 `.gitignore`（内含服务器密码）：

```
deploy.config.json
```

### 完整示例（照着改就行）

假设新项目前端在 `D:\proj\app`，后端仓库在 `D:\proj\server`，测试服务器上要覆盖 `/var/www/xxx/public`。

拷完后项目结构：

```
D:\proj\app\
├── deploy.config.json          # 从模板拷入并填写
├── package.json                # 加 4 条 npm 命令
├── dist\                       # 你的打包产物
└── scripts\
    ├── publish-to-php.js
    └── deploy-to-test.js
```

`deploy.config.json` 里**只需要改下面 4 组值**，其余保持默认：

| 要改的值 | 示例 | 含义 |
| --- | --- | --- |
| `distDir` | `"dist"` | 打包产物目录名（也可能是 `build`、`out`，按项目实际填） |
| `publish.repoDir` + `publish.targetDir` | `"../server"` + `"../server/public"` | 后端 git 仓库位置、产物覆盖到哪个目录 |
| `remote.host` / `remote.user` / `remote.password` | `"SERVER_IP"` / `"SSH_USER"` / `"SSH_PASS"` | 测试服务器账号 |
| `remote.target` | `"/var/www/xxx/public"` | 服务器上被覆盖的目录 |

> 路径都相对 `deploy.config.json` 所在目录，`../server` 就是“上一级目录下的 server”。

填完的 `deploy.config.json` 示例：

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
    "target": "/var/www/xxx/public"
  }
}
```

### 运行与判断成功

```bash
cd D:\proj\app
npm run release        # 完整发布
npm run verify         # 可选：--remote 还会比对线上 version.json
```

依次会看到：

```
[repo] 已提交 N 个文件变更
[repo] git push 成功
[repo] 源码仓库发布完成
[publish] 同步完成：新增 a、更新 b、删除 c
[publish] git push 成功
[publish] 发布完成
[deploy] 上传到 SERVER_IP:/tmp/deploy-xxx.tar.gz ...
[deploy] replaced: assets
...
[deploy] 远程部署完成
[verify] 校验通过 ✔
```

- 只打印 `[repo]` 没看到 `[publish]` → `package.json` 里的 `release` 链断了，检查是否漏了脚本
- 只打印 `[publish] 发布完成` 没看到 `[deploy]` → 检查 `package.json` 里是否漏了 `deploy-to-test.js`
- 停在 `>> 冲突已解决？按 Enter 继续` → 是 git 冲突，按下面「冲突处理」操作
- 报 `没有写权限` → 按提示在服务器上 `chown` / `chmod` 后重跑

### 只想跑其中一半

```bash
npm run publish:repo  # 只提交推送源码仓库
npm run publish:php   # 只做产物同步 + git 提交推送
npm run deploy:test   # 只打包上传到服务器
npm run verify        # 只做发布后校验
```

## 配置说明

所有路径都相对于**配置文件所在目录**，支持 `..`。

| 字段 | 说明 |
| --- | --- |
| `distDir` | 构建产物目录，默认 `dist` |
| `source.repoDir` | 源码 git 仓库目录，默认 `.`（当前项目） |
| `source.paths` | 源码提交范围（数组），相对 `repoDir`，默认 `["."]` |
| `source.commitMessage` | 源码提交信息模板，`{time}` 会替换为时间戳 |
| `source.maxPushAttempts` | 源码推送重试次数，默认 5 |
| `publish.repoDir` | 产物 git 仓库目录，默认 `.`（当前项目） |
| `publish.targetDir` | 产物替换目标目录 |
| `publish.trackedPath` | 提交范围，相对 `repoDir`，默认取 `targetDir` 相对路径 |
| `publish.commitMessage` | 提交信息模板，`{time}` 会替换为时间戳 |
| `publish.maxPushAttempts` | 推送失败自动重试次数，默认 5 |
| `remote.host/user/password` | SSH 连接信息；密码可用环境变量覆盖 |
| `remote.target` | 远端替换目标目录 |
| `remote.archiveDir` | 远端临时存放上传包的目录，默认 `/tmp` |
| `remote.dirMode/fileMode` | 复制后统一权限，设为空字符串可跳过 chmod |

`source` 段可整段省略，等价于「源码仓库 = 配置文件所在目录，提交范围 `.`」。

只想做本地发布时删掉 `remote` 段并去掉 npm 脚本里的 `deploy:test`；只想远程部署则删掉 `publish` 段。

环境变量覆盖（优先级高于配置文件）：

```
DEPLOY_HOST / DEPLOY_USER / DEPLOY_PASS / DEPLOY_PATH / DEPLOY_CONFIG
```

`DEPLOY_CONFIG` 可指定其他配置文件路径，便于区分测试/生产环境：

```bash
DEPLOY_CONFIG=deploy.prod.json node scripts/deploy-to-test.js
```

配置里出现 `<...>` 占位符说明模板还没填，脚本会按实际值报错（找不到目录或连不上服务器），按提示补全即可。

## 源码发布逻辑（publish-repo.js）

1. 校验仓库状态，处于 rebase / merge 中直接中止。
2. `git add -A -- source.paths`（默认 `.`），无暂存变更则跳过提交。
3. 有变更才提交，信息模板 `source.commitMessage`，`{time}` 替换为时间戳。
4. `git pull --rebase --autostash origin <当前分支>` → `git push`，失败自动重试；冲突暂停等人工处理。
5. 没有新提交但本地有未推送的历史提交时，仍会执行推送。

支持 `-m "说明"` 自定义提交信息（自动追加时间戳）、`--allow-empty`（无变更也推送）、`--dry-run`（只看会提交什么）。

## 发布逻辑（publish-to-php.js）

1. 扫描 `distDir` 全部文件，按「目标缺失 / 大小不同 / 大小相同但内容不同」判定需要拷贝的集合（带 hash 的产物同名即同内容；`index.html`、`version.json` 这类不带 hash 的靠分块内容比对兜住，避免漏同步）。
2. **只删「本次产物里已不存在」的旧文件**（旧 hash 的 js/css），`distDir` 里没有的顶层条目（如后端自带的编辑器目录）保持不动；删除后产生的空目录一并清理。
3. 在目标仓库 `git add -A -- trackedPath`，有变更则用模板信息提交；无变更跳过。
4. `git pull --rebase --autostash origin <当前分支>` 同步远端，再 `git push`；非快进失败会自动重试，最多 `maxPushAttempts` 次。

> 相比「整目录先删后拷」，增量同步一次发布通常只动几个文件，既快也不会触发 IDE / 沙箱的批量删除保护。需要旧行为加 `--full`，只覆盖不删加 `--no-delete`，只比大小（快但可能漏同步）加 `--fast`，只看差异加 `--dry-run`。

冲突处理：

- 脚本打印冲突文件后暂停，等待按键。
- 另开终端进入 `repoDir` 解决冲突并 `git add`（`trackedPath` 下的冲突脚本也会自动 add）。
- 回到脚本按 `Enter`：仍有未解决冲突会继续等待；干净后自动 `git rebase --continue` 并继续推送。
- 放弃：`Ctrl+C` 后执行 `git rebase --abort`。

启动前会校验：产物目录存在且非空、目标目录存在、目标是 git 仓库、没有未完成的 rebase/merge。

## 发布校验（verify-release.js）

逐项输出 `[OK]` / `[FAIL]`：

1. `distDir` 存在且非空。
2. `targetDir` 与 `distDir` 在**本次产物覆盖到的顶层条目**内文件集合与大小完全一致（缺文件 / 多文件 / 大小不符都会列出）。
3. 源码仓库与产物仓库工作区干净、无未推送提交。
4. 加 `--remote` 时，读取服务器上 `remote.target/version.json` 与本地 `distDir/version.json` 比对，判断部署是否真的生效。

退出码：通过 0，有问题 1。

## 部署逻辑（deploy-to-test.js）

1. 本地把 `distDir` 打包成 `tar.gz`。
2. `scp` 上传到远端 `archiveDir`。
3. 远端解包到临时目录，按顶层条目逐个 `rm -rf` 目标同名条目后 `cp -a` 覆盖，再按配置统一权限。
4. 临时目录与上传包通过 `trap` 自动清理。

密码传递：OpenSSH 不支持命令行传密码，脚本用 `SSH_ASKPASS_REQUIRE=force` + 临时 askpass 助手从环境变量取密码，脚本结束即删除临时文件（Windows 生成 `.cmd`，POSIX 生成 `.sh`）。

权限不足时脚本会直接给出修复命令：

```bash
sudo chown -R <user>:<user> <target>
sudo chmod -R u+rwX <target>
```

修复后重新执行 `npm run deploy:test`。

## 注意事项

- `distDir` 必须是**完整**的站点产物目录；顶层每个条目都参与同步，`distDir` 里没有的顶层条目保持不动。
- 产物同步是增量的：只拷变化文件、只删过期文件，不会每次白删几百个未变文件；需要整目录替换时加 `--full`。
- 远端替换仍是「删掉再复制」，不保留旧文件；服务器上的历史版本需要靠备份或版本管理。
- 服务器密码写在配置里时务必让配置文件不入库；也可以只通过 `DEPLOY_PASS` 环境变量提供。
- Windows 下 `tar`、`ssh`、`scp` 需在 PATH 中（Win10 1809+ 默认自带）。
- 在 Git Bash 里执行 `deploy-kit` 时，`--remote=/var/www/...` 会被 MSYS 当成路径转成 `D:/.../var/www/...`；加 `MSYS_NO_PATHCONV=1` 前缀或改用 PowerShell / cmd 执行即可。

## 常见问题

**每次开新终端都报 `...completion.ps1 项识别为 cmdlet、函数...`**

`$PROFILE` 里留的是 deploy-kit 搬家／重装前的旧路径，那个文件已经不存在，PowerShell 每次启动都会去 dot-source 它。重新执行一次即可自愈——它会把旧行就地替换成「运行时按 `deploy-kit` 命令位置定位 `completion.ps1`」的加载器，之后 CLI 搬家、重装、换 node 版本都不会再失效：

```powershell
deploy-kit --install-completion
```

**`tar: Option --force-local is not supported`**

≤1.0.4 在 Windows 下无条件给 tar 加了 GNU 专有参数 `--force-local`，Windows 自带的 bsdtar 不认识，打包阶段直接失败。1.0.5 起改为「先不带该参数打包，失败再带它重试」，同时兼容 bsdtar 与 GNU tar。升级：

```bash
npm i -g @wujiabao/deploy-kit-cli@latest
```
