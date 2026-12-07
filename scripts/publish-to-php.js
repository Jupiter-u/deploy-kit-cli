/* 构建产物发布到目标仓库并推送（配置驱动，配置见项目根目录 deploy.config.json）
 * 用法: node scripts/publish-to-php.js
 * 流程:
 *   1. 按 dist 顶层条目严格替换 targetDir 下同名条目（先删除再复制）
 *   2. 在目标仓库提交 trackedPath 的变更
 *   3. pull --rebase 同步远端，再 push；冲突时暂停，等人处理完按 Enter 继续
 */
const fs = require('fs')
const path = require('path')
const readline = require('readline')
const { spawnSync } = require('child_process')

const SCRIPT_ROOT = path.resolve(__dirname, '..')
const CONFIG_PATH = process.env.DEPLOY_CONFIG || path.join(SCRIPT_ROOT, 'deploy.config.json')

const log = (msg) => console.log(`[publish] ${msg}`)
const die = (msg) => {
  console.error(`[publish] [ERROR] ${msg}`)
  process.exit(1)
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) die(`未找到配置文件: ${CONFIG_PATH}`)
  let config
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  } catch (err) {
    die(`配置文件解析失败: ${err.message}`)
  }
  const publish = config.publish
  if (!publish || !publish.targetDir) die('配置缺少 publish.targetDir')
  return config
}

const config = loadConfig()
// 所有相对路径基于配置文件所在目录解析
const BASE = path.dirname(CONFIG_PATH)
const PUBLISH = config.publish
const DIST = path.resolve(BASE, config.distDir || 'dist')
const REPO = path.resolve(BASE, PUBLISH.repoDir || '.')
const TARGET = path.resolve(BASE, PUBLISH.targetDir)
const TRACKED = PUBLISH.trackedPath || path.relative(REPO, TARGET).replace(/\\/g, '/')
const MAX_PUSH_ATTEMPTS = PUBLISH.maxPushAttempts || 5
const COMMIT_TEMPLATE = PUBLISH.commitMessage || 'chore: 更新构建产物 {time}'

const rel = (p) => path.relative(BASE, p).replace(/\\/g, '/')

function git(args, options = {}) {
  return spawnSync('git', args, { cwd: REPO, encoding: 'utf8', ...options })
}

function timestamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function gitState() {
  const dir = (git(['rev-parse', '--absolute-git-dir']).stdout || '').trim()
  if (!dir) return 'unknown'
  if (fs.existsSync(path.join(dir, 'rebase-merge')) || fs.existsSync(path.join(dir, 'rebase-apply'))) return 'rebase'
  if (fs.existsSync(path.join(dir, 'MERGE_HEAD'))) return 'merge'
  return 'clean'
}

function checkEnv() {
  if (!fs.existsSync(DIST)) die(`未找到构建产物: ${rel(DIST)}，请先执行构建`)
  if (!fs.existsSync(TARGET)) die(`未找到发布目标目录: ${rel(TARGET)}`)

  const check = git(['rev-parse', '--is-inside-work-tree'])
  if (check.status !== 0) die(`目标不是 git 仓库: ${rel(REPO)}`)

  const state = gitState()
  if (state === 'rebase' || state === 'merge') {
    die('目标仓库存在未完成的 rebase/merge，请先执行 git rebase --continue / git merge --continue，或 --abort 后再发布')
  }
}

function currentBranch() {
  const r = git(['rev-parse', '--abbrev-ref', 'HEAD'])
  if (r.status !== 0) die(`无法获取当前分支: ${(r.stderr || '').trim()}`)
  return r.stdout.trim()
}

function copyRecursive(src, dest) {
  const stat = fs.statSync(src)
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true })
    fs.readdirSync(src).forEach((name) => copyRecursive(path.join(src, name), path.join(dest, name)))
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(src, dest)
  }
}

// 严格替换：dist 的每个顶层条目，先删除目标同名条目再整体复制；dist 没有的条目保持不动
function publishFiles() {
  const entries = fs.readdirSync(DIST)
  if (entries.length === 0) die(`构建产物为空: ${rel(DIST)}`)

  entries.forEach((name) => {
    const src = path.join(DIST, name)
    const dest = path.join(TARGET, name)
    fs.rmSync(dest, { recursive: true, force: true })
    copyRecursive(src, dest)
    log(`已替换 ${rel(dest)}`)
  })

  return entries
}

