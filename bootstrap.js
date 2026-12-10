#!/usr/bin/env node
/* 一键接入：在目标项目里生成配置、脚本和 npm 命令
 * 用法（--cwd 指向目标项目根目录，默认为当前目录）:
 *   npm link                     # 首次在 deploy-kit 目录执行一次，注册全局命令
 *   deploy-kit --cwd=D:\proj\app --dist=dist --repo=../server --target=../server/public \
 *        --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public
 * 可选: --tracked=public --force（覆盖已存在的配置文件与脚本）
 * 不传服务器参数时，remote 段写占位符 <...>，之后手动补全即可
 */
const fs = require('fs')
const path = require('path')

const SOURCE_SCRIPTS = path.join(__dirname, 'scripts')
const SCRIPT_FILES = ['publish-to-php.js', 'deploy-to-test.js']
// 全局安装后 completion.ps1 在 <npm 全局目录>/node_modules/<包名>/ 下，用于运行时定位
const PKG = require(path.join(__dirname, 'package.json'))
const PKG_NAME = PKG.name

const NPM_SCRIPTS = {
  'publish:php': 'node scripts/publish-to-php.js',
  'deploy:test': 'node scripts/deploy-to-test.js',
  'publish:all': 'node scripts/publish-to-php.js && node scripts/deploy-to-test.js',
  'build:publish': 'npm run build && node scripts/publish-to-php.js && node scripts/deploy-to-test.js',
}

// 需要取值的参数：必须写成 --key=value，否则视为缺值直接报错
const VALUE_OPTIONS = ['cwd', 'dist', 'repo', 'target', 'tracked', 'host', 'user', 'pass', 'remote']

function parseArgs(argv) {
  const args = {}
  argv.forEach((item) => {
    // 短选项 -v 与长选项 --v / --version 等价
    if (item === '-v') {
      args.v = true
      return
    }
    if (!item.startsWith('--')) return
    const idx = item.indexOf('=')
    if (idx === -1) args[item.slice(2)] = true
    else args[item.slice(2, idx)] = item.slice(idx + 1)
  })
  return args
}

const args = parseArgs(process.argv.slice(2))

// --dist dist 这类空格写法会让 --dist 变成 true，进而生成 "distDir": true 的错误配置，
// 所以在动手写任何文件之前就报错退出
const missingValue = VALUE_OPTIONS.filter((name) => args[name] === true || args[name] === '')
if (missingValue.length > 0) {
  missingValue.forEach((name) => {
    console.error(`[bootstrap] [ERROR] --${name} 缺少值，请写成 --${name}=值（等号后紧跟值，不能留空格）`)
  })
  console.error('[bootstrap] 未做任何改动，执行 deploy-kit --help 查看可用参数')
  process.exit(1)
}

// 不带任何参数时只给提示，不在当前目录直接生成文件
if (process.argv.slice(2).length === 0) {
  console.log('[bootstrap] 没有收到任何参数，未做任何改动。请带上参数在目标项目根目录执行，例如 --cwd / --dist / --repo 等选项：')
  printUsage()
  process.exit(1)
}

const TARGET_ROOT = path.resolve(args.cwd || process.cwd())
const FORCE = args.force === true || args.force === 'true'

const log = (msg) => console.log(`[bootstrap] ${msg}`)
const warn = (msg) => console.log(`[bootstrap] [SKIP] ${msg}`)

function buildCommandTemplate() {
  const parts = ['deploy-kit']
  parts.push(`--dist=${args.dist || 'dist'}`)
  parts.push(`--repo=${args.repo || '../server'}`)
  parts.push(`--target=${args.target || '../server/public'}`)
  parts.push(`--host=${args.host || 'SERVER_IP'}`)
  parts.push(`--user=${args.user || 'SSH_USER'}`)
  parts.push(`--pass=${args.pass || 'SSH_PASS'}`)
  parts.push(`--remote=${args.remote || '/var/www/PROJECT/public'}`)
  return parts.join(' ')
}

function printTemplate() {
  console.log(buildCommandTemplate())
}

