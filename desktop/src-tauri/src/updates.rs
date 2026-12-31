//! New versions, from the project's releases on GitHub.
//!
//! A version is downloaded while the app is open and put in place when it quits, or at once
//! if the listener asks. The updater refuses anything not signed with the project's key.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::error::{Error, Result};
use crate::settings::Settings;
use crate::{lock, network};

/// Opening comes first.
const FIRST_LOOK: Duration = Duration::from_secs(12);
const LOOK_EVERY: Duration = Duration::from_secs(4 * 60 * 60);

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    #[default]
    Idle,
    Checking,
    Available,
    Downloading,
    Ready,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Status {
    pub stage: Stage,
    /// The new version, when there is one
    pub version: Option<String>,
    pub notes: String,
    /// From 0 to 1
    pub progress: f64,
    /// Milliseconds since 1970
    pub checked: Option<u64>,
    pub error: Option<String>,
}

#[derive(Default)]
pub struct Updates {
    status: Mutex<Status>,
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    busy: AtomicBool,
}

fn failed(error: impl std::fmt::Display) -> Error {
    eprintln!("Update: {error}");
    Error::Other("Updates could not be checked just now. AuraMusic will try again later.".into())
}

impl Updates {
    pub fn status(&self) -> Status {
        lock(&self.status).clone()
    }
}

fn show(app: &AppHandle, change: impl FnOnce(&mut Status)) {
    let updates = app.state::<Updates>();
    let status = {
        let mut status = lock(&updates.status);
        change(&mut status);
        status.clone()
    };
    let _ = app.emit("update", status);
}

/// Looks for a newer version and, with `download`, fetches it.
pub async fn look(app: &AppHandle, download: bool) -> Result<()> {
    let updates = app.state::<Updates>();
    if updates.busy.swap(true, Ordering::AcqRel) {
        return Ok(());
    }
    let done = find(app, &updates, download).await;
    updates.busy.store(false, Ordering::Release);
    if let Err(error) = &done {
        let text = error.to_string();
        show(app, |status| {
            // A version found earlier can still be fetched.
            status.stage = if status.version.is_some() {
                Stage::Available
            } else {
                Stage::Idle
            };
            status.error = Some(text);
        });
    }
    done
}

async fn find(app: &AppHandle, updates: &Updates, download: bool) -> Result<()> {
    if updates.status().stage == Stage::Ready {
        return Ok(());
    }
    show(app, |status| {
        status.stage = Stage::Checking;
        status.error = None;
    });
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(failed)?;
    let found = updater.check().await.map_err(failed)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64);
    show(app, |status| {
        *status = Status {
            stage: if found.is_some() { Stage::Available } else { Stage::Idle },
            version: found.as_ref().map(|update| update.version.clone()),
            notes: found
                .as_ref()
                .and_then(|update| update.body.clone())
                .unwrap_or_default(),
            checked: Some(now),
            ..Status::default()
        };
    });
    let Some(mut update) = found.filter(|_| download) else {
        return Ok(());
    };
    // Looking is quick or not at all. A slow connection still gets its download.
    update.timeout = None;
    show(app, |status| status.stage = Stage::Downloading);
    let (mut received, mut told) = (0usize, 0.0);
    let bytes = update
        .download(
            |more, total| {
                received += more;
                let progress = total.map_or(0.0, |total| received as f64 / total.max(1) as f64);
                if progress - told >= 0.01 {
                    told = progress;
                    show(app, |status| status.progress = progress);
                }
            },
            || {},
        )
        .await
        .map_err(failed)?;
    *lock(&updates.ready) = Some((update, bytes));
    show(app, |status| {
        status.stage = Stage::Ready;
        status.progress = 1.0;
    });
    Ok(())
}

/// Looks now and then for as long as the app is open.
pub fn follow(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_LOOK).await;
        loop {
            let settings = lock(&app.state::<Mutex<Settings>>()).clone();
            if settings.auto_update && !(settings.unmetered_only && network::metered()) {
                // Nobody asked, so nobody needs to hear that it failed.
                let _ = look(&app, true).await;
            }
            tokio::time::sleep(LOOK_EVERY).await;
        }
    });
}

/// Windows ends programs quickly while it shuts down, and half an update is worse than none.
fn shutting_down() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SHUTTINGDOWN};
        // SAFETY: only reads a number.
        unsafe { GetSystemMetrics(SM_SHUTTINGDOWN) != 0 }
    }
    #[cfg(not(windows))]
    false
}

/// Puts a downloaded version in place. The app ends here when there is one.
pub fn install(app: &AppHandle, reopen: bool) -> Result<()> {
    if !reopen && shutting_down() {
        return Ok(());
    }
    let Some((update, bytes)) = lock(&app.state::<Updates>().ready).take() else {
        return Ok(());
    };
    let done = update.restart_after_install(reopen).install(bytes);
    done.map_err(|error| Error::Other(format!("The update could not be installed: {error}")))
}
