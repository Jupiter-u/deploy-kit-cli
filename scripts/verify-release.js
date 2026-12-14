/* 发布后校验：确认产物落盘一致、仓库已干净、线上文件与本地一致
 * 用法: node scripts/verify-release.js [--remote] [--quiet]
 * 检查项:
 *   1. dist 存在且非空
 *   2. publish.targetDir 与 dist 的文件集合/大小完全一致（缺文件、多文件、大小不符都会列出）
 *   3. 源仓库（source.repoDir，缺省项目根）与产物仓库（publish.repoDir）工作区干净、无未推送提交
 *   4. 加 --remote 时，对比服务器上 remote.target 的 version.json 与本地 dist（需要 tar/ssh/scp 环境与 remote 配置）
 * 退出码: 全部通过 0，否则 1
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')

const SCRIPT_ROOT = path.resolve(__dirname, '..')
const CONFIG_PATH = process.env.DEPLOY_CONFIG || path.join(SCRIPT_ROOT, 'deploy.config.json')

const log = (msg) => console.log(`[verify] ${msg}`)
const ok = (msg) => console.log(`[verify] [OK] ${msg}`)
const bad = (msg) => console.log(`[verify] [FAIL] ${msg}`)

const problems = []
const fail = (msg) => {
  problems.push(msg)
  bad(msg)
}

const FLAGS = {
  remote: process.argv.includes('--remote'),
  quiet: process.argv.includes('--quiet'),
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(`[verify] [ERROR] 未找到配置文件: ${CONFIG_PATH}`)
    process.exit(1)
  }
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  } catch (err) {
    console.error(`[verify] [ERROR] 配置文件解析失败: ${err.message}`)
    process.exit(1)
  }
}

const config = loadConfig()
const BASE = path.dirname(CONFIG_PATH)
const DIST = path.resolve(BASE, config.distDir || 'dist')
const PUBLISH = config.publish || {}
const SOURCE = config.source || {}
const TARGET = path.resolve(BASE, PUBLISH.targetDir || 'public')
const PUB_REPO = path.resolve(BASE, PUBLISH.repoDir || '.')
const SRC_REPO = SOURCE.repoDir ? path.resolve(BASE, SOURCE.repoDir) : BASE

const rel = (p) => path.relative(BASE, p).replace(/\\/g, '/')

function collect(dir, base = dir, out = new Map()) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) collect(full, base, out)
    else if (entry.isFile()) out.set(path.relative(base, full).split(path.sep).join('/'), fs.statSync(full).size)
  })
  return out
}

function checkDist() {
  if (!fs.existsSync(DIST)) {
    fail(`构建产物不存在: ${rel(DIST)}，请先执行构建`)
    return null
  }
  const files = collect(DIST)
  if (files.size === 0) {
    fail(`构建产物为空: ${rel(DIST)}`)
    return null
  }
  ok(`构建产物 ${files.size} 个文件: ${rel(DIST)}`)
  return files
}

// 仓库开了 core.autocrlf 时，git 检出会把文本文件的 LF 换成 CRLF，大小就对不上了，
// 这类只是行尾差异（内容相同），不算问题；真正内容不同的仍会被列出
function sameContentIgnoringEol(a, b) {
  try {
    const left = fs.readFileSync(a, 'utf8').replace(/\r\n/g, '\n')
    const right = fs.readFileSync(b, 'utf8').replace(/\r\n/g, '\n')
    return left === right
  } catch (err) {
    return false
  }
}

function checkParity(distFiles) {
  if (!fs.existsSync(TARGET)) {
    fail(`发布目标不存在: ${rel(TARGET)}`)
    return
  }
  // 只比对本次产物覆盖到的顶层条目：dist 里没有的顶层条目（如 favicon、其它模块目录）publish 不会动，不算问题
  const topEntries = new Set()
  distFiles.forEach((_size, relPath) => topEntries.add(relPath.split('/')[0]))

  const targetFiles = collect(TARGET)
  const missing = []
  const sizeMismatch = []
  const eolOnly = []
  distFiles.forEach((size, relPath) => {
    const actual = targetFiles.get(relPath)
    if (actual === undefined) {
      missing.push(relPath)
      return
    }
    if (actual === size) return
    const src = path.join(DIST, relPath)
    const dest = path.join(TARGET, relPath)
    if (sameContentIgnoringEol(src, dest)) eolOnly.push(relPath)
    else sizeMismatch.push(`${relPath}（dist ${size}B / 目标 ${actual}B）`)
  })

  const extra = []
  targetFiles.forEach((_size, relPath) => {
    if (!distFiles.has(relPath) && topEntries.has(relPath.split('/')[0])) extra.push(relPath)
  })

  if (missing.length === 0 && sizeMismatch.length === 0 && extra.length === 0) {
    const tail = eolOnly.length > 0 ? `，${eolOnly.length} 个为行尾差异（git autocrlf，内容一致）` : ''
    ok(`产物与 ${rel(TARGET)} 一致（${distFiles.size} 个文件${tail}）`)
    return
  }
  if (missing.length > 0) fail(`目标缺少 ${missing.length} 个文件: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ' ...' : ''}`)
  if (sizeMismatch.length > 0) fail(`内容不一致 ${sizeMismatch.length} 个: ${sizeMismatch.slice(0, 5).join(', ')}`)
  if (extra.length > 0) fail(`目标残留过期文件 ${extra.length} 个: ${extra.slice(0, 5).join(', ')}${extra.length > 5 ? ' ...' : ''}（可用 publish-to-php 清理）`)
}

function checkRepo(label, repo) {
  const git = (args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' })
  if (git(['rev-parse', '--is-inside-work-tree']).status !== 0) {
    log(`${label} 不是 git 仓库，跳过: ${rel(repo)}`)
    return
  }
  const status = (git(['status', '--porcelain']).stdout || '').trim()
  if (status) {
    const names = status
      .split('\n')
      .slice(0, 3)
      .map((line) => line.trim().replace(/\s{2,}/g, ' '))
    fail(`${label} 工作区不干净（${status.split('\n').length} 项）: ${rel(repo)} → ${names.join(' | ')}`)
  } else {
    ok(`${label} 工作区干净: ${rel(repo)}`)
  }

  const branch = (git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout || '').trim()
  const ahead = git(['rev-list', '--count', `origin/${branch}..HEAD`])
  if (ahead.status === 0) {
    const count = String(ahead.stdout || '').trim()
    if (count !== '0') fail(`${label} 有 ${count} 个提交未推送（分支 ${branch}）`)
    else ok(`${label} 已与 origin/${branch} 同步`)
  }
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'"'"'`)}'`
}

// 与 deploy-to-test 一致的 OpenSSH 密码认证方式：SSH_ASKPASS 助手脚本从环境变量读密码
function createAskpass(dir) {
  if (process.platform === 'win32') {
    const file = path.join(dir, 'askpass.cmd')
    fs.writeFileSync(file, '@echo off\r\necho %ALI_DEPLOY_PASS%\r\n', 'utf8')
    return file
  }
  const file = path.join(dir, 'askpass.sh')
  fs.writeFileSync(file, '#!/bin/sh\nprintf "%s\\n" "$ALI_DEPLOY_PASS"\n', 'utf8')
  fs.chmodSync(file, 0o755)
  return file
}

function readRemoteFile(remotePath) {
  const REMOTE = config.remote || {}
  const host = process.env.DEPLOY_HOST || REMOTE.host
  const user = process.env.DEPLOY_USER || REMOTE.user
  const password = process.env.DEPLOY_PASS || REMOTE.password
  if (!host || !user || !REMOTE.target) {
    log('未配置 remote.host / user / target，跳过线上校验')
    return null
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-kit-'))
  const askpass = createAskpass(tmpDir)
  const env = {
    ...process.env,
    ALI_DEPLOY_PASS: password || '',
    SSH_ASKPASS: askpass,
    SSH_ASKPASS_REQUIRE: 'force',
    DISPLAY: ':0',
  }

  try {
    const r = spawnSync(
      'ssh',
      [
        '-o', 'StrictHostKeyChecking=accept-new',
        '-o', 'ConnectTimeout=15',
        '-o', 'PreferredAuthentications=password',
        '-o', 'PubkeyAuthentication=no',
        `${user}@${host}`,
        `cat ${shellQuote(remotePath)}`,
      ],
      { env, encoding: 'utf8' }
    )
    if (r.status !== 0) {
      fail(`读取线上文件失败 ${host}:${remotePath}：${(r.stderr || '').trim().split('\n')[0] || 'ssh 执行失败'}`)
      return null
    }
    return r.stdout
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

function checkRemote() {
  const REMOTE = config.remote || {}
  if (!REMOTE.target) {
    log('未配置 remote.target，跳过线上校验')
    return
  }
  const localVersion = path.join(DIST, 'version.json')
  if (!fs.existsSync(localVersion)) {
    log('本地 dist 没有 version.json，跳过线上版本比对')
    return
  }
  const remoteText = readRemoteFile(`${REMOTE.target.replace(/\/+$/, '')}/version.json`)
  if (remoteText === null) return

  const normalize = (text) => {
    try {
      const data = JSON.parse(text)
      return JSON.stringify(data)
    } catch (err) {
      return text.trim()
    }
  }
  const localText = fs.readFileSync(localVersion, 'utf8')
  if (normalize(localText) === normalize(remoteText)) {
    ok(`线上 version.json 与本地一致`)
  } else {
    fail(`线上 version.json 与本地不一致（本地 ${localText.trim()} / 线上 ${remoteText.trim()}）— 部署可能未生效`)
  }
}

function main() {
  log(`配置文件: ${CONFIG_PATH}`)
  const distFiles = checkDist()
  if (distFiles) checkParity(distFiles)
  checkRepo('源仓库', SRC_REPO)
  checkRepo('产物仓库', PUB_REPO)
  if (FLAGS.remote) checkRemote()

  console.log('')
  if (problems.length === 0) {
    log('校验通过 ✔')
    process.exit(0)
  }
  log(`校验未通过，共 ${problems.length} 项问题`)
  process.exit(1)
}

main()
