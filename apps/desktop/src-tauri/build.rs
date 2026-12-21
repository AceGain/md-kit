fn main() {
    // Tauri walks bundle resources even in cargo test and tauri dev on a clean checkout.
    if std::env::var("PROFILE").as_deref() == Ok("debug") {
        std::fs::create_dir_all("../../cli/dist").expect("create CLI resource directory");
    }
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.png");
    tauri_build::build()
}