function commitBuild() {
  const add = git(['add', '-A', '--', TRACKED])
  if (add.status !== 0) die(`git add 失败: ${(add.stderr || '').trim()}`)

  const diff = git(['diff', '--cached', '--name-only'])
  const files = (diff.stdout || '').split('\n').filter(Boolean)
  if (files.length === 0) {
    log(`${TRACKED} 无变更，跳过提交`)
    return
  }

  const message = COMMIT_TEMPLATE.replace('{time}', timestamp())
  const commit = git(['commit', '-m', message], { stdio: 'inherit' })
  if (commit.status !== 0) die('git commit 失败，请检查 git 用户配置或提交钩子')
  log(`已提交 ${files.length} 个文件变更`)
}

function unmergedFiles() {
  const r = git(['diff', '--name-only', '--diff-filter=U'])
  return (r.stdout || '').split('\n').map((s) => s.trim()).filter(Boolean)
}

function ask(question) {
  const r = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((resolve) => {
    r.question(question, (answer) => {
      r.close()
      resolve(answer)
    })
  })
}

function printUnmerged(files) {
  files.forEach((f) => console.log(`  - ${f}`))
}

// 冲突处理：暂停脚本，把控制权交给用户，用户按 Enter 后校验并继续 rebase
async function handleConflicts(files) {
  log('检测到 Git 冲突，控制权交给你处理：')
  printUnmerged(files)
  console.log('')
  console.log(`[publish] 请在另一个终端进入 ${REPO}`)
  console.log(`[publish] 解决冲突后执行 git add <文件> 标记已解决（仅 ${TRACKED} 下的冲突会自动 add）。`)
  console.log('[publish] 处理完回到这里按 Enter 继续；若要放弃本次发布，Ctrl+C 后执行 git rebase --abort。')
  console.log('')

  while (true) {
    await ask('>> 冲突已解决？按 Enter 继续推送到 git 仓库: ')

    git(['add', '-A', '--', TRACKED])

    const remaining = unmergedFiles()
    if (remaining.length > 0) {
      log(`仍有 ${remaining.length} 个冲突未解决（或不在 ${TRACKED} 下，需要你手动 git add）：`)
      printUnmerged(remaining)
      console.log('')
      continue
    }

    const stage = gitState()
    if (stage === 'rebase') {
      const continued = git(['rebase', '--continue'], { stdio: 'inherit' })
      if (continued.status !== 0) {
        const next = unmergedFiles()
        if (next.length > 0) {
          log(`rebase 过程中又出现 ${next.length} 个冲突：`)
          printUnmerged(next)
          console.log('')
          continue
        }
        die('rebase 继续失败，请手动执行 git rebase --continue 后重试')
      }
    } else if (stage === 'merge') {
      git(['commit', '--no-edit'], { stdio: 'inherit' })
    }

    log('冲突已解决，继续推送')
    return
  }
}

async function pushWithRetry(branch) {
  for (let attempt = 1; attempt <= MAX_PUSH_ATTEMPTS; attempt++) {
    // 先同步远端（rebase 保持线性历史，不产生 Merge 提交）
    log(`同步远端 origin/${branch} ...`)
    const synced = git(['pull', '--rebase', '--autostash', 'origin', branch])
    process.stdout.write(synced.stdout || '')
    process.stderr.write(synced.stderr || '')

    if (synced.status !== 0) {
      const conflicts = unmergedFiles()
      if (conflicts.length === 0) {
        die('同步远端失败（非冲突原因），请检查网络、权限或本地未提交改动后重试')
      }
      await handleConflicts(conflicts)
    }

    log('推送远端...')
    const pushed = git(['push', 'origin', branch])
    process.stdout.write(pushed.stdout || '')
    process.stderr.write(pushed.stderr || '')
    if (pushed.status === 0) {
      log('git push 成功')
      return
    }

    log(`第 ${attempt} 次推送失败，重新同步远端后重试...`)
  }

  die(`连续 ${MAX_PUSH_ATTEMPTS} 次推送失败，请手动处理`)
}

async function main() {
  checkEnv()
  log(`源目录: ${rel(DIST)}`)
  log(`目标目录: ${rel(TARGET)}`)

  const entries = publishFiles()
  log(`已完成 ${entries.length} 个顶层条目的替换`)

  const branch = currentBranch()
  commitBuild()
  log(`当前分支: ${branch}，开始推送...`)
  await pushWithRetry(branch)
  log('发布完成')
}

main().catch((err) => die(err && err.message ? err.message : String(err)))
