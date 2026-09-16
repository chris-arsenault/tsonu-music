use super::AppState;
use crate::{db, ApiError};
use serde_json::Value;

impl AppState {
    pub(crate) async fn save_song(
        &self,
        song_id: &str,
        document: &Value,
    ) -> Result<db::SongSaveResult, ApiError> {
        let mut result = db::save_song(&self.db, song_id, document).await?;
        if result.published {
            // The catalog API is no-store. Invalidation refreshes cached page/OG
            // HTML after the database commit, and is safe to retry by saving again.
            let paths = [
                "/music",
                "/catalog*",
                "/songs/*",
                "/tracks/*",
                "/releases/*",
            ]
            .into_iter()
            .map(str::to_string)
            .collect();
            if let Err(error) = self.invalidate_manifest_paths(song_id, paths).await {
                tracing::error!(song_id, message = %error.message, "Song saved but page cache refresh failed");
                result.cache_warning = Some("Saved successfully, but cached page previews could not be refreshed. Save again to retry.".to_string());
            }
        }
        Ok(result)
    }
}
