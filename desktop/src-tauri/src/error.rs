use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("The audio engine could not be loaded: {0}")]
    AudioLibrary(#[from] libloading::Error),
    #[error("The audio engine refused {action}: {reason}")]
    Audio { action: String, reason: String },
    #[error("The library could not be read or saved: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("{0}")]
    File(#[from] std::io::Error),
    #[error("{0}")]
    App(#[from] tauri::Error),
    #[error("That song is no longer in the library")]
    MissingTrack,
    #[error("The music service could not be reached. Check your connection and try again.")]
    Unreachable(#[from] reqwest::Error),
    #[error("{0}")]
    Other(String),
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub type Result<T> = std::result::Result<T, Error>;
