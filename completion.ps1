# deploy-kit 的 PowerShell Tab 补全
# 启用方式（任选其一）：
#   1) deploy-kit --install-completion   自动写入 $PROFILE（推荐，会顺带修正指向旧路径的引用行）
#   2) 手动在 $PROFILE 里加一行加载器（按命令实际安装位置定位，搬家/换 node 版本都不会失效）：
#      . { $c = Get-Command deploy-kit -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
#          if ($c) { $f = Join-Path (Split-Path $c.Source) 'node_modules/@wujiabao/deploy-kit-cli/completion.ps1' }
#          if (Test-Path $f) { . $f }; Remove-Variable c, f -ErrorAction SilentlyContinue }
#   3) 临时启用：在终端里执行 . <本文件完整路径>
# 效果：
#   1) 输入 deploy-k 按 Tab → 补全命令名 deploy-kit
#   2) 命令名后按 Tab → 补出完整参数模板（命令行已有参数时只提示 --xxx= 选项）

# 本文件与 bootstrap.js 同目录，安装到全局 node_modules 后同样有效
$script:DeployKitBin = Join-Path $PSScriptRoot 'bootstrap.js'

if (-not (Test-Path $script:DeployKitBin)) {
    Write-Warning "deploy-kit: 未找到 $script:DeployKitBin，请重新执行 npm i -g @wujiabao/deploy-kit-cli 或 deploy-kit --install-completion"
}

$script:DeployKitCompleter = {
    param($wordToComplete, $commandAst, $cursorPosition)

    # 补全的是“命令名后面的参数”，不要带 deploy-kit 本身，否则会重复插入命令名
    $template = '--dist=dist --repo=../server --target=../server/public --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public'
    $flags = @(
        '--cwd=',
        '--dist=',
        '--build=',
        '--repo=',
        '--target=',
        '--tracked=',
        '--source=',
        '--source-paths=',
        '--host=',
        '--user=',
        '--pass=',
        '--remote=',
        '--force',
        '--v',
        '-v',
        '--version',
        '--print',
        '--copy',
        '--install-completion',
        '--help'
    )

    # 命令行里是否已经带了参数
    $hasArgs = $null -ne $commandAst -and $commandAst.CommandElements.Count -gt 1

    $results = if ([string]::IsNullOrWhiteSpace($wordToComplete)) {
        if ($hasArgs) { $flags } else { @($template) + $flags }
    }
    else {
        $flags | Where-Object { $_ -like "$wordToComplete*" }
    }

    $results | ForEach-Object {
        [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
    }
}

# Tab 补全命令名时会带出扩展名，所以三个名字都注册一遍
foreach ($name in @('deploy-kit', 'deploy-kit.ps1', 'deploy-kit.cmd')) {
    Register-ArgumentCompleter -Native -CommandName $name -ScriptBlock $script:DeployKitCompleter
}

# 用函数包一层：Tab 补全时得到不带扩展名的 deploy-kit（否则会补成 deploy-kit.ps1 / deploy-kit.cmd）
# 函数体里写死当前 bootstrap.js 的绝对路径，保证 npm 全局安装后也能直接执行
$funcText = @'
function global:deploy-kit {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
    node '__BIN__' @Rest
}
'@
. ([scriptblock]::Create($funcText.Replace('__BIN__', $script:DeployKitBin)))
