import asyncio
import datetime
import os
import platform
import socket
import time
from pathlib import Path
from typing import Any, Dict, List

import psutil
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="Linux OS Performance Monitor",
    description="Aplikasi monitoring kinerja sistem operasi Linux secara real-time berbasis web.",
    version="1.0.0",
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class ThresholdConfig(BaseModel):
    cpu_percent: float = Field(default=80.0, ge=10.0, le=100.0)
    ram_percent: float = Field(default=85.0, ge=10.0, le=100.0)
    disk_percent: float = Field(default=90.0, ge=10.0, le=100.0)


# Konfigurasi batas peringatan (bisa diubah dari dashboard)
thresholds = ThresholdConfig()


def format_uptime(seconds: float) -> str:
    total = int(seconds)
    days, rem = divmod(total, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, secs = divmod(rem, 60)
    parts = []
    if days > 0:
        parts.append(f"{days} hari")
    if hours > 0 or days > 0:
        parts.append(f"{hours} jam")
    parts.append(f"{minutes} mnt")
    parts.append(f"{secs} dtk")
    return " ".join(parts)


def get_os_pretty_name() -> str:
    os_release = Path("/etc/os-release")
    if os_release.exists():
        try:
            for line in os_release.read_text(encoding="utf-8", errors="ignore").splitlines():
                if line.startswith("PRETTY_NAME="):
                    return line.split("=", 1)[1].strip().strip('"')
        except OSError:
            pass
    return f"{platform.system()} {platform.release()}"


def collect_system_info() -> Dict[str, Any]:
    boot_time = psutil.boot_time()
    uptime_sec = max(0.0, time.time() - boot_time)
    try:
        load_1, load_5, load_15 = os.getloadavg()
        load_avg = [round(load_1, 2), round(load_5, 2), round(load_15, 2)]
    except (AttributeError, OSError):
        load_avg = [0.0, 0.0, 0.0]

    return {
        "hostname": socket.gethostname(),
        "os_name": get_os_pretty_name(),
        "kernel": platform.release(),
        "architecture": platform.machine(),
        "cpu_cores_physical": psutil.cpu_count(logical=False) or 1,
        "cpu_cores_logical": psutil.cpu_count(logical=True) or 1,
        "boot_time": datetime.datetime.fromtimestamp(boot_time).strftime("%Y-%m-%d %H:%M:%S"),
        "uptime": format_uptime(uptime_sec),
        "load_avg": load_avg,
    }


def collect_storage() -> List[Dict[str, Any]]:
    ignored_fstypes = {
        "squashfs",
        "tmpfs",
        "devtmpfs",
        "overlay",
        "proc",
        "sysfs",
        "cgroup",
        "cgroup2",
        "mqueue",
        "devpts",
        "autofs",
        "debugfs",
        "tracefs",
        "securityfs",
        "pstore",
        "fusectl",
        "configfs",
    }
    disks: List[Dict[str, Any]] = []
    seen_mounts = set()

    for part in psutil.disk_partitions(all=False):
        if part.fstype in ignored_fstypes or part.mountpoint in seen_mounts:
            continue
        try:
            usage = psutil.disk_usage(part.mountpoint)
        except (PermissionError, OSError):
            continue
        if usage.total == 0:
            continue
        seen_mounts.add(part.mountpoint)
        disks.append(
            {
                "device": part.device,
                "mountpoint": part.mountpoint,
                "fstype": part.fstype,
                "total_gb": round(usage.total / (1024**3), 2),
                "used_gb": round(usage.used / (1024**3), 2),
                "free_gb": round(usage.free / (1024**3), 2),
                "percent": round(usage.percent, 1),
            }
        )

    # Fallback jika container/Linux hanya memunculkan root lewat disk_usage("/")
    if not disks:
        try:
            usage = psutil.disk_usage("/")
            disks.append(
                {
                    "device": "rootfs",
                    "mountpoint": "/",
                    "fstype": "linux",
                    "total_gb": round(usage.total / (1024**3), 2),
                    "used_gb": round(usage.used / (1024**3), 2),
                    "free_gb": round(usage.free / (1024**3), 2),
                    "percent": round(usage.percent, 1),
                }
            )
        except OSError:
            pass

    return disks


def collect_processes(limit: int = 25) -> List[Dict[str, Any]]:
    procs: List[Dict[str, Any]] = []
    attrs = ["pid", "name", "username", "status", "cpu_percent", "memory_percent", "memory_info"]

    for proc in psutil.process_iter(attrs=attrs):
        try:
            info = proc.info
            mem_info = info.get("memory_info")
            rss_mb = round(mem_info.rss / (1024**2), 1) if mem_info else 0.0
            procs.append(
                {
                    "pid": info.get("pid", 0),
                    "name": info.get("name") or "unknown",
                    "username": info.get("username") or "-",
                    "status": info.get("status") or "-",
                    "cpu_percent": round(info.get("cpu_percent") or 0.0, 1),
                    "memory_percent": round(info.get("memory_percent") or 0.0, 1),
                    "memory_mb": rss_mb,
                }
            )
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue

    procs.sort(key=lambda item: (item["cpu_percent"], item["memory_percent"]), reverse=True)
    return procs[:limit]


def collect_metrics() -> Dict[str, Any]:
    cpu_total = round(psutil.cpu_percent(interval=None), 1)
    cpu_per_core = [round(c, 1) for c in psutil.cpu_percent(interval=None, percpu=True)]
    cpu_freq = psutil.cpu_freq()

    vm = psutil.virtual_memory()
    swap = psutil.swap_memory()
    disks = collect_storage()
    processes = collect_processes(limit=30)
    net = psutil.net_io_counters()

    alerts: List[Dict[str, Any]] = []
    now_str = datetime.datetime.now().strftime("%H:%M:%S")

    if cpu_total >= thresholds.cpu_percent:
        alerts.append(
            {
                "type": "cpu",
                "level": "danger" if cpu_total >= 95 else "warning",
                "message": f"Penggunaan CPU tinggi: {cpu_total}% (batas {thresholds.cpu_percent}%)",
                "time": now_str,
            }
        )

    if vm.percent >= thresholds.ram_percent:
        alerts.append(
            {
                "type": "ram",
                "level": "danger" if vm.percent >= 95 else "warning",
                "message": f"Penggunaan RAM tinggi: {round(vm.percent, 1)}% (batas {thresholds.ram_percent}%)",
                "time": now_str,
            }
        )

    for disk in disks:
        if disk["percent"] >= thresholds.disk_percent:
            alerts.append(
                {
                    "type": "disk",
                    "level": "danger" if disk["percent"] >= 95 else "warning",
                    "message": (
                        f"Penyimpanan {disk['mountpoint']} hampir penuh: "
                        f"{disk['percent']}% (batas {thresholds.disk_percent}%)"
                    ),
                    "time": now_str,
                }
            )

    return {
        "timestamp": now_str,
        "system": collect_system_info(),
        "cpu": {
            "percent": cpu_total,
            "per_core": cpu_per_core,
            "freq_mhz": round(cpu_freq.current, 0) if cpu_freq else None,
        },
        "memory": {
            "total_gb": round(vm.total / (1024**3), 2),
            "used_gb": round(vm.used / (1024**3), 2),
            "available_gb": round(vm.available / (1024**3), 2),
            "percent": round(vm.percent, 1),
            "swap_total_gb": round(swap.total / (1024**3), 2),
            "swap_used_gb": round(swap.used / (1024**3), 2),
            "swap_percent": round(swap.percent, 1),
        },
        "storage": disks,
        "network": {
            "bytes_sent_mb": round(net.bytes_sent / (1024**2), 2) if net else 0.0,
            "bytes_recv_mb": round(net.bytes_recv / (1024**2), 2) if net else 0.0,
        },
        "processes": processes,
        "process_count": len(psutil.pids()),
        "thresholds": thresholds.model_dump(),
        "alerts": alerts,
    }


@app.on_event("startup")
def warm_up_psutil() -> None:
    # Inisialisasi awal agar pembacaan cpu_percent pertama akurat
    psutil.cpu_percent(interval=None)
    psutil.cpu_percent(interval=None, percpu=True)


@app.get("/")
def serve_dashboard() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/metrics")
def get_metrics_snapshot() -> Dict[str, Any]:
    return collect_metrics()


@app.get("/api/thresholds")
def get_thresholds() -> ThresholdConfig:
    return thresholds


@app.post("/api/thresholds")
def update_thresholds(config: ThresholdConfig) -> Dict[str, Any]:
    global thresholds
    thresholds = config
    return {"status": "ok", "thresholds": thresholds.model_dump()}


@app.websocket("/ws/metrics")
async def websocket_metrics(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        while True:
            payload = await asyncio.to_thread(collect_metrics)
            await websocket.send_json(payload)
            await asyncio.sleep(2)
    except WebSocketDisconnect:
        return
    except Exception:
        await websocket.close()
