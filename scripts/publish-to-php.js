/* 构建产物发布到目标仓库并推送（配置驱动，配置见项目根目录 deploy.config.json）
 * 用法: node scripts/publish-to-php.js [--no-delete] [--full] [--fast] [--dry-run]
 * 流程:
 *   1. 增量同步：按「目标缺失 / 大小不同 / 大小相同但内容不同」判定需要拷贝的文件
 *      文件名带 hash 的产物同名即同内容，比对很快；不带 hash 的 index.html、version.json
 *      靠内容比对兜住，避免「大小没变、内容变了」被漏掉
 *   2. 清理陈旧文件：只删「本次产物里已不存在」的旧文件（旧 hash 的 js/css 等），
 *      dist 里没有的顶层条目保持不动 —— 不再每次白删几百个未变文件，也避开系统的批量删除保护
 *   3. 在目标仓库提交 trackedPath 的变更
 *   4. pull --rebase 同步远端，再 push；冲突时暂停，等人处理完按 Enter 继续
 *
 * 选项:
 *   --no-delete   只覆盖不删除（旧 hash 文件会留在目标仓库，逐渐堆积）
 *   --full        回到「整目录先删后拷」的旧行为（大批量删除，可能被系统删除保护拦截）
 *   --fast        只比文件大小、不比内容（更快，但同大小内容变更会被漏掉，不建议常用）
 *   --dry-run     只打印将要新增/更新/删除的文件，不落盘、不提交、不推送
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

function parseFlags(argv) {
  return {
    noDelete: argv.includes('--no-delete'),
    full: argv.includes('--full'),
    dryRun: argv.includes('--dry-run'),
    fast: argv.includes('--fast'),
  }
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

const FLAGS = parseFlags(process.argv.slice(2))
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

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
}

function removeIfExists(target) {
  if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true })
}

// 分块逐字节比对：大小相同但内容不同（如 index.html、version.json 这类文件名不带 hash 的文件）必须能识别出来
function sameContent(a, b, size) {
  const CHUNK = 1 << 20
  const bufA = Buffer.allocUnsafe(CHUNK)
  const bufB = Buffer.allocUnsafe(CHUNK)
  let fa
  let fb
  try {
    fa = fs.openSync(a, 'r')
    fb = fs.openSync(b, 'r')
    let remaining = size
    while (remaining > 0) {
      const n = Math.min(remaining, CHUNK)
      const ra = fs.readSync(fa, bufA, 0, n, null)
      const rb = fs.readSync(fb, bufB, 0, n, null)
      if (ra !== rb) return false
      if (ra === 0) break
      if (Buffer.compare(bufA.subarray(0, ra), bufB.subarray(0, rb)) !== 0) return false
      remaining -= ra
    }
    return true
  } catch (err) {
    return false
  } finally {
    if (fa !== undefined) fs.closeSync(fa)
    if (fb !== undefined) fs.closeSync(fb)
  }
}

// 递归收集 dir 下所有文件，返回「相对 base 的 posix 路径 -> 文件大小」
function collectFiles(dir, base = dir, out = new Map()) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) collectFiles(full, base, out)
    else if (entry.isFile()) out.set(path.relative(base, full).split(path.sep).join('/'), fs.statSync(full).size)
  })
  return out
}

// 旧行为：dist 每个顶层条目，先删目标同名条目再整体复制
function fullReplace() {
  const entries = fs.readdirSync(DIST)
  if (entries.length === 0) die(`构建产物为空: ${rel(DIST)}`)
  if (FLAGS.dryRun) {
    log(`[dry-run] 将整目录替换 ${entries.length} 个顶层条目: ${entries.join(', ')}`)
    return { added: 0, updated: 0, removed: 0, entries, full: true }
  }
  entries.forEach((name) => {
    const src = path.join(DIST, name)
    const dest = path.join(TARGET, name)
    removeIfExists(dest)
    if (fs.statSync(src).isDirectory()) {
      collectFiles(src).forEach((_size, relPath) => copyFile(path.join(src, relPath), path.join(dest, relPath)))
    } else {
      copyFile(src, dest)
    }
    log(`已替换 ${rel(dest)}`)
  })
  return { added: 0, updated: 0, removed: 0, entries, full: true }
}

// 增量同步：只拷缺失/大小不同的文件，只删本次产物里没有的旧文件
function syncIncremental() {
  const entries = fs.readdirSync(DIST)
  if (entries.length === 0) die(`构建产物为空: ${rel(DIST)}`)

  const distFiles = new Map()
  entries.forEach((name) => {
    const src = path.join(DIST, name)
    if (fs.statSync(src).isDirectory()) {
      collectFiles(src).forEach((size, relPath) => distFiles.set(`${name}/${relPath}`, size))
    } else {
      distFiles.set(name, fs.statSync(src).size)
    }
  })

  const added = []
  const updated = []
  const stale = []

  distFiles.forEach((size, relPath) => {
    const src = path.join(DIST, relPath)
    const dest = path.join(TARGET, relPath)
    let stat = null
    try {
      stat = fs.statSync(dest)
    } catch (err) {
      stat = null
    }
    if (!stat) {
      added.push(relPath)
      return
    }
    if (!stat.isFile() || stat.size !== size) {
      updated.push(relPath)
      return
    }
    // 大小相同后再比内容：文件名带 hash 的产物同名即同内容，比一次很快；
    // 不带 hash 的 index.html / version.json 靠这一步才不会被漏掉
    if (!FLAGS.fast && !sameContent(src, dest, size)) updated.push(relPath)
  })

  // 只在本产物覆盖到的顶层条目里清理陈旧文件，dist 没有的条目不动
  entries.forEach((name) => {
    const destRoot = path.join(TARGET, name)
    if (!fs.existsSync(destRoot) || !fs.statSync(destRoot).isDirectory()) return
    collectFiles(destRoot).forEach((_size, relPath) => {
      const key = `${name}/${relPath}`
      if (!distFiles.has(key)) stale.push(key)
    })
  })

  const staleHint = FLAGS.noDelete ? '、陈旧文件保留（--no-delete）' : `、待删除 ${stale.length}`
  log(`产物文件 ${distFiles.size} 个：新增 ${added.length}、更新 ${updated.length}${staleHint}`)

  if (FLAGS.dryRun) {
    const show = (label, list) => {
      if (list.length === 0) return
      log(`[dry-run] ${label} ${list.length} 个：${list.slice(0, 10).join(', ')}${list.length > 10 ? ' ...' : ''}`)
    }
    show('新增', added)
    show('更新', updated)
    if (!FLAGS.noDelete) show('删除', stale)
    return { added: added.length, updated: updated.length, removed: stale.length, entries }
  }

  added.forEach((relPath) => copyFile(path.join(DIST, relPath), path.join(TARGET, relPath)))
  updated.forEach((relPath) => copyFile(path.join(DIST, relPath), path.join(TARGET, relPath)))

  if (!FLAGS.noDelete) {
    stale.forEach((relPath) => fs.rmSync(path.join(TARGET, relPath), { force: true }))
    pruneEmptyDirs(entries)
  }

  return { added: added.length, updated: updated.length, removed: FLAGS.noDelete ? 0 : stale.length, entries }
}

// 清理因陈旧文件删除而变空的子目录（顶层条目本身保留）
function pruneEmptyDirs(entries) {
  const walk = (dir, isTop) => {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return false
    let empty = true
    fs.readdirSync(dir).forEach((name) => {
      const full = path.join(dir, name)
      if (fs.statSync(full).isDirectory()) {
        if (!walk(full, false)) empty = false
      } else {
        empty = false
      }
    })
    if (empty && !isTop) {
      fs.rmdirSync(dir)
      return true
    }
    return empty
  }
  entries.forEach((name) => walk(path.join(TARGET, name), true))
}

function publishFiles() {
  return FLAGS.full ? fullReplace() : syncIncremental()
}

function commitBuild() {
  const add = git(['add', '-A', '--', TRACKED])
  if (add.status !== 0) die(`git add 失败: ${(add.stderr || '').trim()}`)

  const diff = git(['diff', '--cached', '--name-only'])
  const files = (diff.stdout || '').split('\n').filter(Boolean)
  if (files.length === 0) {
    log(`${TRACKED} 无变更，跳过提交`)
    return 0
  }

  const message = COMMIT_TEMPLATE.replace('{time}', timestamp())
  const commit = git(['commit', '-m', message], { stdio: 'inherit' })
  if (commit.status !== 0) die('git commit 失败，请检查 git 用户配置或提交钩子')
  log(`已提交 ${files.length} 个文件变更`)
  return files.length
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
  log(`目标目录: ${rel(TARGET)}${FLAGS.full ? '（--full 整目录替换）' : '（增量同步）'}`)

  const result = publishFiles()
  if (FLAGS.dryRun) {
    log('[dry-run] 未写入文件、未提交、未推送')
    return
  }
  log(
    result.full
      ? `已完成 ${result.entries.length} 个顶层条目的替换`
      : `同步完成：新增 ${result.added}、更新 ${result.updated}、删除 ${result.removed}`
  )

  const changed = commitBuild()
  const branch = currentBranch()

  if (changed === 0) {
    // 没有新提交时也要确认本地没有历史遗留的未推送提交
    const ahead = git(['rev-list', '--count', `origin/${branch}..HEAD`])
    if (ahead.status === 0 && String(ahead.stdout || '').trim() === '0') {
      log('产物无变化且无待推送提交，跳过推送')
      return
    }
  }

  log(`当前分支: ${branch}，开始推送...`)
  await pushWithRetry(branch)
  log('发布完成')
}

main().catch((err) => die(err && err.message ? err.message : String(err)))
