//! The icon beside the clock, which keeps the music within reach while the window is away.

use std::sync::Mutex;

use tauri::menu::{Menu, MenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::error::Result;
use crate::library::Track;
use crate::settings::Settings;
use crate::{lock, window, SharedPlayer};

const ID: &str = "main";
/// Windows cuts longer ones off.
const MOST_LETTERS: usize = 120;

/// Open, Mini Player, Play or Pause, Next, Previous, Quit
const WORDS: [&str; 6] = [
    "Open AuraMusic",
    "Mini Player",
    "Play or Pause",
    "Next",
    "Previous",
    "Quit",
];

fn menu(app: &AppHandle, [open, mini, toggle, next, previous, quit]: [&str; 6]) -> Result<Menu<Wry>> {
    let menu = MenuBuilder::new(app)
        .text("open", open)
        .text("mini", mini)
        .separator()
        .text("toggle", toggle)
        .text("next", next)
        .text("previous", previous)
        .separator()
        .text("quit", quit)
        .build()?;
    Ok(menu)
}

/// Writes the menu again, in the app's language.
pub fn speak(app: &AppHandle, words: [String; 6]) {
    let Some(tray) = app.tray_by_id(ID) else { return };
    let named = menu(app, words.each_ref().map(String::as_str)).and_then(|menu| Ok(tray.set_menu(Some(menu))?));
    if let Err(error) = named {
        eprintln!("The tray menu kept its language: {error}");
    }
}

pub fn create(app: &AppHandle) -> Result<()> {
    let name = &app.package_info().name;
    let menu = menu(app, WORDS)?;
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip(name)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| act(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                window::show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn act(app: &AppHandle, choice: &str) {
    if choice == "quit" {
        return app.exit(0);
    }
    // The menu's thread draws every window, so it does not wait for the player.
    let (app, choice) = (app.clone(), choice.to_string());
    tauri::async_runtime::spawn_blocking(move || {
        let player = app.state::<SharedPlayer>();
        let done = match choice.as_str() {
            "toggle" => player.toggle(),
            "next" => player.next(),
            "previous" => player.previous(),
            "mini" => window::mini(&app, true),
            _ => {
                window::show(&app);
                Ok(())
            }
        };
        if let Err(error) = done {
            eprintln!("The tray menu failed: {error}");
        }
    });
}

/// Call on the interface thread.
pub fn name_song(app: &AppHandle, track: Option<&Track>) {
    let Some(tray) = app.tray_by_id(ID) else { return };
    let text = track.map_or_else(
        || app.package_info().name.clone(),
        |track| format!("{} – {}", track.title, track.artist),
    );
    let _ = tray.set_tooltip(Some(text.chars().take(MOST_LETTERS).collect::<String>()));
}

pub fn wanted(app: &AppHandle) -> bool {
    lock(&app.state::<Mutex<Settings>>()).close_to_tray && app.tray_by_id(ID).is_some()
}
