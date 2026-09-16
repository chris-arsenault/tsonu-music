use crate::ApiError;
use serde_json::Value;
use std::collections::HashSet;

/// Rename only the song-derived part of a label. Independently authored version
/// names remain independent, including recordings whose title is just "Live".
pub(crate) struct SongRename {
    pub song_id: String,
    pub old_title: String,
    pub title: String,
    pub old_slug: String,
    pub slug: String,
}

impl SongRename {
    pub fn new(previous: &Value, next: &Value) -> Option<Self> {
        let old_title = previous["title"].as_str()?;
        let title = next["title"].as_str()?.trim();
        if old_title == title {
            return None;
        }
        Some(Self {
            song_id: previous["songId"].as_str()?.to_string(),
            old_title: old_title.to_string(),
            title: title.to_string(),
            old_slug: previous["slug"].as_str()?.to_string(),
            slug: crate::publish_builder::slugify_component(title),
        })
    }

    pub fn song(&self, song: &mut Value) {
        song["title"] = self.title.clone().into();
        song["slug"] = self.slug.clone().into();
        if let Some(recordings) = song["recordings"].as_array_mut() {
            for recording in recordings {
                self.label(recording);
            }
        }
    }

    pub fn label(&self, document: &mut Value) {
        let old = document["title"].as_str().unwrap_or_default();
        let title = self.title_label(old);
        let slug = document["slug"].as_str().unwrap_or_default();
        let next_slug = if slug == self.old_slug {
            self.slug.clone()
        } else if let Some(suffix) = slug.strip_prefix(&format!("{}-", self.old_slug)) {
            format!("{}-{suffix}", self.slug)
        } else if title != old {
            crate::publish_builder::slugify_component(&title)
        } else {
            slug.to_string()
        };
        document["title"] = title.into();
        document["slug"] = next_slug.into();
    }

    fn title_label(&self, label: &str) -> String {
        if label.eq_ignore_ascii_case(&self.old_title) {
            return self.title.clone();
        }
        if let Some(prefix) = label.get(..self.old_title.len()) {
            let suffix = &label[self.old_title.len()..];
            if prefix.eq_ignore_ascii_case(&self.old_title)
                && [" ", ": "]
                    .iter()
                    .any(|separator| suffix.starts_with(separator))
            {
                return format!("{}{suffix}", self.title);
            }
        }
        label.to_string()
    }

    pub fn track(&self, track: &mut Value) {
        // A release can still contain an older published snapshot than the
        // draft song. Use that snapshot's own song title when renaming it.
        if let Some(old_title) = track["songTitle"]
            .as_str()
            .filter(|title| *title != self.old_title)
        {
            let published = Self {
                song_id: self.song_id.clone(),
                old_title: old_title.to_string(),
                title: self.title.clone(),
                old_slug: crate::publish_builder::slugify_component(old_title),
                slug: self.slug.clone(),
            };
            published.label(track);
            if let Some(title) = track["recordingTitle"].as_str() {
                track["recordingTitle"] = published.title_label(title).into();
            }
            track["songTitle"] = self.title.clone().into();
            return;
        }
        self.label(track);
        if track.get("songTitle").is_some() {
            track["songTitle"] = self.title.clone().into();
        }
        if let Some(title) = track["recordingTitle"].as_str() {
            track["recordingTitle"] = self.title_label(title).into();
        }
    }

    pub fn release(&self, release: &mut Value) -> Result<(), ApiError> {
        let Some(tracks) = release["tracks"].as_array_mut() else {
            return Err(ApiError::internal(
                "invalid_stored_release",
                "stored release has no tracklist",
            ));
        };
        // Reserve other songs' URLs first; disambiguate variants deterministically
        // without touching IDs or renaming an unrelated track.
        let mut used: HashSet<String> = tracks
            .iter()
            .filter(|track| track["songId"] != self.song_id)
            .filter_map(|track| track["slug"].as_str().map(str::to_string))
            .collect();
        for track in tracks
            .iter_mut()
            .filter(|track| track["songId"] == self.song_id)
        {
            self.track(track);
            let base = track["slug"].as_str().unwrap_or_default().to_string();
            let mut slug = base.clone();
            let mut suffix = 2;
            while used.contains(&slug) {
                slug = format!("{base}-{suffix}");
                suffix += 1;
            }
            used.insert(slug.clone());
            track["slug"] = slug.into();
        }
        Ok(())
    }
}
