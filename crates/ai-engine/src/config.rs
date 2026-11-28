//! The ONE place the Engine's endpoint, auth header and mode come from.
//!
//! Feature code never sees an endpoint, a header or a key: it hands the
//! Engine a Messages API body and gets the response back.
//!
//! Routing per request (see `Engine::run`):
//! 1. A key in this Mac's Keychain (BYOK) -> DIRECT to Anthropic. The proxy
//!    is not contacted and nothing is counted server-side.
//! 2. No key, proxy configured, user signed in -> PROXY (our Supabase Edge
//!    Function), authenticated with the user's sign-in token.
//! 3. Otherwise -> `ai.signed_out` / `ai.no_key`: AI pauses, the rest of
//!    the app keeps working.

use url::Url;

/// The pinned model. Every Messages request is sent with this id; whatever
/// model the caller asked for is overwritten (C7.2). Not read from settings.
pub const HAIKU_MODEL: &str = "claude-haiku-5-5";

/// The Messages API version the Engine sends. Requests from the webview may
/// carry their own `anthropic-version`; it is ignored.
pub const ANTHROPIC_API_VERSION: &str = "2026-10-21";

/// DIRECT mode endpoint.
pub const DIRECT_ENDPOINT: &str = "https://api.anthropic.com";

/// Path of the AI proxy Edge Function under the Supabase project URL.
pub const PROXY_FUNCTION_PATH: &str = "/functions/v1/ai-proxy";

/// Keychain item (service `<bundle id>.ai-engine`) holding the DIRECT mode
/// key. The key is written by `set_api_key` and read only by the Engine.
pub const KEYCHAIN_SERVICE_SUFFIX: &str = "ai-engine";
pub const KEYCHAIN_KEY_ITEM: &str = "anthropic-api-key";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EngineMode {
    /// Calls Anthropic directly with a key from this Mac's Keychain.
    Direct,
    /// Calls our hosted proxy with the signed-in user's token.
    Proxy,
}

/// How the auth header is produced.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EngineAuth {
    /// `x-api-key: <key>`, the key read from the Keychain on every request.
    KeychainApiKey {
        header: &'static str,
        item: &'static str,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EngineConfig {
    pub mode: EngineMode,
    pub endpoint: Url,
    pub auth: EngineAuth,
}

impl EngineConfig {
    pub fn direct() -> Self {
        Self::direct_at(Url::parse(DIRECT_ENDPOINT).expect("static endpoint"))
    }

    /// Crate-private so only tests can point DIRECT mode at a stub server.
    pub(crate) fn direct_at(endpoint: Url) -> Self {
        Self {
            mode: EngineMode::Direct,
            endpoint,
            auth: EngineAuth::KeychainApiKey {
                header: "x-api-key",
                item: KEYCHAIN_KEY_ITEM,
            },
        }
    }

    pub fn endpoint_host(&self) -> String {
        self.endpoint.host_str().unwrap_or_default().to_string()
    }
}

/// Resolves the DIRECT config (the user's own key, BYOK).
///
/// ASPC_BASE C7.6: no developer key ever ships in the app. Users without
/// their own key go through the proxy ([`proxy_endpoint`]), which holds our
/// key server-side.
pub fn resolve_engine_config() -> EngineConfig {
    EngineConfig::direct()
}

/// The proxy endpoint for a Supabase project URL, e.g.
/// `https://<ref>.supabase.co` -> `https://<ref>.supabase.co/functions/v1/ai-proxy`.
/// The URL comes from build config (`TIMBRE_SUPABASE_URL`), never from code.
/// Only https is accepted, except http on localhost for tests.
pub fn proxy_endpoint(supabase_url: Option<&str>) -> Option<Url> {
    let base = supabase_url?.trim().trim_end_matches('/');
    if base.is_empty() {
        return None;
    }
    let url = Url::parse(&format!("{base}{PROXY_FUNCTION_PATH}")).ok()?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    (url.scheme() == "https" || (local && url.scheme() == "http")).then_some(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_endpoint_is_built_from_the_project_url_and_requires_https() {
        assert_eq!(
            proxy_endpoint(Some("https://abc.supabase.co/"))
                .unwrap()
                .as_str(),
            "https://abc.supabase.co/functions/v1/ai-proxy"
        );
        assert_eq!(proxy_endpoint(None), None);
        assert_eq!(proxy_endpoint(Some("  ")), None);
        assert_eq!(proxy_endpoint(Some("http://abc.supabase.co")), None);
        assert!(proxy_endpoint(Some("http://127.0.0.1:9")).is_some());
    }

    #[test]
    fn resolved_config_is_direct_to_anthropic_with_a_keychain_header() {
        let config = resolve_engine_config();
        assert_eq!(config.mode, EngineMode::Direct);
        assert_eq!(config.endpoint.as_str(), "https://api.anthropic.com/");
        assert_eq!(
            config.auth,
            EngineAuth::KeychainApiKey {
                header: "x-api-key",
                item: KEYCHAIN_KEY_ITEM
            }
        );
    }
}