function printUsage() {
  console.log(`用法: deploy-kit [选项]
  --cwd=       目标项目根目录（默认当前目录）
  --dist=      打包产物目录（默认 dist）
  --repo=      后端 git 仓库目录（默认 .）
  --target=    产物覆盖到仓库里的目录（默认 public）
  --tracked=   git add 范围，相对 repo（默认 public）
  --host=      SSH 主机
  --user=      SSH 账号
  --pass=      SSH 密码
  --remote=    服务器上被覆盖的目录
  --force      覆盖已存在的配置和脚本
  --v          输出 CLI 版本（-v、--version 等价）
  --print      只打印可直接修改使用的完整命令模板
  --copy       把参数模板复制到剪贴板
  --install-completion  写入 Tab 补全（Windows: $PROFILE，macOS: ~/.zshrc）
  --help       显示本帮助

参数模板（复制后改值即可）:
  ${buildCommandTemplate()}`)
}

if (args.v === true || args.version === true) {
  console.log(PKG.version)
  process.exit(0)
}
if (args.help === true) {
  printUsage()
  process.exit(0)
}
if (args.print === true) {
  printTemplate()
  process.exit(0)
}
if (args['install-completion'] === true) {
  installCompletion()
  process.exit(0)
}
if (args.copy === true) {
  copyTemplate()
  process.exit(0)
}

