/* 构建产物部署到远程服务器（配置驱动，配置见项目根目录 deploy.config.json）
 * 用法: node scripts/deploy-to-test.js
 * 连接信息可用环境变量覆盖: DEPLOY_HOST / DEPLOY_USER / DEPLOY_PASS / DEPLOY_PATH
 * 流程:
 *   1. 本地把 dist 打成 tar.gz
 *   2. scp 上传到远端 archiveDir
 *   3. 远端解包后，按 dist 顶层条目逐个删除同名条目再复制（严格替换），并统一权限
 *   4. 权限不足时提示用户修改权限后重试
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')

const SCRIPT_ROOT = path.resolve(__dirname, '..')
const CONFIG_PATH = process.env.DEPLOY_CONFIG || path.join(SCRIPT_ROOT, 'deploy.config.json')

const log = (msg) => console.log(`[deploy] ${msg}`)
const die = (msg) => {
  console.error(`[deploy] [ERROR] ${msg}`)
  process.exit(1)
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'"'"'`)}'`
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) die(`未找到配置文件: ${CONFIG_PATH}`)
  let config
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  } catch (err) {
    die(`配置文件解析失败: ${err.message}`)
  }
  if (!config.remote || !config.remote.host || !config.remote.target) {
    die('配置缺少 remote.host 或 remote.target')
  }
  return config
}

const config = loadConfig()
// 所有相对路径基于配置文件所在目录解析
const BASE = path.dirname(CONFIG_PATH)
const DIST = path.resolve(BASE, config.distDir || 'dist')
const REMOTE = config.remote

const CONFIG = {
  host: process.env.DEPLOY_HOST || REMOTE.host,
  user: process.env.DEPLOY_USER || REMOTE.user,
  password: process.env.DEPLOY_PASS || REMOTE.password,
  target: process.env.DEPLOY_PATH || REMOTE.target,
  archiveDir: REMOTE.archiveDir || '/tmp',
  dirMode: REMOTE.dirMode === undefined ? '755' : REMOTE.dirMode,
  fileMode: REMOTE.fileMode === undefined ? '644' : REMOTE.fileMode,
}

const SSH_OPTIONS = [
  '-o', 'StrictHostKeyChecking=accept-new',
  '-o', 'ConnectTimeout=15',
  '-o', 'PreferredAuthentications=password',
  '-o', 'PubkeyAuthentication=no',
]

function timestamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

// OpenSSH 不支持直接传密码，用 SSH_ASKPASS 助手脚本从环境变量读取（兼容 Windows / POSIX）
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

function sshEnv(askpass) {
  return {
    ...process.env,
    ALI_DEPLOY_PASS: CONFIG.password || '',
    SSH_ASKPASS: askpass,
    SSH_ASKPASS_REQUIRE: 'force',
    DISPLAY: ':0',
  }
}

function checkEnv() {
  if (!fs.existsSync(DIST)) die(`未找到构建产物: ${DIST}，请先执行构建`)
  const entries = fs.readdirSync(DIST)
  if (entries.length === 0) die(`构建产物为空: ${DIST}`)
  return entries
}

function buildArchive(tmpDir) {
  const name = `deploy-${timestamp()}.tar.gz`
  const archive = path.join(tmpDir, name)
  log('打包构建产物...')
  // Windows 自带 tar 是 bsdtar，不支持 GNU 的 --force-local；
  // 只有 MSYS/GNU tar 才会把 D:\ 的盘符误判成远程主机，故失败时再追加该参数重试
  const baseArgs = ['-czf', name, '-C', DIST, '.']
  const attempts = process.platform === 'win32' ? [baseArgs, ['--force-local', ...baseArgs]] : [baseArgs]
  let lastErr = ''
  for (const args of attempts) {
    const tar = spawnSync('tar', args, { encoding: 'utf8', cwd: tmpDir })
    if (tar.status === 0 && fs.existsSync(archive)) {
      return { archive, archiveArg: name, remoteArchive: `${CONFIG.archiveDir.replace(/\/+$/, '')}/${name}` }
    }
    if (tar.error && tar.error.code === 'ENOENT') {
      die('未找到 tar 命令：Windows 10 1809+ 自带 bsdtar，请在「设置 → 应用 → 可选功能」确认已安装，或把 Git Bash / 7-Zip 的 tar 加入 PATH')
    }
    lastErr = (tar.stderr || '').trim()
    fs.rmSync(archive, { force: true })
  }
  die(`打包失败: ${lastErr || '请确认系统已安装 tar'}`)
}

function upload(cwd, archiveArg, remoteArchive, env) {
  log(`上传到 ${CONFIG.host}:${remoteArchive} ...`)
  const scp = spawnSync('scp', [...SSH_OPTIONS, archiveArg, `${CONFIG.user}@${CONFIG.host}:${remoteArchive}`], {
    env,
    encoding: 'utf8',
    cwd,
  })
  process.stdout.write(scp.stdout || '')
  process.stderr.write(scp.stderr || '')
  if (scp.status !== 0) {
    die(`上传失败：请检查网络、账号密码，以及服务器 ${CONFIG.archiveDir} 是否可写`)
  }
}

function remoteScript(remoteArchive) {
  const chmodLines = []
  if (CONFIG.dirMode) chmodLines.push(`  find "$TARGET/$name" -type d -exec chmod ${CONFIG.dirMode} {} +`)
  if (CONFIG.fileMode) chmodLines.push(`  find "$TARGET/$name" -type f -exec chmod ${CONFIG.fileMode} {} +`)

  return `set -e
TARGET=${shellQuote(CONFIG.target)}
ARCHIVE=${shellQuote(remoteArchive)}
if [ ! -d "$TARGET" ]; then
  echo "ERR:TARGET_MISSING:$TARGET"
  exit 2
fi
if [ ! -w "$TARGET" ]; then
  echo "ERR:TARGET_NOT_WRITABLE:$TARGET"
  exit 3
fi
TMPDIR=$(mktemp -d ${shellQuote(CONFIG.archiveDir.replace(/\/+$/, ''))}/deploy-extract.XXXXXX)
cleanup() { rm -rf "$TMPDIR" "$ARCHIVE"; }
trap cleanup EXIT
tar -xzf "$ARCHIVE" -C "$TMPDIR"
shopt -s dotglob nullglob
for entry in "$TMPDIR"/*; do
  name=$(basename "$entry")
  rm -rf "$TARGET/$name"
  cp -a "$entry" "$TARGET/$name"
${chmodLines.join('\n')}
  echo "replaced: $name"
done
echo "DEPLOY_OK"
`
}

function deployRemote(remoteArchive, env) {
  log(`在 ${CONFIG.host} 上替换 ${CONFIG.target} ...`)
  const ssh = spawnSync('ssh', [...SSH_OPTIONS, `${CONFIG.user}@${CONFIG.host}`, 'bash -s'], {
    env,
    input: remoteScript(remoteArchive),
    stdio: ['pipe', 'inherit', 'inherit'],
  })

  if (ssh.status === 2) {
    die(`远程目标目录不存在: ${CONFIG.target}，请确认路径是否正确`)
  }
  if (ssh.status === 3) {
    die(
      `当前账号 ${CONFIG.user} 对 ${CONFIG.target} 没有写权限。\n` +
        `请用有 sudo 权限的账号执行以下命令后重试：\n` +
        `  sudo chown -R ${CONFIG.user}:${CONFIG.user} ${CONFIG.target}\n` +
        `  sudo chmod -R u+rwX ${CONFIG.target}`
    )
  }
  if (ssh.status !== 0) {
    die(
      `远端替换失败（可能仍是权限问题）。请确认 ${CONFIG.user} 对 ${CONFIG.target} 及其子目录有写权限后重试。\n` +
        `  查看权限: ls -ld ${CONFIG.target}\n` +
        `  修复权限: sudo chown -R ${CONFIG.user}:${CONFIG.user} ${CONFIG.target}`
    )
  }
}

function main() {
  const entries = checkEnv()
  log(`源目录: ${DIST}（${entries.length} 个顶层条目: ${entries.join(', ')}）`)
  log(`目标: ${CONFIG.user}@${CONFIG.host}:${CONFIG.target}`)

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-kit-'))
  const askpass = createAskpass(tmpDir)
  const env = sshEnv(askpass)

  try {
    const { archiveArg, remoteArchive } = buildArchive(tmpDir)
    upload(tmpDir, archiveArg, remoteArchive, env)
    deployRemote(remoteArchive, env)
    log('远程部署完成')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

main()
