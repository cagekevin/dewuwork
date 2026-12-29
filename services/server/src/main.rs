mod render;
use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
    SqlitePool,
};
use std::{path::PathBuf, sync::Arc, time::Duration};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

#[derive(Clone)]
struct App {
    db: SqlitePool,
    root: Arc<PathBuf>,
    scan_lock: Arc<tokio::sync::Mutex<()>>,
    token: Option<Arc<String>>,
}
type Api<T> = Result<T, Failure>;
struct Failure(StatusCode, String);
impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error": self.1}))).into_response()
    }
}
impl From<anyhow::Error> for Failure {
    fn from(e: anyhow::Error) -> Self {
        eprintln!("{e:#}");
        Self(StatusCode::INTERNAL_SERVER_ERROR, e.to_string())
    }
}
fn bad(s: &str) -> Failure {
    Failure(StatusCode::BAD_REQUEST, s.into())
}
fn missing() -> Failure {
    Failure(StatusCode::NOT_FOUND, "记录不存在".into())
}
fn id() -> String {
    Uuid::new_v4().to_string()
}
#[derive(Serialize, Deserialize)]
struct Asset {
    id: String,
    library: String,
    barcode: String,
    name: String,
    url: String,
    archived: bool,
}
#[derive(Deserialize, Default)]
struct Search {
    q: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Save {
    code: String,
    barcode: String,
    details: String,
    version: i64,
    template: Value,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Export {
    code: String,
    version: i64,
    request_id: String,
    format: String,
    size: u32,
}
#[derive(Deserialize)]
struct ProductQuery {
    code: Option<String>,
    q: Option<String>,
}

async fn scan(app: &App) -> anyhow::Result<usize> {
    use sha2::{Digest, Sha256};
    use std::collections::{HashMap, HashSet};
    let _guard = app.scan_lock.lock().await;
    let dir = app.root.join("assets");
    let previous: Vec<(String, String, String, String, String, String)> =
        sqlx::query_as("SELECT id,path,fingerprint,object_name,stamp,library FROM assets")
            .fetch_all(&app.db)
            .await?;
    let by_path: HashMap<_, _> = previous.iter().map(|r| (r.1.clone(), r)).collect();
    let mut files = Vec::new();
    for lib in std::fs::read_dir(&dir)? {
        let lib = lib?;
        if !lib.file_type()?.is_dir() {
            continue;
        }
        let library = lib.file_name().to_string_lossy().into_owned();
        for file in std::fs::read_dir(lib.path())? {
            let file = file?;
            if !file.file_type()?.is_file() {
                continue;
            }
            let path = file.path();
            let ext = path
                .extension()
                .and_then(|v| v.to_str())
                .unwrap_or("")
                .to_lowercase();
            if !["png", "jpg", "jpeg", "webp"].contains(&ext.as_str()) {
                continue;
            }
            let stem = path.file_stem().unwrap_or_default().to_string_lossy();
            let Some((barcode, name)) = stem.split_once('_') else {
                continue;
            };
            if barcode.is_empty() || name.is_empty() {
                continue;
            }
            let meta = file.metadata()?;
            let stamp = format!(
                "{}:{}",
                meta.len(),
                meta.modified()?
                    .duration_since(std::time::UNIX_EPOCH)?
                    .as_nanos()
            );
            let rel = path.strip_prefix(&dir)?.to_string_lossy().into_owned();
            let barcode = barcode.to_owned();
            let name = name.to_owned();
            files.push((path, rel, library.clone(), barcode, name, ext, stamp));
        }
    }
    let existing: HashSet<String> = files.iter().map(|f| f.1.clone()).collect();
    let mut used = HashSet::new();
    let mut found = Vec::new();
    let mut replaced = Vec::new();
    for (path, rel, library, barcode, name, ext, stamp) in files {
        let old = by_path.get(&rel).copied();
        let (fingerprint, object_name) = if let Some(r) =
            old.filter(|r| r.4 == stamp && app.root.join("objects").join(&r.3).is_file())
        {
            (r.2.clone(), r.3.clone())
        } else {
            let bytes = match std::fs::read(&path) {
                Ok(b) => b,
                Err(_) => continue,
            };
            if image::guess_format(&bytes).is_err()
                || image::ImageReader::open(&path)?
                    .with_guessed_format()?
                    .into_dimensions()
                    .is_err()
            {
                continue;
            }
            let hash = format!("{:x}", Sha256::digest(&bytes));
            let object = format!("{hash}.{ext}");
            let dest = app.root.join("objects").join(&object);
            if !dest.exists() {
                let tmp = app.root.join("staging").join(id());
                std::fs::write(&tmp, &bytes)?;
                std::fs::rename(&tmp, &dest)?;
            }
            (hash, object)
        };
        if let Some(r) = old.filter(|r| r.2 != fingerprint) {
            replaced.push((r.0.clone(), r.1.clone()));
        }
        let matched = old.filter(|r| r.2 == fingerprint).or_else(|| {
            let candidates: Vec<_> = previous
                .iter()
                .filter(|r| r.2 == fingerprint && !existing.contains(&r.1) && !used.contains(&r.0))
                .collect();
            if candidates.len() == 1 {
                Some(candidates[0])
            } else {
                None
            }
        });
        let aid = matched.map(|r| r.0.clone()).unwrap_or_else(id);
        used.insert(aid.clone());
        found.push((
            aid,
            rel,
            library,
            barcode,
            name,
            fingerprint,
            object_name,
            stamp,
        ));
    }
    let mut tx = app.db.begin().await?;
    sqlx::query("UPDATE assets SET present=0")
        .execute(&mut *tx)
        .await?;
    for (old_id, _) in replaced {
        sqlx::query("UPDATE assets SET path=? WHERE id=?")
            .bind(format!("@archived/{old_id}"))
            .bind(old_id)
            .execute(&mut *tx)
            .await?;
    }
    for (aid, path, lib, barcode, name, hash, object, stamp) in &found {
        sqlx::query("INSERT INTO assets(id,path,library,barcode,name,present,fingerprint,object_name,stamp) VALUES(?,?,?,?,?,1,?,?,?) ON CONFLICT(id) DO UPDATE SET path=excluded.path,library=excluded.library,barcode=excluded.barcode,name=excluded.name,present=1,fingerprint=excluded.fingerprint,object_name=excluded.object_name,stamp=excluded.stamp")
            .bind(aid).bind(path).bind(lib).bind(barcode).bind(name).bind(hash).bind(object).bind(stamp).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(found.len())
}
async fn authorize(
    State(a): State<App>,
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    if let Some(token) = a.token {
        let supplied = req
            .headers()
            .get("x-dewu-token")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if supplied != token.as_str() {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({"error":"访问凭据无效"})),
            )
                .into_response();
        }
    }
    next.run(req).await
}
async fn health() -> Json<Value> {
    Json(json!({"status":"ok"}))
}
async fn assets(State(a): State<App>, Query(q): Query<Search>) -> Api<Json<Vec<Asset>>> {
    let term = format!("%{}%", q.q.unwrap_or_default());
    let rows: Vec<(String,String,String,String,i64)> = sqlx::query_as("SELECT id,library,barcode,name,present FROM assets WHERE (library LIKE ? OR barcode LIKE ? OR name LIKE ?) ORDER BY library,name")
        .bind(&term).bind(&term).bind(&term).fetch_all(&a.db).await.map_err(anyhow::Error::from)?;
    Ok(Json(
        rows.into_iter()
            .map(|(id, library, barcode, name, present)| Asset {
                url: format!("/api/files/{id}"),
                id,
                library,
                barcode,
                name,
                archived: present == 0,
            })
            .collect(),
    ))
}
async fn rescan(State(a): State<App>) -> Api<Json<Value>> {
    Ok(Json(json!({"count":scan(&a).await?})))
}
async fn file(State(a): State<App>, Path(id): Path<String>) -> Api<Response> {
    let path: Option<String> = sqlx::query_scalar("SELECT object_name FROM assets WHERE id=?")
        .bind(id)
        .fetch_optional(&a.db)
        .await
        .map_err(anyhow::Error::from)?;
    let p = a.root.join("objects").join(path.ok_or_else(missing)?);
    let bytes = tokio::task::spawn_blocking(move || -> anyhow::Result<Vec<u8>> {
        let im = render::load_image(&p)?;
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(im).write_to(&mut out, image::ImageFormat::Png)?;
        Ok(out.into_inner())
    })
    .await
    .map_err(|e| anyhow::anyhow!("{e}"))??;
    Ok(([(header::CONTENT_TYPE, "image/png")], Body::from(bytes)).into_response())
}
async fn thumb(State(a): State<App>, Path(id): Path<String>) -> Api<Response> {
    let object: Option<String> = sqlx::query_scalar("SELECT object_name FROM assets WHERE id=?")
        .bind(id)
        .fetch_optional(&a.db)
        .await
        .map_err(anyhow::Error::from)?;
    let object = object.ok_or_else(missing)?;
    let cache = a.root.join("thumbnails").join(format!("{object}.png"));
    if !cache.exists() {
        let src = a.root.join("objects").join(object);
        let dest = cache.clone();
        tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
            let im = render::load_image(&src)?;
            let thumb = image::imageops::thumbnail(&im, 256, 256);
            let tmp = dest.with_extension(format!("{}.tmp", Uuid::new_v4()));
            image::DynamicImage::ImageRgba8(thumb)
                .save_with_format(&tmp, image::ImageFormat::Png)?;
            std::fs::rename(tmp, dest)?;
            Ok(())
        })
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))??;
    }
    let bytes = tokio::fs::read(cache).await.map_err(anyhow::Error::from)?;
    Ok(([(header::CONTENT_TYPE, "image/png")], Body::from(bytes)).into_response())
}
async fn products(State(a): State<App>, Query(q): Query<ProductQuery>) -> Api<Json<Value>> {
    if let Some(code) = q.code {
        let row: Option<(String, String, String, i64, String)> = sqlx::query_as(
            "SELECT code,barcode,details,version,template FROM products WHERE code=?",
        )
        .bind(code)
        .fetch_optional(&a.db)
        .await
        .map_err(anyhow::Error::from)?;
        return Ok(Json(match row {
            Some((code, barcode, details, version, template)) => {
                json!({"code":code,"barcode":barcode,"details":details,"version":version,"template":serde_json::from_str::<Value>(&template).unwrap_or(Value::Null)})
            }
            None => Value::Null,
        }));
    }
    let term = format!("%{}%", q.q.unwrap_or_default());
    let rows:Vec<(String,String,String,i64)> = sqlx::query_as("SELECT code,barcode,details,version FROM products WHERE code LIKE ? OR barcode LIKE ? OR details LIKE ? ORDER BY updated DESC").bind(&term).bind(&term).bind(&term).fetch_all(&a.db).await.map_err(anyhow::Error::from)?;
    Ok(Json(json!(rows.into_iter().map(|(code,barcode,details,version)|json!({"code":code,"barcode":barcode,"details":details,"version":version})).collect::<Vec<_>>())))
}
#[derive(Deserialize)]
struct VersionQuery {
    code: String,
    version: i64,
}
async fn version(State(a): State<App>, Query(q): Query<VersionQuery>) -> Api<Json<Value>> {
    let raw: Option<String> =
        sqlx::query_scalar("SELECT template FROM versions WHERE code=? AND version=?")
            .bind(q.code)
            .bind(q.version)
            .fetch_optional(&a.db)
            .await
            .map_err(anyhow::Error::from)?;
    let raw = raw.ok_or_else(missing)?;
    Ok(Json(
        serde_json::from_str(&raw).map_err(anyhow::Error::from)?,
    ))
}
async fn save(State(a): State<App>, Json(s): Json<Save>) -> Api<Json<Value>> {
    if s.code.trim().is_empty() || s.code.len() > 100 || s.version < 0 {
        return Err(bad("请输入有效商品编码和版本"));
    }
    let t: render::Template =
        serde_json::from_value(s.template.clone()).map_err(|_| bad("模板结构无效"))?;
    render::validate(&t).map_err(|_| bad("模板结构无效，请检查主产品和图层"))?;
    for layer in &t.layers {
        if layer.role != "text" {
            let exists: Option<String> = sqlx::query_scalar("SELECT id FROM assets WHERE id=?")
                .bind(layer.asset_id.as_ref().unwrap())
                .fetch_optional(&a.db)
                .await
                .map_err(anyhow::Error::from)?;
            if exists.is_none() {
                return Err(bad("模板引用的素材不存在"));
            }
        }
    }
    let mut tx = a.db.begin().await.map_err(anyhow::Error::from)?;
    let result=if s.version==0 {
        sqlx::query("INSERT OR IGNORE INTO products(code,barcode,details,version,template) VALUES(?,?,?,1,?)")
            .bind(&s.code).bind(&s.barcode).bind(&s.details).bind(s.template.to_string()).execute(&mut *tx).await
    } else {
        sqlx::query("UPDATE products SET barcode=?,details=?,version=version+1,template=?,updated=unixepoch() WHERE code=? AND version=?")
            .bind(&s.barcode).bind(&s.details).bind(s.template.to_string()).bind(&s.code).bind(s.version).execute(&mut *tx).await
    }.map_err(anyhow::Error::from)?;
    if result.rows_affected() != 1 {
        return Err(Failure(
            StatusCode::CONFLICT,
            "商品已被其他人保存，请重新加载或保留草稿".into(),
        ));
    }
    let version = s.version + 1;
    sqlx::query("INSERT INTO versions(code,version,template) VALUES(?,?,?)")
        .bind(&s.code)
        .bind(version)
        .bind(s.template.to_string())
        .execute(&mut *tx)
        .await
        .map_err(anyhow::Error::from)?;
    tx.commit().await.map_err(anyhow::Error::from)?;
    Ok(Json(json!({"version":version})))
}
async fn export(State(a): State<App>, Json(e): Json<Export>) -> Api<Json<Value>> {
    if Uuid::parse_str(&e.request_id).is_err()
        || !((e.format == "jpg" && e.size == 800)
            || (e.format == "png" && (100..=600).contains(&e.size)))
    {
        return Err(bad("输出规格无效"));
    }
    let old: Option<(String, String, i64)> =
        sqlx::query_as("SELECT id,code,version FROM exports WHERE request_id=?")
            .bind(&e.request_id)
            .fetch_optional(&a.db)
            .await
            .map_err(anyhow::Error::from)?;
    if let Some((id, code, v)) = old {
        if code != e.code || v != e.version {
            return Err(bad("请求 ID 已使用"));
        }
        return Ok(Json(json!({"id":id,"url":format!("/api/exports/{id}")})));
    }
    let raw: Option<String> =
        sqlx::query_scalar("SELECT template FROM versions WHERE code=? AND version=?")
            .bind(&e.code)
            .bind(e.version)
            .fetch_optional(&a.db)
            .await
            .map_err(anyhow::Error::from)?;
    let raw = raw.ok_or_else(missing)?;
    let t: render::Template = serde_json::from_str(&raw).map_err(|_| bad("模板无效"))?;
    render::validate(&t).map_err(|_| bad("模板无效"))?;
    if t.format != e.format || (e.format == "png" && t.size != e.size) {
        return Err(bad("输出设置与模板不一致"));
    }
    let mut paths = std::collections::HashMap::new();
    for l in &t.layers {
        if let Some(id) = &l.asset_id {
            let path: Option<String> =
                sqlx::query_scalar("SELECT object_name FROM assets WHERE id=?")
                    .bind(id)
                    .fetch_optional(&a.db)
                    .await
                    .map_err(anyhow::Error::from)?;
            paths.insert(
                id.clone(),
                a.root.join("objects").join(path.ok_or_else(missing)?),
            );
        }
    }
    let size = e.size;
    let white = e.format == "jpg";
    let bytes = tokio::task::spawn_blocking(move || -> anyhow::Result<Vec<u8>> {
        let im = render::render(&t, &paths, size, white)?;
        let mut out = std::io::Cursor::new(Vec::new());
        if white {
            image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 98)
                .encode_image(&image::DynamicImage::ImageRgba8(im).to_rgb8())?;
        } else {
            image::DynamicImage::ImageRgba8(im).write_to(&mut out, image::ImageFormat::Png)?;
        }
        Ok(out.into_inner())
    })
    .await
    .map_err(|e| anyhow::anyhow!("{e}"))??;
    let details: String = sqlx::query_scalar("SELECT details FROM products WHERE code=?")
        .bind(&e.code)
        .fetch_one(&a.db)
        .await
        .map_err(anyhow::Error::from)?;
    let safe_part = |s: &str| {
        let mut out = String::new();
        for c in s.chars() {
            let c = if c.is_control() || "/\\:*?\"<>|".contains(c) {
                '_'
            } else {
                c
            };
            if out.len() + c.len_utf8() > 70 {
                break;
            }
            out.push(c);
        }
        out.trim_matches([' ', '.']).to_owned()
    };
    let eid = id();
    let filename = format!(
        "{}_{}_V{}_{}.{}",
        safe_part(&e.code),
        safe_part(&details),
        e.version,
        eid,
        e.format
    );
    let tmp = a.root.join("staging").join(&filename);
    tokio::fs::write(&tmp, bytes)
        .await
        .map_err(anyhow::Error::from)?;
    let dest = a.root.join("exports").join(&filename);
    tokio::fs::rename(&tmp, &dest)
        .await
        .map_err(anyhow::Error::from)?;
    let inserted=sqlx::query("INSERT OR IGNORE INTO exports(id,request_id,code,version,filename,format,size) VALUES(?,?,?,?,?,?,?)").bind(&eid).bind(&e.request_id).bind(&e.code).bind(e.version).bind(&filename).bind(&e.format).bind(e.size as i64).execute(&a.db).await;
    match inserted {
        Ok(r) if r.rows_affected() == 1 => {
            Ok(Json(json!({"id":eid,"url":format!("/api/exports/{eid}")})))
        }
        Ok(_) => {
            let _ = tokio::fs::remove_file(dest).await;
            let row: (String, String, i64) =
                sqlx::query_as("SELECT id,code,version FROM exports WHERE request_id=?")
                    .bind(e.request_id)
                    .fetch_one(&a.db)
                    .await
                    .map_err(anyhow::Error::from)?;
            if row.1 != e.code || row.2 != e.version {
                return Err(bad("请求 ID 已使用"));
            }
            Ok(Json(
                json!({"id":row.0,"url":format!("/api/exports/{}",row.0)}),
            ))
        }
        Err(err) => {
            let _ = tokio::fs::remove_file(dest).await;
            Err(anyhow::Error::from(err).into())
        }
    }
}
async fn font() -> Response {
    (
        [(header::CONTENT_TYPE, "font/ttf")],
        Body::from(render::FONT),
    )
        .into_response()
}
async fn exports(State(a): State<App>, Query(q): Query<Search>) -> Api<Json<Value>> {
    let term = format!("%{}%", q.q.unwrap_or_default());
    let rows:Vec<(String,String,String,String,i64,String,i64)>=sqlx::query_as("SELECT e.id,e.code,p.barcode,p.details,e.version,e.format,e.size FROM exports e JOIN products p ON p.code=e.code WHERE e.code LIKE ? OR p.barcode LIKE ? OR p.details LIKE ? ORDER BY e.created DESC").bind(&term).bind(&term).bind(&term).fetch_all(&a.db).await.map_err(anyhow::Error::from)?;
    Ok(Json(json!(rows.into_iter().map(|(id,code,barcode,details,version,format,size)|json!({"url":format!("/api/exports/{id}"),"id":id,"code":code,"barcode":barcode,"details":details,"version":version,"format":format,"size":size})).collect::<Vec<_>>())))
}
async fn download(State(a): State<App>, Path(id): Path<String>) -> Api<Response> {
    let row: Option<(String, String)> =
        sqlx::query_as("SELECT filename,format FROM exports WHERE id=?")
            .bind(id)
            .fetch_optional(&a.db)
            .await
            .map_err(anyhow::Error::from)?;
    let (name, format) = row.ok_or_else(missing)?;
    let bytes = tokio::fs::read(a.root.join("exports").join(name))
        .await
        .map_err(anyhow::Error::from)?;
    Ok((
        [(
            header::CONTENT_TYPE,
            if format == "png" {
                "image/png"
            } else {
                "image/jpeg"
            },
        )],
        Body::from(bytes),
    )
        .into_response())
}
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let root = std::env::var_os("DEWU_DATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("data"));
    for name in ["assets", "objects", "thumbnails", "exports", "staging"] {
        std::fs::create_dir_all(root.join(name))?
    }
    let root = std::fs::canonicalize(root)?;
    let opts = SqliteConnectOptions::new()
        .filename(root.join("studio.db"))
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .busy_timeout(Duration::from_secs(5));
    let db = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(opts)
        .await?;
    sqlx::raw_sql(include_str!("../../../migrations/001.sql"))
        .execute(&db)
        .await?;
    let addr = std::env::var("DEWU_LISTEN").unwrap_or_else(|_| "127.0.0.1:8787".into());
    let socket: std::net::SocketAddr = addr.parse()?;
    let token = std::env::var("DEWU_TOKEN")
        .ok()
        .filter(|s| !s.is_empty())
        .map(Arc::new);
    anyhow::ensure!(
        socket.ip().is_loopback() || token.as_ref().is_some_and(|s| s.len() >= 24),
        "局域网监听需要设置至少 24 字符的 DEWU_TOKEN"
    );
    let app = App {
        db,
        root: Arc::new(root),
        scan_lock: Arc::new(tokio::sync::Mutex::new(())),
        token,
    };
    scan(&app).await?;
    let scanner = app.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(30));
        loop {
            tick.tick().await;
            if let Err(e) = scan(&scanner).await {
                eprintln!("扫描失败 {e}")
            }
        }
    });
    let router = Router::new()
        .route("/api/font", get(font))
        .route("/api/health", get(health))
        .route("/api/assets", get(assets))
        .route("/api/assets/scan", post(rescan))
        .route("/api/files/{id}", get(file))
        .route("/api/files/{id}/thumb", get(thumb))
        .route("/api/products", get(products))
        .route("/api/template/version", get(version))
        .route("/api/template", put(save))
        .route("/api/exports", get(exports).post(export))
        .route("/api/exports/{id}", get(download))
        .layer(DefaultBodyLimit::max(24 * 1024 * 1024))
        .layer(axum::middleware::from_fn_with_state(app.clone(), authorize))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(app);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    println!("得物服务 http://{addr}");
    axum::serve(listener, router).await?;
    Ok(())
}
