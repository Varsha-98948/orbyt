fn main() {
    // Naming the commands turns them off for every window that a capability does not list.
    let commands = tauri_build::AppManifest::new().commands(&["outbox_all", "outbox_put", "outbox_remove", "account_get", "account_set"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("could not prepare the build");
}
