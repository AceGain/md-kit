fn main() {
    // Like the desktop app, the standalone CLI must work on a clean Windows
    // installation without a separately installed Visual C++ runtime.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        static_vcruntime::metabuild();
    }
}
