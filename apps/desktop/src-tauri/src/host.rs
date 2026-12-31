use serde::Serialize;
use std::{
    fs,
    io::{Read, Write},
    net::{IpAddr, SocketAddr, TcpStream, UdpSocket},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};
use tauri::{AppHandle, Manager, State};

/// 主机服务监听的固定端口，与前端连接地址、局域网共享说明保持一致。
pub const HOST_PORT: u16 = 8787;
const LISTEN_ADDR: &str = "0.0.0.0:8787";
const MARKER_FILE: &str = ".host-mode";

#[derive(Clone)]
pub struct HostState {
    inner: Arc<Mutex<HostInner>>,
}

impl HostState {
    pub fn new() -> Self {
        Self { inner: Arc::new(Mutex::new(HostInner::default())) }
    }

    fn lock(&self) -> Result<MutexGuard<'_, HostInner>, String> {
        self.inner.lock().map_err(|_| "主机状态不可用".to_string())
    }
}

#[derive(Default)]
struct HostInner {
    child: Option<Child>,
    #[cfg(windows)]
    job: Option<winjob::Job>,
    last_error: Option<String>,
}

/// 返回给前端的唯一主机状态出口，字段与 `src/host.ts` 的 `HostStatus` 对应。
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct HostStatus {
    pub supported: bool,
    pub enabled: bool,
    pub running: bool,
    pub port: u16,
    pub token: String,
    pub local_url: String,
    pub lan_urls: Vec<String>,
    pub log_path: String,
    pub error: Option<String>,
}

fn data_root(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os("DEWU_DATA") {
        if !dir.is_empty() {
            return Ok(PathBuf::from(dir));
        }
    }
    app.path()
        .document_dir()
        .map(|dir| dir.join("得物工作台").join("data"))
        .map_err(|e| format!("无法确定数据目录：{e}"))
}

fn marker_path(root: &Path) -> PathBuf {
    root.join(MARKER_FILE)
}

fn token_for(root: &Path) -> Result<String, String> {
    let file = root.join(".access-token");
    if let Ok(existing) = fs::read_to_string(&file) {
        let token = existing.trim();
        if !token.is_empty() {
            return Ok(token.to_string());
        }
    }
    let token = random_hex(24)?;
    fs::write(&file, &token).map_err(|e| format!("无法写入访问凭据：{e}"))?;
    Ok(token)
}

#[cfg(windows)]
fn random_hex(bytes: usize) -> Result<String, String> {
    #[link(name = "bcrypt")]
    unsafe extern "system" {
        fn BCryptGenRandom(algorithm: *mut std::ffi::c_void, buffer: *mut u8, len: u32, flags: u32) -> i32;
    }
    const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;
    let mut buf = vec![0u8; bytes];
    let status = unsafe {
        BCryptGenRandom(std::ptr::null_mut(), buf.as_mut_ptr(), buf.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG)
    };
    if status != 0 {
        return Err("无法生成访问凭据".to_string());
    }
    Ok(buf.iter().map(|b| format!("{b:02x}")).collect())
}

#[cfg(not(windows))]
fn random_hex(_bytes: usize) -> Result<String, String> {
    Err("主机模式仅支持 Windows".to_string())
}

fn server_exe(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(dir) = app.path().resource_dir() {
        candidates.push(dir.join("host").join("dewu-server.exe"));
        candidates.push(dir.join("resources").join("host").join("dewu-server.exe"));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("host").join("dewu-server.exe"),
    );
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("host").join("dewu-server.exe"));
            candidates.push(dir.join("dewu-server.exe"));
        }
    }
    candidates.into_iter().find(|path| path.is_file())
}

/// 通过 UDP 路由探测本机默认出口网卡的 IPv4，不发送任何数据包。
fn lan_addresses() -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for target in ["8.8.8.8:80", "192.168.0.1:80", "10.0.0.1:80", "172.16.0.1:80"] {
        let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else { continue };
        if socket.connect(target).is_err() {
            continue;
        }
        let Ok(local) = socket.local_addr() else { continue };
        let IpAddr::V4(ip) = local.ip() else { continue };
        if ip.is_loopback() || ip.is_link_local() || ip.is_unspecified() {
            continue;
        }
        let text = ip.to_string();
        // 排除常见虚拟网卡/代理网段的地址段。
        let virtual_range = text.starts_with("198.18.") || text.starts_with("198.19.") || text.starts_with("100.64.");
        if !virtual_range && !found.contains(&text) {
            found.push(text);
        }
    }
    found
}

fn port_busy() -> bool {
    TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], HOST_PORT)), Duration::from_millis(300)).is_ok()
}

