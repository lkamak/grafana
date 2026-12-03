//! Selects the database tests run against, with the same environment variables, credentials and
//! database names as Go's `pkg/services/sqlstore/sqlutil/sqlutil.go` and the devenv
//! `postgres_tests` and `mysql_tests` blocks.
//!
//! - `GRAFANA_TEST_DB`: `sqlite` (the default; Go's `sqlite3` also works), `postgres` or `mysql`.
//! - `POSTGRES_HOST`, `POSTGRES_PORT`: default `localhost:5432`.
//! - `MYSQL_HOST`, `MYSQL_PORT`: default `localhost:3306`.

use std::env;
use std::io;

use tempfile::TempDir;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Dialect {
    Sqlite,
    Postgres,
    MySql,
}

#[derive(Debug)]
pub struct TestDb {
    pub dialect: Dialect,
    /// A sqlx connection URL.
    pub url: String,
    /// Holds the SQLite file; dropping the `TestDb` deletes it.
    _dir: Option<TempDir>,
}

impl TestDb {
    pub fn from_env() -> io::Result<Self> {
        match env::var("GRAFANA_TEST_DB").as_deref() {
            Err(_) | Ok("sqlite" | "sqlite3") => {
                let dir = tempfile::Builder::new().prefix("grafana-test").tempdir()?;
                Ok(Self {
                    dialect: Dialect::Sqlite,
                    url: format!(
                        "sqlite://{}?mode=rwc",
                        dir.path().join("grafana.db").display()
                    ),
                    _dir: Some(dir),
                })
            }
            Ok("postgres") => Ok(Self {
                dialect: Dialect::Postgres,
                url: format!(
                    "postgres://grafanatest:grafanatest@{}/grafanatest?sslmode=disable",
                    address("POSTGRES", 5432)
                ),
                _dir: None,
            }),
            Ok("mysql") => Ok(Self {
                dialect: Dialect::MySql,
                url: format!(
                    "mysql://grafana:password@{}/grafana_tests",
                    address("MYSQL", 3306)
                ),
                _dir: None,
            }),
            Ok(other) => Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("unknown GRAFANA_TEST_DB {other:?}; expected sqlite, postgres or mysql"),
            )),
        }
    }
}

fn address(prefix: &str, default_port: u16) -> String {
    let host = env::var(format!("{prefix}_HOST")).unwrap_or_else(|_| "localhost".into());
    let port = env::var(format!("{prefix}_PORT")).unwrap_or_else(|_| default_port.to_string());
    format!("{host}:{port}")
}
