use crate::fields::{normalize_project_code, normalize_project_fields};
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
fn product_value(code: String, barcode: String, details: String, version: i64, template: Option<Value>) -> Value {
    let mut value = json!({"code":code,"barcode":barcode,"details":details,"version":version});
    if let Some(template) = template {
        value["template"] = template;
    }
    value
}

pub(crate) async fn products(
    State(a): State<App>,
    Query(q): Query<ProductQuery>,
) -> Api<Json<Value>> {
    if let Some(code) = q.code {
        let code = code.trim().to_owned();
        let row: Option<(String, String, String, i64, String)> = sqlx::query_as(
            "SELECT code,barcode,details,version,template FROM products WHERE code=?",
        )
        .bind(code)
        .fetch_optional(&a.db)
        .await
        .map_err(anyhow::Error::from)?;
        return Ok(Json(match row {
            Some((code, barcode, details, version, template)) => product_value(
                code,
                barcode,
                details,
                version,
                Some(serde_json::from_str::<Value>(&template).unwrap_or(Value::Null)),
            ),
            None => Value::Null,
        }));
    }
    let term = format!("%{}%", q.q.unwrap_or_default());
    let rows:Vec<(String,String,String,i64)> = sqlx::query_as("SELECT code,barcode,details,version FROM products WHERE code LIKE ? OR barcode LIKE ? OR details LIKE ? ORDER BY updated DESC").bind(&term).bind(&term).bind(&term).fetch_all(&a.db).await.map_err(anyhow::Error::from)?;
    Ok(Json(json!(rows.into_iter().map(|(code,barcode,details,version)|product_value(code, barcode, details, version, None)).collect::<Vec<_>>())))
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
    let code = normalize_project_code(&q.code)?;
    if q.version <= 0 {
        return Err(bad("模板版本无效"));
    }
    let raw: Option<String> =
        sqlx::query_scalar("SELECT template FROM versions WHERE code=? AND version=?")
            .bind(&code)
            .bind(q.version)
            .fetch_optional(&a.db)
            .await
            .map_err(anyhow::Error::from)?;
    let raw = raw.ok_or_else(missing)?;
    let template: Value =
        serde_json::from_str(&raw).map_err(anyhow::Error::from)?;
    Ok(Json(json!({"code": code, "version": q.version, "template": template})))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RenameProduct {
    code: String,
    new_code: String,
}
pub(crate) async fn rename(
    State(a): State<App>,
    Json(input): Json<RenameProduct>,
) -> Api<Json<Value>> {
    let code = normalize_project_code(&input.code)?;
    let new_code = normalize_project_code(&input.new_code)?;
    if new_code == code {
        return Ok(Json(json!({"code":new_code})));
    }
    let mut tx = a.db.begin().await.map_err(anyhow::Error::from)?;
    let exists: Option<String> = sqlx::query_scalar("SELECT code FROM products WHERE code=?")
        .bind(&code)
        .fetch_optional(&mut *tx)
        .await
        .map_err(anyhow::Error::from)?;
    if exists.is_none() {
        return Err(missing());
    }
    let conflict: Option<String> =
        sqlx::query_scalar("SELECT code FROM products WHERE code=? OR code IN (SELECT code FROM versions WHERE code=?) LIMIT 1")
            .bind(&new_code)
            .bind(&new_code)
            .fetch_optional(&mut *tx)
            .await
            .map_err(anyhow::Error::from)?;
    if conflict.is_some() {
        return Err(Failure(
            StatusCode::CONFLICT,
            "项目名称已存在，请换一个名称".into(),
        ));
    }
    sqlx::query("UPDATE products SET code=?,updated=unixepoch() WHERE code=?")
        .bind(&new_code)
        .bind(&code)
        .execute(&mut *tx)
        .await
        .map_err(anyhow::Error::from)?;
    sqlx::query("UPDATE versions SET code=? WHERE code=?")
        .bind(&new_code)
        .bind(&code)
        .execute(&mut *tx)
        .await
        .map_err(anyhow::Error::from)?;
    sqlx::query("UPDATE exports SET code=? WHERE code=?")
        .bind(&new_code)
        .bind(&code)
        .execute(&mut *tx)
        .await
        .map_err(anyhow::Error::from)?;
    tx.commit().await.map_err(anyhow::Error::from)?;
    Ok(Json(json!({"code":new_code})))
}
pub(crate) async fn save(State(a): State<App>, Json(s): Json<Save>) -> Api<Json<Value>> {
    if s.version < 0 {
        return Err(bad("请输入有效商品编码和版本"));
    }
    let fields = normalize_project_fields(&s.code, &s.barcode, &s.details)?;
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
    if s.version > 0 {
        let existing: Option<(String, String, i64, String)> = sqlx::query_as(
            "SELECT barcode,details,version,template FROM products WHERE code=?",
        )
        .bind(&fields.code)
        .fetch_optional(&mut *tx)
        .await
        .map_err(anyhow::Error::from)?;
        if let Some((barcode, details, version, template)) = existing {
            let same_template = serde_json::from_str::<Value>(&template)
                .map(|value| value == s.template)
                .unwrap_or(false);
            if version == s.version
                && barcode == fields.barcode
                && details == fields.details
                && same_template
            {
                tx.commit().await.map_err(anyhow::Error::from)?;
                return Ok(Json(json!({"version": version})));
            }
        }
    }
    let result=if s.version==0 {
        sqlx::query("INSERT OR IGNORE INTO products(code,barcode,details,version,template) VALUES(?,?,?,1,?)")
            .bind(&fields.code).bind(&fields.barcode).bind(&fields.details).bind(s.template.to_string()).execute(&mut *tx).await
    } else {
        sqlx::query("UPDATE products SET barcode=?,details=?,version=version+1,template=?,updated=unixepoch() WHERE code=? AND version=?")
            .bind(&fields.barcode).bind(&fields.details).bind(s.template.to_string()).bind(&fields.code).bind(s.version).execute(&mut *tx).await
    }.map_err(anyhow::Error::from)?;
    if result.rows_affected() != 1 {
        return Err(Failure(
            StatusCode::CONFLICT,
            "商品已被其他人保存，请重新加载或保留草稿".into(),
        ));
    }
    let version = s.version + 1;
    sqlx::query("INSERT INTO versions(code,version,template) VALUES(?,?,?)")
        .bind(&fields.code)
        .bind(version)
        .bind(s.template.to_string())
        .execute(&mut *tx)
        .await
        .map_err(anyhow::Error::from)?;
    tx.commit().await.map_err(anyhow::Error::from)?;
    Ok(Json(json!({"version":version})))
}
