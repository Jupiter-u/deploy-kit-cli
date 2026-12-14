/* 项目源码仓库提交并推送（配置驱动，配置见 deploy.config.json 的 source 段，可缺省）
 * 用法: node scripts/publish-repo.js [-m "提交说明"] [--allow-empty] [--dry-run]
 * 流程:
 *   1. 校验当前仓库状态（rebase/merge 未完成时中止）
 *   2. git add -A 暂存 source.paths 下的改动
 *   3. 无暂存变更则跳过提交，有则提交
 *   4. pull --rebase --autostash 同步远端，冲突时暂停等人工处理
 *   5. push 到 origin 当前分支，失败自动重试
 */
const fs = require('fs')
const path = require('path')
const readline = require('readline')
const { spawnSync } = require('child_process')

const SCRIPT_ROOT = path.resolve(__dirname, '..')
const CONFIG_PATH = process.env.DEPLOY_CONFIG || path.join(SCRIPT_ROOT, 'deploy.config.json')

const log = (msg) => console.log(`[repo] ${msg}`)
const die = (msg) => {
  console.error(`[repo] [ERROR] ${msg}`)
  process.exit(1)
}

function loadSourceConfig() {
  if (!fs.existsSync(CONFIG_PATH)) return {}
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
    return (config && config.source) || {}
  } catch (err) {
    die(`配置文件解析失败: ${err.message}`)
  }
}

// -m / --message 自定义提交说明；--allow-empty 允许无变更也继续推送；--dry-run 只打印不提交
function parseArgs(argv) {
  const args = { message: '', allowEmpty: false, dryRun: false }
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i]
    if (item === '-m' || item === '--message') args.message = argv[++i] || ''
    else if (item.startsWith('--message=')) args.message = item.slice('--message='.length)
    else if (item === '--allow-empty') args.allowEmpty = true
    else if (item === '--dry-run') args.dryRun = true
  }
  return args
}

const SOURCE = loadSourceConfig()
const ARGS = parseArgs(process.argv.slice(2))
const REPO = SOURCE.repoDir ? path.resolve(path.dirname(CONFIG_PATH), SOURCE.repoDir) : SCRIPT_ROOT
const PATHS = Array.isArray(SOURCE.paths) && SOURCE.paths.length ? SOURCE.paths : ['.']
const MAX_PUSH_ATTEMPTS = SOURCE.maxPushAttempts || 5
const COMMIT_TEMPLATE = SOURCE.commitMessage || 'chore: 更新源码 {time}'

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
  const check = git(['rev-parse', '--is-inside-work-tree'])
  if (check.status !== 0) die(`${REPO} 不是 git 仓库`)

  const state = gitState()
  if (state === 'rebase' || state === 'merge') {
    die('仓库存在未完成的 rebase/merge，请先执行 git rebase --continue / git merge --continue，或 --abort 后再发布')
  }
}

function currentBranch() {
  const r = git(['rev-parse', '--abbrev-ref', 'HEAD'])
  if (r.status !== 0) die(`无法获取当前分支: ${(r.stderr || '').trim()}`)
  return r.stdout.trim()
}

function stageAll() {
  const add = git(['add', '-A', '--', ...PATHS])
  if (add.status !== 0) die(`git add 失败: ${(add.stderr || '').trim()}`)
}

function stagedFiles() {
  const diff = git(['diff', '--cached', '--name-only'])
  return (diff.stdout || '').split('\n').map((s) => s.trim()).filter(Boolean)
}

function commitSource() {
  stageAll()
  const files = stagedFiles()
  if (files.length === 0) {
    log('无源码变更，跳过提交')
    return 0
  }

  if (ARGS.dryRun) {
    log(`[dry-run] 将提交 ${files.length} 个文件：${files.slice(0, 10).join(', ')}${files.length > 10 ? ' ...' : ''}`)
    git(['reset'], { stdio: 'inherit' })
    return files.length
  }

  const message = ARGS.message ? `${ARGS.message} ${timestamp()}` : COMMIT_TEMPLATE.replace('{time}', timestamp())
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
  console.log(`[repo] 请在另一个终端进入 ${REPO}`)
  console.log('[repo] 解决冲突后执行 git add <文件> 标记已解决。')
  console.log('[repo] 处理完回到这里按 Enter 继续；若要放弃本次发布，Ctrl+C 后执行 git rebase --abort。')
  console.log('')

  while (true) {
    await ask('>> 冲突已解决？按 Enter 继续推送到 git 仓库: ')

    stageAll()

    const remaining = unmergedFiles()
    if (remaining.length > 0) {
      log(`仍有 ${remaining.length} 个冲突未解决：`)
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
  log(`仓库: ${REPO}`)

  const changed = commitSource()
  if (ARGS.dryRun) {
    log('[dry-run] 未提交、未推送')
    return
  }

  const branch = currentBranch()
  if (changed === 0 && !ARGS.allowEmpty) {
    const ahead = git(['rev-list', '--count', `origin/${branch}..HEAD`])
    if (ahead.status === 0 && String(ahead.stdout || '').trim() === '0') {
      log('无待提交或待推送的内容，结束')
      return
    }
  }

  log(`当前分支: ${branch}，开始推送...`)
  await pushWithRetry(branch)
  log('源码仓库发布完成')
}

main().catch((err) => die(err && err.message ? err.message : String(err)))
