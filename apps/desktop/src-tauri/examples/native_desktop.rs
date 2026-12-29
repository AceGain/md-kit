// The WebView regression runner builds with an isolated TAURI_CONFIG.
// Keep that configuration out of the developer's usual md-kit executable.
fn main() {
    md_kit_lib::run();
}
