use crate::fields::normalize_project_code;
use crate::render;
use crate::state::{bad, id, missing, Api, App, Search};
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::header,
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Export {
    code: String,
    version: i64,
    request_id: String,
    format: String,
    size: u32,
}
type ExistingExport = (String, String, i64, String, i64);

async fn find_request(a: &App, request_id: &str) -> Api<Option<ExistingExport>> {
    Ok(
        sqlx::query_as("SELECT id,code,version,format,size FROM exports WHERE request_id=?")
            .bind(request_id)
            .fetch_optional(&a.db)
            .await
            .map_err(anyhow::Error::from)?,
    )
}

fn reuse_request(row: ExistingExport, e: &Export) -> Api<Json<Value>> {
    let (id, code, version, format, size) = row;
    if code != e.code || version != e.version || format != e.format || size != i64::from(e.size) {
        return Err(bad("请求 ID 已使用"));
    }
    Ok(Json(json!({"id":id,"url":format!("/api/exports/{id}")})))
}

pub(crate) async fn export(State(a): State<App>, Json(mut e): Json<Export>) -> Api<Json<Value>> {
    if Uuid::parse_str(&e.request_id).is_err()
        || !((e.format == "jpg" && (100..=2000).contains(&e.size))
            || (e.format == "png" && (100..=600).contains(&e.size)))
    {
        return Err(bad("输出规格无效"));
    }
    if e.version <= 0 {
        return Err(bad("模板版本无效"));
    }
    e.code = normalize_project_code(&e.code)?;
    if let Some(row) = find_request(&a, &e.request_id).await? {
        return reuse_request(row, &e);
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
    let expected_size = if e.format == "png" {
        t.size
    } else {
        t.jpg_size.unwrap_or(800)
    };
    if t.format != e.format || expected_size != e.size {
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
            let row = find_request(&a, &e.request_id).await?.ok_or_else(missing)?;
            reuse_request(row, &e)
        }
        Err(err) => {
            let _ = tokio::fs::remove_file(dest).await;
            Err(anyhow::Error::from(err).into())
        }
    }
}
pub(crate) async fn font() -> Response {
    (
        [(header::CONTENT_TYPE, "font/ttf")],
        Body::from(render::FONT),
    )
        .into_response()
}
fn export_record_value(
    id: String,
    code: String,
    barcode: String,
    details: String,
    version: i64,
    format: String,
    size: i64,
) -> Value {
    json!({"url":format!("/api/exports/{id}"),"id":id,"code":code,"barcode":barcode,"details":details,"version":version,"format":format,"size":size})
}

pub(crate) async fn exports(State(a): State<App>, Query(q): Query<Search>) -> Api<Json<Value>> {
    let term = format!("%{}%", q.q.unwrap_or_default());
    let rows:Vec<(String,String,String,String,i64,String,i64)>=sqlx::query_as("SELECT e.id,e.code,p.barcode,p.details,e.version,e.format,e.size FROM exports e JOIN products p ON p.code=e.code WHERE e.code LIKE ? OR p.barcode LIKE ? OR p.details LIKE ? ORDER BY e.created DESC").bind(&term).bind(&term).bind(&term).fetch_all(&a.db).await.map_err(anyhow::Error::from)?;
    Ok(Json(json!(rows.into_iter().map(|(id,code,barcode,details,version,format,size)|export_record_value(id, code, barcode, details, version, format, size)).collect::<Vec<_>>())))
}
pub(crate) async fn download(State(a): State<App>, Path(id): Path<String>) -> Api<Response> {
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
