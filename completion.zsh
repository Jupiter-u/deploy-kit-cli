# deploy-kit 的 zsh Tab 补全（macOS 默认 shell 使用）
# 启用方式（任选其一）：
#   1) deploy-kit --install-completion   自动写入 ~/.zshrc（会替换指向旧路径的引用行）
#   2) 手动在 ~/.zshrc 里加一行：[ -f <本文件完整路径> ] && . <本文件完整路径>
# 效果：
#   1) 输入 deploy-kit 后按 Tab → 补出完整参数模板
#   2) 已输入部分参数时按 Tab → 只补 --xxx= 选项

# 未启用补全系统时先初始化一次；-i 忽略不安全目录告警，避免打断 shell 启动
if (( ! $+functions[compdef] )); then
  autoload -Uz compinit && compinit -i
fi

_deploy_kit() {
  local -a template value_flags plain_flags
  template=(
    '--dist=dist --repo=../server --target=../server/public --host=SERVER_IP --user=SSH_USER --pass=SSH_PASS --remote=/var/www/PROJECT/public'
  )
  value_flags=(
    '--cwd=' '--dist=' '--build=' '--repo=' '--target=' '--tracked='
    '--source=' '--source-paths='
    '--host=' '--user=' '--pass=' '--remote='
  )
  plain_flags=(
    '--force' '--v' '--version' '--print' '--copy' '--install-completion' '--help'
  )

  # 还没输入任何参数时给出整段模板
  if (( CURRENT == 2 )) && [[ -z $PREFIX ]]; then
    compadd -Q -- $template
  fi
  # --xxx= 结尾的候选补完不追加空格，方便直接接着输值
  compadd -S '' -- $value_flags
  compadd -- $plain_flags
}

compdef _deploy_kit deploy-kit
