//! The listener's choices.

use serde::{Deserialize, Serialize};

use crate::lyrics::{Script, Wanted};
use crate::youtube::Collection;

/// Middle of each equalizer band, in Hz
const BANDS: [u32; 10] = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const MOST_GAIN: f32 = 12.0;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub autoplay: bool,
    pub normalize: bool,
    pub equalizer: bool,
    /// Decibels for each band
    pub bands: [f32; BANDS.len()],
    pub reduce_motion: bool,
    pub reduce_transparency: bool,
    /// Whether the welcome pages are done
    pub welcomed: bool,
    pub name: String,
    pub languages: Vec<String>,
    pub genres: Vec<String>,
    pub artists: Vec<Collection>,
    /// Lean shuffling towards what is played and liked
    pub smart_shuffle: bool,
    pub download_quality: Quality,
    /// Download free songs when they are liked
    pub download_liked: bool,
    /// Never download over a metered connection
    pub unmetered_only: bool,
    /// Megabytes the web view may keep, or 0 to let it decide. Used from the next opening.
    pub cache_limit: u32,
    pub auto_backup: bool,
    pub auto_update: bool,
    /// Closing the window leaves the music on
    pub close_to_tray: bool,
    /// Name each new song while another app is in front
    pub notifications: bool,
    /// mpv's name for a sound device, or empty to follow Windows
    pub device: String,
    /// Percent
    pub mini_opacity: u8,
    /// The mini player bends what is behind it
    pub mini_glass: bool,
    /// How free songs are streamed
    pub stream_quality: Quality,
    pub metered_quality: Quality,
    /// The app's own language, such as "hi", or empty to follow Windows
    pub language: String,
    pub lyrics_script: Script,
    pub lrclib: bool,
    pub kugou: bool,
    pub lyrics_ovh: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    /// A small MP3 where there is one
    Low,
    /// MP3
    #[default]
    High,
    /// FLAC where there is one
    Best,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            autoplay: true,
            normalize: false,
            equalizer: false,
            bands: [0.0; BANDS.len()],
            reduce_motion: false,
            reduce_transparency: false,
            welcomed: false,
            name: String::new(),
            languages: Vec::new(),
            genres: Vec::new(),
            artists: Vec::new(),
            smart_shuffle: true,
            download_quality: Quality::High,
            download_liked: false,
            unmetered_only: true,
            cache_limit: 1024,
            auto_backup: true,
            auto_update: true,
            close_to_tray: true,
            notifications: true,
            device: String::new(),
            mini_opacity: 100,
            mini_glass: true,
            stream_quality: Quality::High,
            metered_quality: Quality::Low,
            language: String::new(),
            lyrics_script: Script::Original,
            lrclib: true,
            kugou: true,
            lyrics_ovh: true,
        }
    }
}

impl Settings {
    pub fn lyrics(&self) -> Wanted {
        Wanted {
            script: self.lyrics_script,
            lrclib: self.lrclib,
            kugou: self.kugou,
            lyrics_ovh: self.lyrics_ovh,
        }
    }

    /// The same choices as mpv sound filters.
    pub fn filters(&self) -> String {
        let mut filters = Vec::new();
        if self.normalize {
            filters.push("lavfi=[dynaudnorm=g=31:m=4]".to_string());
        }
        if self.equalizer && self.bands.iter().any(|gain| *gain != 0.0) {
            let gains = self.bands.map(|gain| {
                if gain.is_finite() {
                    gain.clamp(-MOST_GAIN, MOST_GAIN)
                } else {
                    0.0
                }
            });
            // Turned down first by the largest boost, so nothing distorts.
            let room = gains.iter().fold(0.0f32, |most, gain| most.max(*gain));
            let bands = BANDS.iter().zip(gains).filter(|(_, gain)| *gain != 0.0);
            let bands: Vec<String> = bands
                .map(|(hz, gain)| format!("equalizer=f={hz}:t=o:w=1:g={gain}"))
                .collect();
            filters.push(format!("lavfi=[volume=-{room}dB,{}]", bands.join(",")));
        }
        filters.join(",")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_follow_the_choices() {
        let mut settings = Settings {
            equalizer: true,
            ..Settings::default()
        };
        assert_eq!(settings.filters(), "");
        settings.bands[0] = 40.0;
        settings.bands[5] = -3.0;
        settings.normalize = true;
        assert_eq!(
            settings.filters(),
            "lavfi=[dynaudnorm=g=31:m=4],lavfi=[volume=-12dB,equalizer=f=31:t=o:w=1:g=12,equalizer=f=1000:t=o:w=1:g=-3]"
        );
        // Settings from an older version lack newer choices.
        let old: Settings = serde_json::from_str(r#"{"normalize":true}"#).unwrap();
        assert!(old.autoplay && old.normalize);
    }
}
