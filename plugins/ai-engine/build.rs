const COMMANDS: &[&str] = &[
    "request",
    "cancel_request",
    "status",
    "key_status",
    "set_api_key",
    "clear_api_key",
    "set_quotas",
];

fn main() {
    // The proxy URL is compiled in from build config (never hardcoded).
    println!("cargo:rerun-if-env-changed=TIMBRE_SUPABASE_URL");
    tauri_plugin::Builder::new(COMMANDS).build();
}
