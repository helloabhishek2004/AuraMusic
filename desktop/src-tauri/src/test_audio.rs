//! Quiet tones for tests, so no music needs to be stored in the project.

use std::path::{Path, PathBuf};

const RATE: u32 = 8000;

pub fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("aura-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

pub fn write_tone(path: &Path, seconds: u32) {
    let samples = RATE * seconds;
    let size = samples * 2;
    let mut bytes = Vec::with_capacity(44 + size as usize);
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + size).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&RATE.to_le_bytes());
    bytes.extend_from_slice(&(RATE * 2).to_le_bytes());
    bytes.extend_from_slice(&2u16.to_le_bytes());
    bytes.extend_from_slice(&16u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&size.to_le_bytes());
    for i in 0..samples {
        let wave = (i as f32 * 440.0 * std::f32::consts::TAU / RATE as f32).sin();
        bytes.extend_from_slice(&((wave * 1500.0) as i16).to_le_bytes());
    }
    std::fs::write(path, bytes).unwrap();
}
