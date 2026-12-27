//! Changes that have not reached the server yet, in one small SQLite file.
//!
//! The interface decides what an entry means. Here it is text that belongs to one person: every
//! statement is fixed, takes its values as parameters, and names the person it is for.

use rusqlite::{params, Connection, OptionalExtension};
use std::{path::Path, sync::Mutex};
use tauri::State;

/// Far more than a full page takes. Keeps a fault in the interface from filling the disk.
const MAX_BODY: usize = 8 * 1024 * 1024;

pub struct Outbox(Mutex<Option<Connection>>);

type Answer<T> = Result<T, String>;

impl Outbox {
    /// Without its file Orbyt still opens and works online; only keeping changes fails, and says so.
    pub fn open(path: &Path) -> Self {
        let connection = Connection::open(path).and_then(prepare);
        if let Err(error) = &connection {
            eprintln!("outbox could not be opened: {error}");
        }
        Self(Mutex::new(connection.ok()))
    }

    fn with<T>(&self, work: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Answer<T> {
        let guard = self.0.lock().map_err(|_| "storage is busy".to_string())?;
        let connection = guard.as_ref().ok_or("storage is not available")?;
        work(connection).map_err(|error| error.to_string())
    }

    fn all(&self, user: &str) -> Answer<Vec<String>> {
        self.with(|c| {
            let mut statement = c.prepare_cached("SELECT body FROM operations WHERE user = ?1 ORDER BY position, id")?;
            let entries = statement.query_map([user], |row| row.get(0))?.collect::<rusqlite::Result<Vec<String>>>();
            entries
        })
    }

    fn put(&self, user: &str, id: &str, position: i64, body: &str) -> Answer<()> {
        if user.is_empty() || id.is_empty() || body.len() > MAX_BODY {
            return Err("this can't be stored".into());
        }
        self.with(|c| {
            c.prepare_cached(
                "INSERT INTO operations (user, id, position, body) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT (user, id) DO UPDATE SET position = excluded.position, body = excluded.body",
            )?
            .execute(params![user, id, position, body])
        })?;
        Ok(())
    }

    fn remove(&self, user: &str, id: &str) -> Answer<()> {
        self.with(|c| c.prepare_cached("DELETE FROM operations WHERE user = ?1 AND id = ?2")?.execute([user, id]))?;
        Ok(())
    }

    fn account(&self) -> Answer<Option<String>> {
        self.with(|c| c.query_row("SELECT body FROM account WHERE one = 1", [], |row| row.get(0)).optional())
    }

    fn set_account(&self, body: Option<&str>) -> Answer<()> {
        self.with(|c| match body {
            Some(body) => c.execute("INSERT INTO account (one, body) VALUES (1, ?1) ON CONFLICT (one) DO UPDATE SET body = excluded.body", [body]),
            None => c.execute("DELETE FROM account", []),
        })?;
        Ok(())
    }
}

fn prepare(connection: Connection) -> rusqlite::Result<Connection> {
    // FULL: what was reported as kept is on the disk, even if the power goes a moment later.
    connection.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = FULL;
         PRAGMA secure_delete = ON;
         CREATE TABLE IF NOT EXISTS operations (user TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (user, id)) WITHOUT ROWID;
         CREATE TABLE IF NOT EXISTS account (one INTEGER PRIMARY KEY CHECK (one = 1), body TEXT NOT NULL);",
    )?;
    Ok(connection)
}

#[tauri::command(async)]
pub fn outbox_all(outbox: State<Outbox>, user: String) -> Answer<Vec<String>> {
    outbox.all(&user)
}

#[tauri::command(async)]
pub fn outbox_put(outbox: State<Outbox>, user: String, id: String, position: i64, body: String) -> Answer<()> {
    outbox.put(&user, &id, position, &body)
}

#[tauri::command(async)]
pub fn outbox_remove(outbox: State<Outbox>, user: String, id: String) -> Answer<()> {
    outbox.remove(&user, &id)
}

#[tauri::command(async)]
pub fn account_get(outbox: State<Outbox>) -> Answer<Option<String>> {
    outbox.account()
}

#[tauri::command(async)]
pub fn account_set(outbox: State<Outbox>, body: Option<String>) -> Answer<()> {
    outbox.set_account(body.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn outbox() -> Outbox {
        Outbox(Mutex::new(Some(prepare(Connection::open_in_memory().unwrap()).unwrap())))
    }

    #[test]
    fn keeps_entries_in_order_and_replaces_them() {
        let o = outbox();
        o.put("me", "b", 2, "second").unwrap();
        o.put("me", "a", 1, "first").unwrap();
        o.put("me", "b", 3, "second, newer").unwrap();
        assert_eq!(o.all("me").unwrap(), ["first", "second, newer"]);
        o.remove("me", "a").unwrap();
        assert_eq!(o.all("me").unwrap(), ["second, newer"]);
    }

    #[test]
    fn keeps_people_apart() {
        let o = outbox();
        o.put("me", "a", 1, "mine").unwrap();
        o.put("you", "a", 1, "yours").unwrap();
        o.remove("you", "a").unwrap();
        assert_eq!(o.all("me").unwrap(), ["mine"]);
        assert!(o.all("you").unwrap().is_empty());
        assert!(o.all("' OR 1=1 --").unwrap().is_empty());
    }

    #[test]
    fn survives_being_closed() {
        let path = std::env::temp_dir().join(format!("orbyt-outbox-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        Outbox::open(&path).put("me", "a", 1, "kept").unwrap();
        assert_eq!(Outbox::open(&path).all("me").unwrap(), ["kept"]);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn remembers_one_account_until_it_is_forgotten() {
        let o = outbox();
        o.set_account(Some("one")).unwrap();
        o.set_account(Some("two")).unwrap();
        assert_eq!(o.account().unwrap().as_deref(), Some("two"));
        o.set_account(None).unwrap();
        assert_eq!(o.account().unwrap(), None);
    }

    #[test]
    fn says_so_when_there_is_no_storage() {
        let o = Outbox(Mutex::new(None));
        assert!(o.put("me", "a", 1, "x").is_err());
        assert!(outbox().put("", "a", 1, "x").is_err());
    }
}
