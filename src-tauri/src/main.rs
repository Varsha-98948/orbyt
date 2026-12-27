// No console window next to the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod outbox;

use tauri::{
    webview::{NewWindowResponse, WebviewWindowBuilder},
    Manager, Url, WebviewUrl,
};

/// Links lead to the person's own browser. Anything that could start a program is ignored.
fn open_outside(url: &Url) {
    if matches!(url.scheme(), "https" | "http" | "mailto") {
        if let Err(error) = tauri_plugin_opener::open_url(url.as_str(), None::<&str>) {
            eprintln!("a link could not be opened: {error}");
        }
    }
}

/// Orbyt's own files, and in development the local server they come from.
fn is_orbyt(url: &Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("https", Some("tauri.localhost")) | ("tauri", Some("localhost")) => true,
        ("http", Some("localhost")) => cfg!(debug_assertions) && url.port() == Some(5173),
        _ => false,
    }
}

fn main() {
    tauri::Builder::default()
        // Opening Orbyt a second time brings back the window that is already there.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let folder = app.path().app_data_dir()?;
            std::fs::create_dir_all(&folder)?;
            app.manage(outbox::Outbox::open(&folder.join("outbox.db")));
            WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Orbyt")
                .inner_size(1200.0, 800.0)
                .min_inner_size(380.0, 560.0)
                .center()
                // Signing in works like on the website only from a secure address.
                .use_https_scheme(true)
                .on_navigation(|url| {
                    let stay = is_orbyt(url) || url.as_str() == "about:blank";
                    if !stay {
                        open_outside(url);
                    }
                    stay
                })
                .on_new_window(|url, _| {
                    // The study notepad is an empty window that Orbyt fills itself.
                    if url.as_str() == "about:blank" {
                        return NewWindowResponse::Allow;
                    }
                    open_outside(&url);
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![outbox::outbox_all, outbox::outbox_put, outbox::outbox_remove, outbox::account_get, outbox::account_set])
        .run(tauri::generate_context!())
        .expect("Orbyt could not start");
}

#[cfg(test)]
mod tests {
    use super::is_orbyt;

    #[test]
    fn only_its_own_pages_open_inside() {
        let own = |url: &str| is_orbyt(&url.parse().unwrap());
        assert!(own("https://tauri.localhost/pages"));
        assert!(!own("https://tauri.localhost.evil.example/"));
        assert!(!own("https://chatgpt.com/"));
        assert!(!own("file:///C:/Windows/system32/calc.exe"));
    }
}
