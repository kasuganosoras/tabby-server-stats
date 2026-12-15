export interface GpuStats {
    count: number
    util: number
    memUsed: number   // MiB, summed over all GPUs
    memTotal: number  // MiB, summed over all GPUs
    temp: number      // °C, hottest GPU
    name: string
}

export const EMPTY_GPU: GpuStats = { count: 0, util: 0, memUsed: 0, memTotal: 0, temp: 0, name: '' }

// Prints one line: "TABBY-GPU <count> <avgUtil> <memUsedMiB> <memTotalMiB> <maxTemp> <name>".
// NVIDIA via nvidia-smi, AMD via amdgpu sysfs; count 0 means no GPU, so the UI hides the block.
// "TABBY-GPU-ERR" means nvidia-smi exists but gave nothing (timeout, driver busy): keep the last value.
export const GPU_STATS_COMMAND = [
    'T=""; command -v timeout >/dev/null 2>&1 && T="timeout 3"',
    'g=""; nv=""',
    'if command -v nvidia-smi >/dev/null 2>&1; then',
    'nv=1',
    `g=$($T nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu,name --format=csv,noheader,nounits 2>/dev/null | awk -F', *' 'NF >= 5 {n++; u+=$1+0; mu+=$2; mt+=$3; if ($4+0 > t) t=$4+0; if (nm == "") nm=$5} END {if (n) printf "%d %.1f %.0f %.0f %.0f %s", n, u/n, mu, mt, t, nm}')`,
    'fi',
    'if [ -z "$g" ]; then',
    `g=$(for c in /sys/class/drm/card*; do case "\${c##*/}" in *-*) continue;; esac; d="$c/device"; [ -r "$d/gpu_busy_percent" ] || continue; b=$(cat "$d/gpu_busy_percent" 2>/dev/null); mu=$(cat "$d/mem_info_vram_used" 2>/dev/null); mt=$(cat "$d/mem_info_vram_total" 2>/dev/null); t=$(cat "$d"/hwmon/hwmon*/temp1_input 2>/dev/null | head -n1); echo "\${b:-0} \${mu:-0} \${mt:-0} \${t:-0}"; done | awk '{n++; u+=$1; mu+=$2/1048576; mt+=$3/1048576; if ($4/1000 > t) t=$4/1000} END {if (n) printf "%d %.1f %.0f %.0f %.0f AMD Radeon", n, u/n, mu, mt, t}')`,
    'fi',
    'if [ -z "$g" ] && [ -n "$nv" ]; then echo "TABBY-GPU-ERR"; else echo "TABBY-GPU ${g:-0 0 0 0 0}"; fi',
].join('\n')

const GPU_LINE = /TABBY-GPU (\d+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)(?: ([^\r\n]*))?\r?\n/

/** Returns null while the GPU line has not fully arrived in the buffer yet. */
export function parseGpuLine (buffer: string): GpuStats | null {
    const m = buffer.match(GPU_LINE)
    if (!m) {
        return null
    }
    const count = parseInt(m[1], 10) || 0
    if (!count) {
        return { ...EMPTY_GPU }
    }
    return {
        count,
        util: Math.min(100, parseFloat(m[2]) || 0),
        memUsed: parseFloat(m[3]) || 0,
        memTotal: parseFloat(m[4]) || 0,
        temp: parseFloat(m[5]) || 0,
        name: (m[6] || '').trim(),
    }
}

export function formatMiB (mib: number): string {
    return mib >= 1024 ? `${(mib / 1024).toFixed(mib >= 10240 ? 0 : 1)}G` : `${Math.round(mib)}M`
}
