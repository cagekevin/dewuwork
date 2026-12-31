use crate::fields::{normalize_asset_fields, AssetFields};
use crate::render;
use crate::state::{id, missing, Api, App, Search};
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::header,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use serde_json::{json, Value};
use uuid::Uuid;
#[derive(Serialize)]
pub(crate) struct Asset {
    id: String,
    library: String,
    barcode: String,
    name: String,
    url: String,
    archived: bool,
}
impl Asset {
    fn from_fields(id: String, library: String, barcode: String, name: String, archived: bool) -> Self {
        let url = format!("/api/files/{id}");
        Self { id, library, barcode, name, url, archived }
    }
}
type PreviousAsset = (String, String, String, String, String, String);
type FoundAsset = (
    String,
    String,
    String,
    String,
    String,
    String,
    String,
    String,
);

fn collect_assets(
    root: &std::path::Path,
    previous: Vec<PreviousAsset>,
) -> anyhow::Result<(Vec<FoundAsset>, Vec<(String, String)>)> {
    use sha2::{Digest, Sha256};
    use std::collections::{HashMap, HashSet};
    let dir = root.join("assets");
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
            // 文件名约定：条码_素材名称.ext；条码选填，没有条码时以下划线开头，例如 _素材名称.ext。
            let Some((barcode, name)) = stem.split_once('_') else {
                continue;
            };
            if name.is_empty() {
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
            old.filter(|r| r.4 == stamp && root.join("objects").join(&r.3).is_file())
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
            let dest = root.join("objects").join(&object);
            if !dest.exists() {
                let tmp = root.join("staging").join(id());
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
    Ok((found, replaced))
}
pub(crate) async fn scan(app: &App) -> anyhow::Result<usize> {
    // Keep the scan and its lock alive if the HTTP client disconnects.
    let app = app.clone();
    tokio::spawn(async move { scan_locked(&app).await })
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?
}

async fn scan_locked(app: &App) -> anyhow::Result<usize> {
    let _guard = app.scan_lock.lock().await;
    let previous: Vec<PreviousAsset> =
        sqlx::query_as("SELECT id,path,fingerprint,object_name,stamp,library FROM assets")
            .fetch_all(&app.db)
            .await?;
    let root = app.root.clone();
    let (found, replaced) = tokio::task::spawn_blocking(move || collect_assets(&root, previous))
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))??;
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
pub(crate) async fn assets(State(a): State<App>, Query(q): Query<Search>) -> Api<Json<Vec<Asset>>> {
    let term = format!("%{}%", q.q.unwrap_or_default());
    let rows: Vec<(String,String,String,String,i64)> = sqlx::query_as("SELECT id,library,barcode,name,present FROM assets WHERE (library LIKE ? OR barcode LIKE ? OR name LIKE ?) ORDER BY library,name")
        .bind(&term).bind(&term).bind(&term).fetch_all(&a.db).await.map_err(anyhow::Error::from)?;
    Ok(Json(
        rows.into_iter()
            .map(|(id, library, barcode, name, present)| {
                Asset::from_fields(id, library, barcode, name, present == 0)
            })
            .collect(),
    ))
}
pub(crate) async fn rescan(State(a): State<App>) -> Api<Json<Value>> {
    Ok(Json(json!({"count":scan(&a).await?})))
}
pub(crate) async fn file(State(a): State<App>, Path(id): Path<String>) -> Api<Response> {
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
pub(crate) async fn thumb(State(a): State<App>, Path(id): Path<String>) -> Api<Response> {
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

#[derive(serde::Deserialize)]
pub(crate) struct ImportAsset {
    library: String,
    barcode: String,
    name: String,
    data: String,
}

pub(crate) async fn import_asset(
    State(app): State<App>,
    Json(input): Json<ImportAsset>,
) -> Api<Json<Asset>> {
    use crate::state::{bad, Failure};
    use axum::http::StatusCode;
    use base64::Engine;
    let AssetFields { library, barcode, name } =
        normalize_asset_fields(&input.library, &input.barcode, &input.name)?;
    if input.data.len() > 22 * 1024 * 1024 {
        return Err(bad("图片不能超过 16 MB"));
    }
    let prepared = tokio::task::spawn_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(input.data)
            .map_err(|_| ())?;
        if bytes.len() > 16 * 1024 * 1024 {
            return Err(());
        }
        let format = image::guess_format(&bytes).map_err(|_| ())?;
        let ext = match format {
            image::ImageFormat::Png => "png",
            image::ImageFormat::Jpeg => "jpg",
            image::ImageFormat::WebP => "webp",
            _ => return Err(()),
        };
        let mut reader = image::ImageReader::with_format(std::io::Cursor::new(&bytes), format);
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(12000);
        limits.max_image_height = Some(12000);
        limits.max_alloc = Some(256 * 1024 * 1024);
        reader.limits(limits);
        reader.decode().map_err(|_| ())?;
        Ok((bytes, ext))
    })
    .await
    .map_err(|e| anyhow::anyhow!("{e}"))?
    .map_err(|_| bad("图片无效或超出大小限制，仅支持 PNG、JPEG、WebP"))?;
    let task = tokio::spawn(async move {
        let (bytes, ext) = prepared;
        let relative = std::path::Path::new(&library)
            .join(format!("{barcode}_{name}.{ext}"))
            .to_string_lossy()
            .into_owned();
        let dest = app.root.join("assets").join(&relative);
        {
            let _guard = app.scan_lock.lock().await;
            let parent = dest.parent().unwrap();
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(anyhow::Error::from)?;
            if tokio::fs::symlink_metadata(parent)
                .await
                .map_err(anyhow::Error::from)?
                .file_type()
                .is_symlink()
            {
                return Err(crate::state::bad("素材库不能是符号链接"));
            }
            let mut file = match tokio::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&dest)
                .await
            {
                Ok(file) => file,
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    return Err(Failure(
                        StatusCode::CONFLICT,
                        "同名素材已存在，请修改名称".into(),
                    ))
                }
                Err(e) => return Err(anyhow::Error::from(e).into()),
            };
            use tokio::io::AsyncWriteExt;
            if let Err(e) = file.write_all(&bytes).await {
                drop(file);
                let _ = tokio::fs::remove_file(&dest).await;
                return Err(anyhow::Error::from(e).into());
            }
            drop(file);
        }
        scan_locked(&app).await?;
        let aid: String = sqlx::query_scalar("SELECT id FROM assets WHERE path=? AND present=1")
            .bind(&relative)
            .fetch_one(&app.db)
            .await
            .map_err(anyhow::Error::from)?;
        Ok(Json(Asset::from_fields(aid, library, barcode, name, false)))
    });
    task.await.map_err(|e| anyhow::anyhow!("{e}"))?
}

