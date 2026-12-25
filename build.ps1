param(
    [string]$Reference = $env:GALAXY_REFERENCE,
    [string]$DeliverablesDir = '',
    [switch]$SkipAudio,
    [switch]$SkipRender,
    [switch]$SkipQA
)

# One-command rebuild for 星际双规 · 代码复刻.
# Requirements: Python 3.10+ (pip install -r render/requirements.txt), ffmpeg/ffprobe, Google Chrome.
# The reference clip is NOT shipped with this repository. It is only needed for QA / comparison:
#     .\build.ps1 -Reference 'D:\footage\星际双规.mp4'
#     # or place it at reference\星际双规.mp4, or set $env:GALAXY_REFERENCE
# By default all generated files stay inside the project. Pass -DeliverablesDir to copy
# the final MP4, comparison sheet and comparison video to a delivery folder.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root

if (-not $Reference) {
    $candidate = Join-Path $root 'reference\星际双规.mp4'
    if (Test-Path -LiteralPath $candidate) { $Reference = (Resolve-Path -LiteralPath $candidate).Path }
}
if ($Reference -and -not (Test-Path -LiteralPath $Reference)) { throw "Reference clip not found: $Reference" }

if (-not $SkipAudio) {
    Write-Host '[1/5] Synthesising soundtrack...'
    python render\synth_audio.py
    if ($LASTEXITCODE -ne 0) { throw 'Audio synthesis failed' }
}

if (-not $SkipRender) {
    Write-Host '[2/5] Rendering 133 WebGL frames...'
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'frames') | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $root 'frames') -Filter 'f_*.png' -File -ErrorAction SilentlyContinue | Remove-Item -Force
    python render\render_frames.py --out-dir (Join-Path $root 'frames') --prefix f_
    if ($LASTEXITCODE -ne 0) { throw 'Frame rendering failed' }
}

Write-Host '[3/5] Encoding H.264 + AAC...'
New-Item -ItemType Directory -Force -Path (Join-Path $root 'output') | Out-Null
$outFile = Join-Path $root 'output\星际双规_代码复刻.mp4'
ffmpeg -hide_banner -loglevel error -y `
    -framerate 20 -start_number 1 -i (Join-Path $root 'frames\f_%04d.png') `
    -i (Join-Path $root 'audio\soundtrack.wav') `
    -map 0:v:0 -map 1:a:0 `
    -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -profile:v high -level 3.1 `
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -r 20 `
    -c:a aac -b:a 192k -ar 44100 -ac 2 -movflags +faststart `
    -metadata title='星际双规 · 代码复刻' `
    -metadata comment='Procedurally recreated with WebGL2 + pure-code audio synthesis' `
    $outFile
if ($LASTEXITCODE -ne 0) { throw 'ffmpeg encode failed' }
Write-Host "  -> $outFile"

if (-not $SkipQA) {
    Write-Host '[4/5] QA...'
    if ($Reference) {
        python render\qa.py --output $outFile --reference $Reference
    } else {
        python render\qa.py --output $outFile
    }
    if ($LASTEXITCODE -ne 0) { throw 'QA failed' }
}

if (-not $Reference) {
    Write-Host '[5/5] No reference clip; skipped comparison sheet/video (set -Reference or GALAXY_REFERENCE to enable).'
} else {
    Write-Host '[5/5] Updating comparison sheet / side-by-side video...'
    python render\make_comparison.py --source $Reference --recreation $outFile
    if ($LASTEXITCODE -ne 0) { throw 'Comparison generation failed' }
}

if ($DeliverablesDir) {
    New-Item -ItemType Directory -Force -Path $DeliverablesDir | Out-Null
    Copy-Item -LiteralPath $outFile -Destination (Join-Path $DeliverablesDir '星际双规_代码复刻.mp4') -Force
    if ($Reference) {
        Copy-Item -LiteralPath (Join-Path $root 'docs\comparison.jpg') -Destination (Join-Path $DeliverablesDir '星际双规_复刻对比.jpg') -Force
        Copy-Item -LiteralPath (Join-Path $root 'docs\comparison_side_by_side.mp4') -Destination (Join-Path $DeliverablesDir '星际双规_复刻对比.mp4') -Force
    }
    Write-Host "  deliverables copied to $DeliverablesDir"
}
Write-Host 'Done.'
