use crate::render;
use crate::state::{bad, missing, Api, App, Failure};
use axum::{
    extract::{Query, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Save {
    code: String,
    barcode: String,
    details: String,
    version: i64,
    template: Value,
}
#[derive(Deserialize)]
pub(crate) struct ProductQuery {
    code: Option<String>,
    q: Option<String>,
}
pub(crate) async fn products(
    State(a): State<App>,
    Query(q): Query<ProductQuery>,
) -> Api<Json<Value>> {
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
pub(crate) struct VersionQuery {
    code: String,
    version: i64,
}
pub(crate) async fn version(
    State(a): State<App>,
    Query(q): Query<VersionQuery>,
) -> Api<Json<Value>> {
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
pub(crate) async fn save(State(a): State<App>, Json(s): Json<Save>) -> Api<Json<Value>> {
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