fn health_ok(token: &str) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], HOST_PORT));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(400)) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
    let request = format!(
        "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{HOST_PORT}\r\nx-dewu-token: {token}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut response = Vec::new();
    let mut chunk = [0u8; 128];
    while response.len() < 64 {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => response.extend_from_slice(&chunk[..n]),
            Err(_) => break,
        }
    }
    let head = String::from_utf8_lossy(&response);
    head.starts_with("HTTP/1.1 200") || head.starts_with("HTTP/1.0 200")
}

fn tail_log(path: &Path) -> String {
    let Ok(text) = fs::read_to_string(path) else { return String::new() };
    let lines: Vec<&str> = text.lines().filter(|line| !line.trim().is_empty()).collect();
    let start = lines.len().saturating_sub(2);
    lines[start..].join("；").trim().chars().take(240).collect()
}

fn stop_locked(inner: &mut HostInner) {
    // 先关闭 Job Object，子进程随句柄关闭被系统结束。
    #[cfg(windows)]
    {
        inner.job = None;
    }
    if let Some(mut child) = inner.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn build_status(app: &AppHandle, inner: &mut HostInner) -> HostStatus {
    let mut status = HostStatus {
        supported: cfg!(windows),
        port: HOST_PORT,
        local_url: format!("http://127.0.0.1:{HOST_PORT}"),
        ..Default::default()
    };
    let Ok(root) = data_root(app) else { return status };
    status.log_path = root.join("host.log").display().to_string();
    status.token = token_for(&root).unwrap_or_default();
    status.enabled = marker_path(&root).is_file();
    if let Some(child) = inner.child.as_mut() {
        match child.try_wait() {
            Ok(Some(code)) => {
                inner.child = None;
                if inner.last_error.is_none() {
                    inner.last_error = Some(format!("主机服务已退出（{code}）"));
                }
            }
            Ok(None) => {}
            Err(_) => {}
        }
    }
    status.running = inner.child.is_some() && health_ok(&status.token);
    if status.enabled {
        status.lan_urls = lan_addresses().into_iter().map(|ip| format!("http://{ip}:{HOST_PORT}")).collect();
    }
    status.error = inner.last_error.clone();
    status
}

fn status(app: &AppHandle, state: &HostState) -> Result<HostStatus, String> {
    let mut inner = state.lock()?;
    Ok(build_status(app, &mut inner))
}

fn enable_inner(app: &AppHandle, state: &HostState) -> Result<HostStatus, String> {
    if !cfg!(windows) {
        return Err("主机模式仅支持 Windows".to_string());
    }
    let mut inner = state.lock()?;
    let root = data_root(app)?;
    fs::create_dir_all(&root).map_err(|e| format!("无法创建数据目录：{e}"))?;
    let token = token_for(&root)?;
    if let Some(child) = inner.child.as_mut() {
        let still_alive = matches!(child.try_wait(), Ok(None));
        if !still_alive {
            inner.child = None;
            #[cfg(windows)]
            {
                inner.job = None;
            }
        } else if health_ok(&token) {
            let _ = fs::write(marker_path(&root), "1");
            inner.last_error = None;
            return Ok(build_status(app, &mut inner));
        }
    }
    if port_busy() {
        return Err(format!("端口 {HOST_PORT} 已被其他程序占用，请先关闭占用该端口的程序"));
    }
    let exe = server_exe(app).ok_or_else(|| "未找到内置的主机服务程序（dewu-server.exe）".to_string())?;
    let log_path = root.join("host.log");
    let log = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|e| format!("无法写入主机日志：{e}"))?;
    let log_err = log.try_clone().map_err(|e| format!("无法写入主机日志：{e}"))?;
    let mut cmd = Command::new(&exe);
    cmd.current_dir(&root)
        .env("DEWU_DATA", &root)
        .env("DEWU_TOKEN", &token)
        .env("DEWU_LISTEN", LISTEN_ADDR)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(log_err));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let child = cmd.spawn().map_err(|e| format!("无法启动主机服务：{e}"))?;
    #[cfg(windows)]
    {
        inner.job = winjob::Job::create().map(|job| {
            job.set_kill_on_close();
            let _ = job.assign(&child);
            job
        });
    }
    inner.child = Some(child);
    inner.last_error = None;
    let mut healthy = false;
    for _ in 0..40 {
        std::thread::sleep(Duration::from_millis(100));
        if health_ok(&token) {
            healthy = true;
            break;
        }
        if let Some(child) = inner.child.as_mut() {
            if matches!(child.try_wait(), Ok(Some(_))) {
                break;
            }
        }
    }
    if !healthy {
        stop_locked(&mut inner);
        let tail = tail_log(&log_path);
        let message = if tail.is_empty() {
            "主机服务启动失败，请查看 host.log".to_string()
        } else {
            format!("主机服务启动失败：{tail}")
        };
        return Err(message);
    }
    fs::write(marker_path(&root), "1").map_err(|e| format!("无法保存主机模式状态：{e}"))?;
    Ok(build_status(app, &mut inner))
}

