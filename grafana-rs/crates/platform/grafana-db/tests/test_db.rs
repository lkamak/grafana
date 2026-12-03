use grafana_db::test_db::{Dialect, TestDb};
use sqlx::{AnyConnection, Connection};

#[tokio::test]
async fn connects_to_the_database_selected_by_grafana_test_db() {
    let db = TestDb::from_env().unwrap();
    sqlx::any::install_default_drivers();
    let mut conn = AnyConnection::connect(&db.url).await.unwrap();

    let sql = match db.dialect {
        Dialect::Sqlite => "SELECT sqlite_version()",
        Dialect::Postgres => "SELECT version()",
        Dialect::MySql => "SELECT @@version_comment",
    };
    let reported: String = sqlx::query_scalar(sql).fetch_one(&mut conn).await.unwrap();
    println!("{:?} reports {reported:?}", db.dialect);

    match db.dialect {
        Dialect::Sqlite => assert!(reported.starts_with("3."), "{reported}"),
        Dialect::Postgres => assert!(reported.contains("PostgreSQL"), "{reported}"),
        // Only MySQL accepts `@@` system variables, and distro builds replace the
        // "MySQL Community Server" comment (Ubuntu reports "(Ubuntu)").
        Dialect::MySql => assert!(!reported.is_empty()),
    }
}