// 找本机真实存在的 PowerShell 配置文件：先问 powershell / pwsh 要 $PROFILE，
// 这样 Documents 被 OneDrive 接管、路径被重定向时也能拿到正确位置；询问失败才回落到常见路径
function detectProfileFiles() {
  const os = require('os')
  const { spawnSync } = require('child_process')
  const files = []
  const add = (value) => {
    const file = (value || '').trim()
    if (!file) return
    if (!files.some((item) => item.toLowerCase() === file.toLowerCase())) files.push(file)
  }

  ;['powershell', 'pwsh'].forEach((exe) => {
    const r = spawnSync(exe, ['-NoProfile', '-Command', '$PROFILE'], { encoding: 'utf8' })
    if (r.status === 0) add((r.stdout || '').trim().split(/\r?\n/).pop())
  })

  const home = os.homedir()
  add(path.join(home, 'Documents', 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1'))
  add(path.join(home, 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1'))
  return files
}

// 一行式加载器：每次开终端都会用 Get-Command 找到 deploy-kit 命令的真实位置，
// 再拼出全局 node_modules 里的 completion.ps1——所以 CLI 搬家、换 node 版本（全局目录随之变化）、
// 重新 npm i -g 之后都不会失效；只有命令找不到时才回退到安装时记录的绝对路径
function buildCompletionLine() {
  const rel = `node_modules/${PKG_NAME}/completion.ps1`
  const fallback = path.join(__dirname, 'completion.ps1').replace(/'/g, "''")
  const body = [
    '$dkCmd = Get-Command deploy-kit -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1',
    `if ($dkCmd) { $dkFile = Join-Path (Split-Path $dkCmd.Source) '${rel}' }`,
    `if (-not $dkFile -or -not (Test-Path $dkFile)) { $dkFile = '${fallback}' }`,
    'if (Test-Path $dkFile) { . $dkFile }',
    'Remove-Variable dkCmd, dkFile -ErrorAction SilentlyContinue',
  ].join('; ')
  return `. { ${body} }`
}

function isCompletionLine(line) {
  return /deploy-kit/i.test(line) && /completion\.ps1/i.test(line)
}

function isZshCompletionLine(line) {
  return /deploy-kit/i.test(line) && /completion\.zsh/i.test(line)
}

// macOS 默认 shell 是 zsh：把 completion.zsh 的引用写进 ~/.zshrc（存在 ZDOTDIR 时以它为准）
// 与 PowerShell 版本一样，旧引用行会就地替换，避免重复 source 或指向已删除的旧路径
function installZshCompletion() {
  const os = require('os')
  const zshrc = path.join(process.env.ZDOTDIR || os.homedir(), '.zshrc')
  const completion = path.join(__dirname, 'completion.zsh')
  const line = `[ -f "${completion}" ] && . "${completion}"  # deploy-kit Tab 补全`

  if (!fs.existsSync(path.dirname(zshrc))) {
    console.log(`[bootstrap] 未找到 ${path.dirname(zshrc)}，请手动在 ~/.zshrc 里加一行：`)
    console.log(`  ${line}`)
    return
  }

  try {
    const content = fs.existsSync(zshrc) ? fs.readFileSync(zshrc, 'utf8') : ''
    const eol = content.includes('\r\n') ? '\r\n' : '\n'
    const lines = content.split(/\r?\n/)
    const hits = lines.filter(isZshCompletionLine)

    if (hits.length === 1 && hits[0].trim() === line) {
      log(`补全已是最新: ${zshrc}`)
      log('完成，重开终端后输入 deploy-kit 再按 Tab 即可补出参数模板')
      return
    }

    if (hits.length > 0) {
      let replaced = false
      const next = []
      lines.forEach((item) => {
        if (!isZshCompletionLine(item)) {
          next.push(item)
          return
        }
        if (replaced) return
        next.push(line)
        replaced = true
      })
      fs.writeFileSync(zshrc, next.join(eol), 'utf8')
      log(`补全路径已更新: ${zshrc}`)
    } else {
      const prefix = content === '' ? '' : content.endsWith('\n') ? content : `${content}${eol}`
      fs.writeFileSync(zshrc, `${prefix}${line}${eol}`, 'utf8')
      log(`已写入补全配置: ${zshrc}`)
    }
    log('完成，重开终端后输入 deploy-kit 再按 Tab 即可补出参数模板')
  } catch (err) {
    console.log(`[bootstrap] [WARN] 写入失败 ${zshrc}: ${err.code || err.message}`)
    console.log('请手动在 ~/.zshrc 里加一行：')
    console.log(`  ${line}`)
  }
}

// 把 completion.ps1 引用写进 PowerShell 的 $PROFILE，启用 Tab 补全
// 已有引用行（常见于 deploy-kit 搬家后指向旧路径）会就地更新，旧路径导致的每次启动报错同时被修掉
function installCompletion() {
  if (process.platform === 'darwin') {
    installZshCompletion()
    return
  }
  const line = buildCompletionLine()
  const targets = detectProfileFiles()

  const written = []
  const skipped = []
  targets.forEach((file) => {
    const dir = path.dirname(file)
    // 只写已存在的目录，避免在 OneDrive/只读目录上创建目录导致卡住
    if (!fs.existsSync(dir)) {
      skipped.push(file)
      return
    }
    try {
      const content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
      const eol = content.includes('\r\n') ? '\r\n' : '\n'
      const lines = content.split(/\r?\n/)
      const hits = lines.filter(isCompletionLine)

      if (hits.length > 0) {
        if (hits.length === 1 && hits[0].trim() === line) {
          log(`补全已是最新: ${file}`)
          written.push(file)
          return
        }
        let replaced = false
        const next = []
        lines.forEach((item) => {
          if (!isCompletionLine(item)) {
            next.push(item)
            return
          }
          if (replaced) return
          next.push(line)
          replaced = true
        })
        fs.writeFileSync(file, next.join(eol), 'utf8')
        log(`补全路径已更新: ${file}`)
        written.push(file)
        return
      }

      const prefix = content === '' ? '' : content.endsWith('\n') ? content : `${content}${eol}`
      fs.writeFileSync(file, `${prefix}# deploy-kit Tab 补全${eol}${line}${eol}`, 'utf8')
      log(`已写入补全配置: ${file}`)
      written.push(file)
    } catch (err) {
      console.log(`[bootstrap] [WARN] 写入失败 ${file}: ${err.code || err.message}`)
    }
  })

  if (written.length > 0) {
    log('完成，重开终端后输入 deploy-kit 再按 Tab 即可补出参数模板')
    return
  }

  console.log('')
  console.log('[bootstrap] 没有找到可写入的 PowerShell 配置，请在自己的终端里执行一次：')
  if (skipped.length > 0) {
    console.log(`  New-Item -ItemType Directory -Force "${path.dirname(skipped[0])}" | Out-Null`)
  }
  console.log(`  Add-Content $PROFILE '${line}'`)
  console.log('只在本窗口临时启用：')
  console.log(`  . ${path.join(__dirname, 'completion.ps1')}`)
}

// 把参数模板复制到剪贴板，粘贴后改值即可
function copyTemplate() {
  const { spawnSync } = require('child_process')
  const text = buildCommandTemplate()
  // Windows 用 clip，macOS 用 pbcopy
  const clip = process.platform === 'darwin' ? 'pbcopy' : 'clip'
  const r = spawnSync(clip, [], { input: text })
  if (r.status === 0) {
    log('参数模板已复制到剪贴板，粘贴后改值即可：')
    log(text)
    return
  }
  console.log(text)
}


function die(msg) {
  console.error(`[bootstrap] [ERROR] ${msg}`)
  process.exit(1)
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function writeIfNeeded(file, content, label) {
  if (fs.existsSync(file) && !FORCE) {
    warn(`${label} 已存在，未覆盖（需要覆盖请加 --force）: ${file}`)
    return false
  }
  ensureDir(path.dirname(file))
  fs.writeFileSync(file, content, 'utf8')
  log(`${label} 已生成: ${file}`)
  return true
}

function buildConfig() {
  const publish = {
    repoDir: args.repo || '.',
    targetDir: args.target || 'public',
    trackedPath: args.tracked || 'public',
    commitMessage: 'chore(public): 更新前端构建产物 {time}',
    maxPushAttempts: 5,
  }
  const remote = {
    host: args.host || '<测试服务器 IP>',
    user: args.user || '<SSH 账号>',
    password: args.pass || '<SSH 密码>',
    target: args.remote || '<服务器上被覆盖的目录，如 /var/www/xxx/public>',
    archiveDir: '/tmp',
    dirMode: '755',
    fileMode: '644',
  }
  return { distDir: args.dist || 'dist', publish, remote }
}

function copyScripts() {
  SCRIPT_FILES.forEach((name) => {
    const src = path.join(SOURCE_SCRIPTS, name)
    if (!fs.existsSync(src)) die(`缺少源文件: ${src}`)
    const dest = path.join(TARGET_ROOT, 'scripts', name)
    if (fs.existsSync(dest) && !FORCE) {
      warn(`脚本已存在，未覆盖: ${dest}`)
      return
    }
    ensureDir(path.dirname(dest))
    fs.copyFileSync(src, dest)
    log(`脚本已生成: ${dest}`)
  })
}

function patchPackageJson() {
  const file = path.join(TARGET_ROOT, 'package.json')
  if (!fs.existsSync(file)) die(`目标目录没有 package.json: ${TARGET_ROOT}`)

  let pkg
  try {
    pkg = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (err) {
    die(`package.json 解析失败: ${err.message}`)
  }

  pkg.scripts = pkg.scripts || {}
  const added = []
  const skipped = []
  Object.entries(NPM_SCRIPTS).forEach(([key, cmd]) => {
    if (pkg.scripts[key]) skipped.push(key)
    else {
      pkg.scripts[key] = cmd
      added.push(key)
    }
  })

  if (added.length > 0) {
    fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
    log(`package.json 已添加命令: ${added.join(', ')}`)
  }
  if (skipped.length > 0) warn(`package.json 中已存在同名命令，未改动: ${skipped.join(', ')}`)
}

function patchGitignore() {
  const file = path.join(TARGET_ROOT, '.gitignore')
  const entry = 'deploy.config.json'
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `${entry}\n`, 'utf8')
    log(`.gitignore 已创建并加入 ${entry}`)
    return
  }
  const content = fs.readFileSync(file, 'utf8')
  const exists = content.split(/\r?\n/).some((line) => line.trim() === entry)
  if (exists) return
  const next = content.endsWith('\n') || content === '' ? `${content}${entry}\n` : `${content}\n${entry}\n`
  fs.writeFileSync(file, next, 'utf8')
  log(`.gitignore 已加入 ${entry}`)
}

function buildReadmeSection(config) {
  const { distDir, publish, remote } = config
  const targetInRepo = path
    .relative(path.resolve(TARGET_ROOT, publish.repoDir), path.resolve(TARGET_ROOT, publish.targetDir))
    .replace(/\\/g, '/')
  const tracked = publish.trackedPath || targetInRepo

  return `<!-- deploy-kit:start -->
## 构建产物发布与部署

> 本节由 deploy-kit 自动生成，重新执行 bootstrap 会覆盖，请勿在本节内手写改动。

### 命令

| 命令 | 说明 |
| --- | --- |
| \`npm run build:publish\` | 打包 + 发布到目标仓库并推送 + 部署测试环境（日常发布用这个） |
| \`npm run publish:all\` | 不打包，发布 + 部署 |
| \`npm run publish:php\` | 不打包，仅把 \`${distDir}\` 覆盖到 \`${publish.repoDir}/${targetInRepo}\` 并 git 提交推送 |
| \`npm run deploy:test\` | 不打包，仅把 \`${distDir}\` 覆盖到远程 \`${remote.target}\` |

### 发布流程（publish-to-php.js）

1. 读取 \`${distDir}\` 的顶层条目。
2. 严格替换：\`${publish.targetDir}\` 下同名条目先删除再整目录复制，旧 hash 文件不会残留；\`${distDir}\` 里没有的条目保持不动。
3. 在 \`${publish.repoDir}\` 仓库执行 \`git add -A -- ${tracked}\`，有变更才提交，无变更跳过。
4. \`git pull --rebase --autostash\` 同步远端后 \`git push\`，非快进自动重试。

冲突处理：

- 脚本打印冲突文件后暂停等待。
- 另开终端进入 \`${publish.repoDir}\` 解决冲突并 \`git add\`。
- 回到脚本按 Enter：仍有冲突继续等待，干净后自动 \`git rebase --continue\` 并继续推送。
- 放弃：\`Ctrl+C\` 后执行 \`git rebase --abort\`。

### 部署流程（deploy-to-test.js）

1. 本地把 \`${distDir}\` 打包为 \`tar.gz\`。
2. \`scp\` 上传到 \`${remote.host || '<host>'}\` 的 \`${remote.archiveDir || '/tmp'}\`。
3. 远端解压到临时目录，按顶层条目逐个删除 \`${remote.target}\` 下同名条目后复制覆盖。
4. 统一权限：目录 \`${remote.dirMode || '-'}\`、文件 \`${remote.fileMode || '-'}\`（配置为空则跳过）。
5. 临时包与临时目录自动清理。

### 注意

- 发布前确认 \`deploy.config.json\` 里的 \`distDir\`、\`publish\`、\`remote\` 与实际项目一致。
- 服务器地址、账号通过 \`deploy.config.json\` 或环境变量 \`DEPLOY_HOST\`/\`DEPLOY_USER\`/\`DEPLOY_PASS\`/\`DEPLOY_PATH\` 提供；配置文件含密码，已加入 \`.gitignore\`，不要提交。
- 部署账号对 \`${remote.target}\` 没有写权限时，脚本会给出修复命令：
  \`sudo chown -R <user>:<user> ${remote.target}\`、\`sudo chmod -R u+rwX ${remote.target}\`，修复后重试。
- 远端替换是「删掉再复制」，不保留历史文件，重要环境请先备份。
- 远程部署依赖系统的 \`tar\`、\`ssh\`、\`scp\`（Windows 10+ 自带 OpenSSH 与 bsdtar 即可；脚本兼容 bsdtar 不支持 GNU 参数 \`--force-local\` 的情况）。
<!-- deploy-kit:end -->`
}

function updateReadme(config) {
  const file = path.join(TARGET_ROOT, 'README.md')
  const section = buildReadmeSection(config)
  const START = '<!-- deploy-kit:start -->'
  const END = '<!-- deploy-kit:end -->'

  if (!fs.existsSync(file)) {
    let title = '# README'
    const pkgFile = path.join(TARGET_ROOT, 'package.json')
    if (fs.existsSync(pkgFile)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8').replace(/^\uFEFF/, ''))
        if (pkg.name) title = `# ${pkg.name}`
      } catch (err) {
        // package.json 解析失败时忽略，使用默认标题
      }
    }
    fs.writeFileSync(file, `${title}\n\n${section}\n`, 'utf8')
    log(`README.md 已创建: ${file}`)
    return
  }

  const content = fs.readFileSync(file, 'utf8')
  const hasBom = content.charCodeAt(0) === 0xfeff
  const body = hasBom ? content.slice(1) : content

  if (body.includes(START) && body.includes(END)) {
    const next = body.replace(new RegExp(`${START}[\\s\\S]*?${END}`), section)
    if (next === body) {
      log(`README.md 发布部署章节已是最新: ${file}`)
      return
    }
    fs.writeFileSync(file, (hasBom ? '\uFEFF' : '') + next, 'utf8')
    log(`README.md 已更新发布部署章节: ${file}`)
    return
  }

  const next = `${body.replace(/\s*$/, '')}\n\n${section}\n`
  fs.writeFileSync(file, (hasBom ? '\uFEFF' : '') + next, 'utf8')
  log(`README.md 已追加发布部署章节: ${file}`)
}

function main() {
  if (!fs.existsSync(TARGET_ROOT)) die(`目标目录不存在: ${TARGET_ROOT}`)
  log(`目标项目: ${TARGET_ROOT}`)

  const config = buildConfig()
  copyScripts()
  const configFile = path.join(TARGET_ROOT, 'deploy.config.json')
  writeIfNeeded(configFile, `${JSON.stringify(config, null, 2)}\n`, 'deploy.config.json')
  patchPackageJson()
  patchGitignore()
  updateReadme(config)

  console.log('')
  log('接入完成，接下来：')
  console.log('  1. 检查 deploy.config.json 里的 distDir、publish、remote 是否符合项目实际')
  console.log('  2. npm run build:publish      # 打包 + 发布 + 部署')
  console.log('     npm run publish:php        # 只发布到本地目标仓库并推送')
  console.log('     npm run deploy:test        # 只部署到远程服务器')
}

main()