fn enable(app: &AppHandle, state: &HostState) -> Result<HostStatus, String> {
    match enable_inner(app, state) {
        Ok(status) => Ok(status),
        Err(message) => {
            if let Ok(mut inner) = state.lock() {
                inner.last_error = Some(message.clone());
            }
            Err(message)
        }
    }
}

fn disable_inner(app: &AppHandle, state: &HostState) -> Result<HostStatus, String> {
    let mut inner = state.lock()?;
    stop_locked(&mut inner);
    let root = data_root(app)?;
    let _ = fs::remove_file(marker_path(&root));
    inner.last_error = None;
    Ok(build_status(app, &mut inner))
}

/// 应用启动时恢复上次开启的主机模式。
pub fn resume(app: &AppHandle, state: &HostState) {
    let Ok(root) = data_root(app) else { return };
    if marker_path(&root).is_file() {
        let _ = enable(app, state);
    }
}

/// 应用退出时结束主机服务子进程。
pub fn shutdown(state: &State<'_, HostState>) {
    if let Ok(mut inner) = state.lock() {
        stop_locked(&mut inner);
    }
}

#[tauri::command]
pub async fn host_status(app: AppHandle, state: State<'_, HostState>) -> Result<HostStatus, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || status(&app, &state))
        .await
        .map_err(|e| format!("主机状态查询失败：{e}"))?
}

#[tauri::command]
pub async fn host_enable(app: AppHandle, state: State<'_, HostState>) -> Result<HostStatus, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || enable(&app, &state))
        .await
        .map_err(|e| format!("主机模式启动失败：{e}"))?
}

#[tauri::command]
pub async fn host_disable(app: AppHandle, state: State<'_, HostState>) -> Result<HostStatus, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || disable_inner(&app, &state))
        .await
        .map_err(|e| format!("主机模式关闭失败：{e}"))?
}

#[cfg(windows)]
mod winjob {
    use std::{ffi::c_void, os::windows::io::AsRawHandle, process::Child, ptr};

    type Handle = *mut c_void;

    #[repr(C)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    struct JobBasicLimit {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    struct JobExtendedLimit {
        basic_limit_information: JobBasicLimit,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateJobObjectW(attributes: *mut c_void, name: *const u16) -> Handle;
        fn SetInformationJobObject(job: Handle, class: u32, info: *const c_void, len: u32) -> i32;
        fn AssignProcessToJobObject(job: Handle, process: Handle) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
    }

    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: u32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;

    pub struct Job(Handle);

    unsafe impl Send for Job {}

    impl Job {
        pub fn create() -> Option<Job> {
            let handle = unsafe { CreateJobObjectW(ptr::null_mut(), ptr::null()) };
            if handle.is_null() { None } else { Some(Job(handle)) }
        }

        pub fn set_kill_on_close(&self) -> bool {
            let mut info: JobExtendedLimit = unsafe { std::mem::zeroed() };
            info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            unsafe {
                SetInformationJobObject(
                    self.0,
                    JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                    &info as *const JobExtendedLimit as *const c_void,
                    std::mem::size_of::<JobExtendedLimit>() as u32,
                ) != 0
            }
        }

        pub fn assign(&self, child: &Child) -> bool {
            unsafe { AssignProcessToJobObject(self.0, child.as_raw_handle() as Handle) != 0 }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn random_token_is_long_enough_for_lan() {
        let token = random_hex(24).unwrap();
        assert_eq!(token.len(), 48);
        assert!(token.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[cfg(windows)]
    #[test]
    fn job_kills_child_when_closed() {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new("cmd.exe");
        cmd.args(["/C", "ping", "-n", "30", "127.0.0.1"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000);
        let mut child = cmd.spawn().unwrap();
        let job = winjob::Job::create().unwrap();
        assert!(job.set_kill_on_close());
        assert!(job.assign(&child));
        drop(job);
        let deadline = std::time::Instant::now() + Duration::from_secs(3);
        let mut exited = false;
        while std::time::Instant::now() < deadline {
            if matches!(child.try_wait(), Ok(Some(_))) {
                exited = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        if !exited {
            let _ = child.kill();
            let _ = child.wait();
        }
        assert!(exited, "关闭 Job Object 后子进程应被结束");
    }
}
