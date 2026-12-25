# reference/ — 原片放这里（不随仓库分发）

这个目录只用于本地核对 / 对比，**原片 `星际双规.mp4` 不包含在本仓库里**。

把用户自己提供的参考短片放到：

```text
reference/星际双规.mp4
```

或者不放入仓库，直接用参数 / 环境变量指定任意位置：

```powershell
.\build.ps1 -Reference 'D:\footage\星际双规.mp4'
# 或
$env:GALAXY_REFERENCE = 'D:\footage\星际双规.mp4'
.\build.ps1
```

`reference/*` 已被 `.gitignore` 排除（只有本说明文件会提交）。没有原片也能完整重建成片：
`build.ps1` 会跳过与原片的 QA 对照和对比素材，只输出主成片与自有统计。
