use axum::extract::State;
use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::json;
use sqlx::SqlitePool;
use std::{path::PathBuf, sync::Arc};
use uuid::Uuid;

#[derive(Clone)]
pub(crate) struct App {
    pub db: SqlitePool,
    pub root: Arc<PathBuf>,
    pub scan_lock: Arc<tokio::sync::Mutex<()>>,
    pub token: Option<Arc<String>>,
}
pub(crate) type Api<T> = Result<T, Failure>;
pub(crate) struct Failure(pub StatusCode, pub String);
impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}
impl From<anyhow::Error> for Failure {
    fn from(e: anyhow::Error) -> Self {
        eprintln!("{e:#}");
        Self(StatusCode::INTERNAL_SERVER_ERROR, e.to_string())
    }
}
pub(crate) fn bad(s: &str) -> Failure {
    Failure(StatusCode::BAD_REQUEST, s.into())
}
pub(crate) fn missing() -> Failure {
    Failure(StatusCode::NOT_FOUND, "记录不存在".into())
}
pub(crate) fn id() -> String {
    Uuid::new_v4().to_string()
}
#[derive(Deserialize, Default)]
pub(crate) struct Search {
    pub q: Option<String>,
}
pub(crate) async fn authorize(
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
