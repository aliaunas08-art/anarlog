//! The two upstreams behind [`EngineConfig`]. Both take the same prepared
//! request; only how it is authenticated and where it goes differ.

use crate::config::{ANTHROPIC_API_VERSION, EngineAuth, EngineConfig};
use crate::error::{EngineError, Result, codes};
use crate::request::PreparedRequest;

/// One outbound call. `credential` is the key (DIRECT) or user token (PROXY).
pub trait Upstream {
    fn send(
        &self,
        request: &PreparedRequest,
        credential: &str,
    ) -> impl std::future::Future<Output = Result<reqwest::Response>> + Send;
}

/// DIRECT mode: `POST {endpoint}{path}` with the key in the configured header.
/// The key goes only to this host, only in a header, never in the URL (C3.3).
pub struct DirectUpstream {
    client: reqwest::Client,
    config: EngineConfig,
}

impl DirectUpstream {
    pub fn new(config: EngineConfig) -> Self {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_default();
        Self { client, config }
    }
}

impl Upstream for DirectUpstream {
    async fn send(&self, request: &PreparedRequest, credential: &str) -> Result<reqwest::Response> {
        let EngineAuth::KeychainApiKey { header, .. } = &self.config.auth;
        let url = self
            .config
            .endpoint
            .join(request.path)
            .map_err(|_| EngineError::new(codes::INVALID_REQUEST, "bad endpoint"))?;
        let mut builder = self
            .client
            .post(url)
            .header(*header, credential)
            .header("anthropic-version", ANTHROPIC_API_VERSION)
            .header("content-type", "application/json")
            .json(&request.body);
        if !request.betas.is_empty() {
            builder = builder.header("anthropic-beta", request.betas.join(","));
        }
        builder.send().await.map_err(|error| {
            tracing::warn!(
                timeout = error.is_timeout(),
                connect = error.is_connect(),
                "ai_engine_network_error"
            );
            EngineError::new(codes::UNAVAILABLE, "the AI service can't be reached")
        })
    }
}

/// PROXY mode: our Supabase Edge Function (`backend/supabase/functions/ai-proxy`).
/// It exposes the same `/v1/messages` paths and response format as
/// Anthropic, holds our Anthropic key server-side, pins the model again and
/// enforces per-user quotas, rate limits and the kill switch.
///
/// Sent: the prepared body, allowed betas, the feature name, and the
/// signed-in user's token as `authorization: Bearer`. No key from this Mac.
pub struct ProxyUpstream {
    client: reqwest::Client,
    endpoint: url::Url,
}

impl ProxyUpstream {
    pub fn new(endpoint: url::Url) -> Self {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_default();
        Self { client, endpoint }
    }

    pub fn host(&self) -> String {
        self.endpoint.host_str().unwrap_or_default().to_string()
    }

    pub async fn send_for(
        &self,
        request: &PreparedRequest,
        token: &str,
        feature: &str,
    ) -> Result<reqwest::Response> {
        // Url::join would drop the function path, so append the API path.
        let url = format!(
            "{}{}",
            self.endpoint.as_str().trim_end_matches('/'),
            request.path
        );
        let mut builder = self
            .client
            .post(url)
            .bearer_auth(token)
            .header("content-type", "application/json")
            .header("x-timbre-feature", feature)
            .json(&request.body);
        if !request.betas.is_empty() {
            builder = builder.header("anthropic-beta", request.betas.join(","));
        }
        builder.send().await.map_err(|error| {
            tracing::warn!(
                timeout = error.is_timeout(),
                connect = error.is_connect(),
                "ai_engine_proxy_network_error"
            );
            EngineError::new(codes::UNAVAILABLE, "Timbre AI can't be reached")
        })
    }
}
