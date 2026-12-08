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
├── deploy.config.template.json # 配置模板（带占位符）
├── scripts/
│   ├── publish-to-php.js       # 构建产物替换到目标仓库 + git 提交推送（冲突时暂停等人工处理）
│   └── deploy-to-test.js       # 构建产物打包上传到远程服务器并严格替换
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

之后在任意项目里直接用短命令，自动完成：拷贝两个脚本、生成 `deploy.config.json`、往 `package.json` 加 4 条命令、把配置加入 `.gitignore`、在 `README.md` 中补充发布部署说明（无 README 则新建，已有则追加；内容用 `<!-- deploy-kit:start/end -->` 标记，重复执行只更新这一节）。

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
| `--repo=` | 后端 git 仓库目录（相对配置文件） | `.` |
| `--target=` | 产物覆盖到仓库里的哪个目录 | `public` |
| `--tracked=` | git add 范围，相对 `repo` | `public` |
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
    "publish:php": "node scripts/publish-to-php.js",
    "deploy:test": "node scripts/deploy-to-test.js",
    "publish:all": "node scripts/publish-to-php.js && node scripts/deploy-to-test.js",
    "build:publish": "npm run build && node scripts/publish-to-php.js && node scripts/deploy-to-test.js"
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
npm run build:publish
```

依次会看到：

```
[publish] 已替换 ../server/public/assets
...
[publish] git push 成功
[publish] 发布完成
[deploy] 上传到 SERVER_IP:/tmp/deploy-xxx.tar.gz ...
[deploy] replaced: assets
...
[deploy] 远程部署完成
```

- 只打印 `[publish] 发布完成` 没看到 `[deploy]` → 检查 `package.json` 里是否漏了 `deploy-to-test.js`
- 停在 `>> 冲突已解决？按 Enter 继续` → 是 git 冲突，按下面「冲突处理」操作
- 报 `没有写权限` → 按提示在服务器上 `chown` / `chmod` 后重跑

### 只想跑其中一半

```bash
npm run publish:php   # 只做本地覆盖 + git 提交推送
npm run deploy:test   # 只打包上传到服务器
```

## 配置说明

所有路径都相对于**配置文件所在目录**，支持 `..`。

| 字段 | 说明 |
| --- | --- |
| `distDir` | 构建产物目录，默认 `dist` |
| `publish.repoDir` | 目标 git 仓库目录，默认 `.`（当前项目） |
| `publish.targetDir` | 产物替换目标目录 |
| `publish.trackedPath` | 提交范围，相对 `repoDir`，默认取 `targetDir` 相对路径 |
| `publish.commitMessage` | 提交信息模板，`{time}` 会替换为时间戳 |
| `publish.maxPushAttempts` | 推送失败自动重试次数，默认 5 |
| `remote.host/user/password` | SSH 连接信息；密码可用环境变量覆盖 |
| `remote.target` | 远端替换目标目录 |
| `remote.archiveDir` | 远端临时存放上传包的目录，默认 `/tmp` |
| `remote.dirMode/fileMode` | 复制后统一权限，设为空字符串可跳过 chmod |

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

## 发布逻辑（publish-to-php.js）

1. 读取 `distDir` 的顶层条目。
2. 逐条**严格替换**：先删除 `targetDir` 下的同名条目，再整目录复制。旧的带 hash 文件不会残留；`dist` 里没有的条目（如后端自带的编辑器目录）保持不动。
3. 在目标仓库 `git add -A -- trackedPath`，有变更则用模板信息提交；无变更跳过。
4. `git pull --rebase --autostash origin <当前分支>` 同步远端，再 `git push`；非快进失败会自动重试，最多 `maxPushAttempts` 次。

冲突处理：

- 脚本打印冲突文件后暂停，等待按键。
- 另开终端进入 `repoDir` 解决冲突并 `git add`（`trackedPath` 下的冲突脚本也会自动 add）。
- 回到脚本按 `Enter`：仍有未解决冲突会继续等待；干净后自动 `git rebase --continue` 并继续推送。
- 放弃：`Ctrl+C` 后执行 `git rebase --abort`。

启动前会校验：产物目录存在且非空、目标目录存在、目标是 git 仓库、没有未完成的 rebase/merge。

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

- `distDir` 必须是**完整**的站点产物目录；顶层的每个条目都会被整体替换，确认后端是否依赖其中某些非前端文件。
- 远端替换是「删掉再复制」，不保留旧文件；服务器上的历史版本需要靠备份或版本管理。
- 服务器密码写在配置里时务必让配置文件不入库；也可以只通过 `DEPLOY_PASS` 环境变量提供。
- Windows 下 `tar`、`ssh`、`scp` 需在 PATH 中（Win10 1809+ 默认自带）。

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