#[derive(serde::Deserialize)]
pub(crate) struct RenameAsset {
    library: Option<String>,
    barcode: String,
    name: String,
}

pub(crate) async fn rename_asset(
    State(app): State<App>,
    Path(id): Path<String>,
    Json(input): Json<RenameAsset>,
) -> Api<Json<Asset>> {
    use crate::state::{bad, Failure};
    use axum::http::StatusCode;
    let _guard = app.scan_lock.lock().await;
    let row: Option<(String, String, String, String, i64)> = sqlx::query_as(
        "SELECT path,library,barcode,name,present FROM assets WHERE id=?",
    )
    .bind(&id)
    .fetch_optional(&app.db)
    .await
    .map_err(anyhow::Error::from)?;
    let (path, old_library, old_barcode, old_name, present) = row.ok_or_else(missing)?;
    if present == 0 || path.starts_with("@archived/") {
        return Err(bad("已归档或已删除的素材不能重命名"));
    }
    let library = input.library.unwrap_or_else(|| old_library.clone());
    let fields = normalize_asset_fields(&library, &input.barcode, &input.name)?;
    let library = fields.library;
    let barcode = fields.barcode;
    let name = fields.name;
    if library == old_library && barcode == old_barcode && name == old_name {
        return Ok(Json(Asset::from_fields(id, library, barcode, name, false)));
    }
    let old_rel = std::path::PathBuf::from(&path);
    let ext = old_rel
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or("")
        .to_owned();
    let file_name = if ext.is_empty() {
        format!("{barcode}_{name}")
    } else {
        format!("{barcode}_{name}.{ext}")
    };
    let new_rel_path = std::path::Path::new(&library).join(&file_name);
    let new_rel = new_rel_path.to_string_lossy().into_owned();
    let old_abs = app.root.join("assets").join(&old_rel);
    let new_abs = app.root.join("assets").join(&new_rel_path);
    let same_file = old_rel.to_string_lossy().eq_ignore_ascii_case(&new_rel);
    if !same_file && tokio::fs::try_exists(&new_abs).await.map_err(anyhow::Error::from)? {
        return Err(Failure(
            StatusCode::CONFLICT,
            "同名素材已存在，请修改名称".into(),
        ));
    }
    let conflict: Option<String> =
        sqlx::query_scalar("SELECT id FROM assets WHERE path=? AND id<>?")
            .bind(&new_rel)
            .bind(&id)
            .fetch_optional(&app.db)
            .await
            .map_err(anyhow::Error::from)?;
    if conflict.is_some() {
        return Err(Failure(
            StatusCode::CONFLICT,
            "同名素材已存在，请修改名称".into(),
        ));
    }
    if old_abs != new_abs {
        if let Some(parent) = new_abs.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| anyhow::anyhow!("创建素材库目录失败：{e}"))?;
        }
        tokio::fs::rename(&old_abs, &new_abs)
            .await
            .map_err(|e| anyhow::anyhow!("重命名素材文件失败：{e}"))?;
    }
    if let Err(err) = sqlx::query("UPDATE assets SET path=?,library=?,barcode=?,name=? WHERE id=?")
        .bind(&new_rel)
        .bind(&library)
        .bind(&barcode)
        .bind(&name)
        .bind(&id)
        .execute(&app.db)
        .await
    {
        if old_abs != new_abs {
            let _ = tokio::fs::rename(&new_abs, &old_abs).await;
        }
        return Err(anyhow::Error::from(err).into());
    }
    Ok(Json(Asset::from_fields(id, library, barcode, name, false)))
}

pub(crate) async fn delete_asset(
    State(app): State<App>,
    Path(id): Path<String>,
) -> Api<Json<Value>> {
    let _guard = app.scan_lock.lock().await;
    let row: Option<(String, i64)> = sqlx::query_as("SELECT path,present FROM assets WHERE id=?")
        .bind(&id)
        .fetch_optional(&app.db)
        .await
        .map_err(anyhow::Error::from)?;
    let (path, present) = row.ok_or_else(missing)?;
    if present == 0 || path.starts_with("@archived/") {
        return Ok(Json(json!({"ok": true})));
    }
    let abs = app.root.join("assets").join(&path);
    if tokio::fs::try_exists(&abs).await.map_err(anyhow::Error::from)? {
        tokio::fs::remove_file(&abs)
            .await
            .map_err(|e| anyhow::anyhow!("删除素材文件失败：{e}"))?;
    }
    sqlx::query("UPDATE assets SET present=0,path=? WHERE id=?")
        .bind(format!("@archived/{id}"))
        .bind(&id)
        .execute(&app.db)
        .await
        .map_err(anyhow::Error::from)?;
    Ok(Json(json!({"ok": true})))
}
