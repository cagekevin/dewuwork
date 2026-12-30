mod assets;
mod exports;
mod fields;
mod products;
mod render;
mod state;

use axum::{
    extract::DefaultBodyLimit,
    routing::{get, patch, post, put},
    Json, Router,
};
use serde_json::{json, Value};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use state::App;
use std::{path::PathBuf, sync::Arc, time::Duration};
use tower_http::cors::{Any, CorsLayer};

async fn health() -> Json<Value> {
    Json(json!({"status":"ok"}))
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
    assets::scan(&app).await?;
    let scanner = app.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(30));
        loop {
            tick.tick().await;
            if let Err(e) = assets::scan(&scanner).await {
                eprintln!("扫描失败 {e}")
            }
        }
    });
    let router = Router::new()
        .route("/api/font", get(exports::font))
        .route("/api/health", get(health))
        .route("/api/assets", get(assets::assets))
        .route("/api/assets/scan", post(assets::rescan))
        .route("/api/assets/import", post(assets::import_asset))
        .route("/api/assets/{id}", patch(assets::rename_asset).delete(assets::delete_asset))
        .route("/api/files/{id}", get(assets::file))
        .route("/api/files/{id}/thumb", get(assets::thumb))
        .route("/api/products", get(products::products))
        .route("/api/products/rename", post(products::rename))
        .route("/api/template/version", get(products::version))
        .route("/api/template", put(products::save))
        .route("/api/exports", get(exports::exports).post(exports::export))
        .route("/api/exports/{id}", get(exports::download))
        .layer(DefaultBodyLimit::max(24 * 1024 * 1024))
        .layer(axum::middleware::from_fn_with_state(
            app.clone(),
            state::authorize,
        ))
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
