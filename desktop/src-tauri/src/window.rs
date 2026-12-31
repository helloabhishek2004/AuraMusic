//! The main window, set up so YouTube's player works inside it.

use std::sync::{Condvar, Mutex};
#[cfg(windows)]
use std::time::{Duration, Instant};

use tauri::webview::NewWindowResponse;
use tauri::{App, AppHandle, Manager, PhysicalPosition, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

#[cfg(windows)]
use crate::crossing;
use crate::error::{Error, Result};
use crate::lock;
use crate::settings::Settings;

pub const MAIN: &str = "main";
pub const MINI: &str = "mini";
/// Space between the mini player and the edges of the screen
const MARGIN: f64 = 16.0;

/// Every window must start its browser the same way, or the second one fails to open.
struct Arguments(String);

/// Tauri's own defaults, plus the browser's media keys turned off: the app has its
/// own, and Windows would show every YouTube song twice.
const BROWSER_ARGUMENTS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,HardwareMediaKeyHandling,MediaSessionService";

fn is_youtube(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    url.scheme() == "https" && (host == "youtu.be" || host == "youtube.com" || host.ends_with(".youtube.com"))
}

/// Given by Windows when it opens the app at sign-in. It then waits beside the clock.
pub const AT_LOGIN: &str = "--at-login";

/// Ties the window to its shortcut, so the taskbar and media controls show the app's name.
pub fn name_app(identifier: &str) {
    #[cfg(windows)]
    {
        use windows::core::HSTRING;
        use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
        // SAFETY: called with a valid string, before any window exists.
        let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(identifier)) };
    }
}

/// Gives memory back while the window is minimised.
pub fn rest(window: &WebviewWindow, hidden: bool) {
    #[cfg(windows)]
    let _ = window.with_webview(move |webview| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows::core::Interface;
        let level = if hidden {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        // SAFETY: Tauri runs this on the interface thread, where WebView2 must be used.
        // Older versions of WebView2 lack this, and simply keep their memory.
        let _ = unsafe {
            webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.cast::<ICoreWebView2_19>()?.SetMemoryUsageTargetLevel(level))
        };
    });
}

/// `cache` is in megabytes, or 0 for the web view's own choice.
pub fn create(app: &App, cache: u32) -> Result<WebviewWindow> {
    let config = &app.config().app.windows[0];
    let handle = app.handle().clone();
    let at_login = std::env::args().any(|argument| argument == AT_LOGIN);
    let mut arguments = BROWSER_ARGUMENTS.to_string();
    if cache > 0 {
        arguments += &format!(" --disk-cache-size={}", u64::from(cache) * 1024 * 1024);
    }
    let window = WebviewWindowBuilder::from_config(app.handle(), config)?
        .visible(!at_login)
        .additional_browser_args(&arguments)
        // Links in YouTube's player open in the listener's own browser.
        .on_new_window(move |url, _| {
            if is_youtube(&url) {
                let _ = handle.opener().open_url(url.as_str(), None::<&str>);
            }
            NewWindowResponse::Deny
        })
        .build()?;
    app.manage(Arguments(arguments));
    #[cfg(windows)]
    {
        remove_border(&window)?;
        recover(&window)?;
        identify(&window, &app.config().identifier)?;
    }
    Ok(window)
}

/// Brings the main window to the front, from wherever it is.
pub fn show(app: &AppHandle) {
    #[cfg(windows)]
    if moves(app) && app.get_webview_window(MINI).is_some() {
        let app = app.clone();
        // Not here: this may be the thread that draws every window.
        std::thread::spawn(move || {
            let _turn = lock(&TURN);
            if !grow(&app).unwrap_or(false) {
                show_now(&app);
            }
        });
        return;
    }
    show_now(app);
}

fn show_now(app: &AppHandle) {
    if let Some(mini) = app.get_webview_window(MINI) {
        let _ = mini.destroy();
    }
    if let Some(window) = app.get_webview_window(MAIN) {
        #[cfg(windows)]
        crossing::cloak(&window, false);
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        rest(&window, false);
    }
}

pub fn hide(window: &WebviewWindow) {
    let _ = window.hide();
    rest(window, true);
}

/// One change between the two windows at a time
static TURN: Mutex<()> = Mutex::new(());
/// Whether the mini player has drawn its song
static DRAWN: (Mutex<bool>, Condvar) = (Mutex::new(false), Condvar::new());
/// How long the picture waits for that
#[cfg(windows)]
const PATIENCE: Duration = Duration::from_millis(1500);

/// The mini player says that it can be shown.
pub fn mini_drawn() {
    *lock(&DRAWN.0) = true;
    DRAWN.1.notify_all();
}

/// Whether one window should turn into the other, or just take its place
#[cfg(windows)]
fn moves(app: &AppHandle) -> bool {
    !lock(&app.state::<Mutex<Settings>>()).reduce_motion && crossing::wanted()
}

/// The mini player grows into the main window. Answers false when there is nothing to show that with.
#[cfg(windows)]
fn grow(app: &AppHandle) -> Result<bool> {
    let (Some(main), Some(mini)) = (app.get_webview_window(MAIN), app.get_webview_window(MINI)) else {
        return Ok(false);
    };
    let (Some(large), Some(small)) = (crossing::place(&main), crossing::place(&mini)) else {
        return Ok(false);
    };
    if crossing::minimised(&main) {
        return Ok(false);
    }
    crossing::cloak(&main, true);
    main.show()?;
    rest(&main, false);
    let start = Instant::now();
    while !crossing::in_sight(&main) && start.elapsed() < Duration::from_millis(400) {
        std::thread::sleep(Duration::from_millis(5));
    }
    let moved = crossing::Crossing::new(&main, large).and_then(|picture| {
        picture.stand(small, true)?;
        picture.fade(true);
        let _ = mini.hide();
        picture.travel(small, false)?;
        crossing::cloak(&main, false);
        let _ = main.set_focus();
        picture.fade(false);
        Ok(())
    });
    if let Err(error) = moved {
        eprintln!("The windows changed without moving: {error}");
    }
    crossing::cloak(&main, false);
    mini.destroy()?;
    main.set_focus()?;
    Ok(true)
}

/// Swaps the main window for a small one that stays on top, or back.
/// Never call this on the interface thread, which has to make the window.
pub fn mini(app: &AppHandle, open: bool) -> Result<()> {
    if !open {
        show(app);
        return Ok(());
    }
    let _turn = lock(&TURN);
    let main = app
        .get_webview_window(MAIN)
        .ok_or_else(|| Error::Other("The window is closed.".into()))?;
    if let Some(window) = app.get_webview_window(MINI) {
        window.set_focus()?;
    } else {
        *lock(&DRAWN.0) = false;
        #[cfg(windows)]
        if moves(app) && crossing::in_sight(&main) {
            return shrink(app, &main);
        }
        let window = make_mini(app, &main)?;
        window.show()?;
        window.set_focus()?;
    }
    hide(&main);
    Ok(())
}

/// The main window shrinks into the mini player, which is made meanwhile.
#[cfg(windows)]
fn shrink(app: &AppHandle, main: &WebviewWindow) -> Result<()> {
    let window = make_mini(app, main)?;
    let moved = match (crossing::place(main), crossing::place(&window)) {
        (Some(large), Some(small)) => crossing::Crossing::new(main, large).and_then(|picture| {
            picture.stand(small, false)?;
            picture.appear();
            crossing::cloak(main, true);
            picture.travel(small, true)?;
            // Its page was being read all along. The picture stays until it is there.
            let _ = DRAWN.1.wait_timeout_while(lock(&DRAWN.0), PATIENCE, |drawn| !*drawn);
            let _ = window.show();
            let _ = window.set_focus();
            std::thread::sleep(Duration::from_millis(80));
            picture.fade(false);
            Ok(())
        }),
        _ => Ok(()),
    };
    if let Err(error) = moved {
        eprintln!("The windows changed without moving: {error}");
    }
    window.show()?;
    hide(main);
    crossing::cloak(main, false);
    Ok(())
}

/// The mini player's window, where it was left, and not shown yet
fn make_mini(app: &AppHandle, main: &WebviewWindow) -> Result<WebviewWindow> {
    let (width, height) = (360.0, 112.0);
    let window = WebviewWindowBuilder::new(app, MINI, WebviewUrl::default())
        .title(format!("{} Mini Player", app.package_info().name))
        .inner_size(width, height)
        .min_inner_size(300.0, 96.0)
        .max_inner_size(560.0, 640.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .maximizable(false)
        .always_on_top(true)
        .visible(false)
        .additional_browser_args(&app.state::<Arguments>().0)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    // In the corner the first time. After that it comes back where it was left.
    if !remembered(&window) {
        if let Some(screen) = main.current_monitor()? {
            let (area, scale) = (screen.work_area(), screen.scale_factor());
            let place = |start: i32, length: u32, own: f64| start + length as i32 - ((own + MARGIN) * scale) as i32;
            window.set_position(PhysicalPosition::new(
                place(area.position.x, area.size.width, width),
                place(area.position.y, area.size.height, height),
            ))?;
        }
    }
    #[cfg(windows)]
    remove_border(&window)?;
    Ok(window)
}

/// Whether the window-state plugin knows where this window was
fn remembered(window: &WebviewWindow) -> bool {
    use tauri_plugin_window_state::AppHandleExt;
    let app = window.app_handle();
    let Ok(folder) = app.path().app_config_dir() else {
        return false;
    };
    let kept = std::fs::read_to_string(folder.join(app.filename())).unwrap_or_default();
    kept.contains(&format!("\"{}\"", window.label()))
}

/// Loads the interface again if its process fails. The music plays on meanwhile.
#[cfg(windows)]
fn recover(window: &WebviewWindow) -> Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    };
    use webview2_com::ProcessFailedEventHandler;

    window.with_webview(|webview| {
        // SAFETY: Tauri runs this on the interface thread, where WebView2 must be used.
        let added = unsafe {
            webview.controller().CoreWebView2().and_then(|core| {
                let handler = ProcessFailedEventHandler::create(Box::new(|core, args| {
                    let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                    if let (Some(core), Some(args)) = (core, args) {
                        args.ProcessFailedKind(&mut kind)?;
                        if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                            core.Reload()?;
                        }
                    }
                    Ok(())
                }));
                core.add_ProcessFailed(&handler, &mut 0)
            })
        };
        if let Err(error) = added {
            eprintln!("The interface won't recover by itself: {error}");
        }
    })?;
    Ok(())
}

/// Windows 11 draws a thin line around every window. Windows 10 has no such setting.
#[cfg(windows)]
fn remove_border(window: &WebviewWindow) -> Result<()> {
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE};

    let none = DWMWA_COLOR_NONE;
    // SAFETY: the window exists, and the value and its size match what this setting takes.
    let _ = unsafe {
        DwmSetWindowAttribute(
            window.hwnd()?,
            DWMWA_BORDER_COLOR,
            (&raw const none).cast(),
            size_of_val(&none) as u32,
        )
    };
    Ok(())
}

/// YouTube requires apps to name themselves in the Referer header.
/// https://developers.google.com/youtube/terms/required-minimum-functionality
#[cfg(windows)]
fn identify(window: &WebviewWindow, identifier: &str) -> Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
    use webview2_com::WebResourceRequestedEventHandler;
    use windows::core::{w, HSTRING};

    let referer = HSTRING::from(format!("https://{identifier}"));
    window.with_webview(move |webview| {
        // SAFETY: Tauri runs this on the interface thread, where WebView2 must be used.
        let added = unsafe {
            webview.controller().CoreWebView2().and_then(|core| {
                core.AddWebResourceRequestedFilter(
                    w!("https://www.youtube.com/embed/*"),
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                )?;
                let handler = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        let request = args.Request()?;
                        let mut address = windows::core::PWSTR::null();
                        request.Uri(&mut address)?;
                        if webview2_com::take_pwstr(address).starts_with("https://www.youtube.com/embed/") {
                            request.Headers()?.SetHeader(w!("Referer"), &referer)?;
                        }
                    }
                    Ok(())
                }));
                core.add_WebResourceRequested(&handler, &mut 0)
            })
        };
        if let Err(error) = added {
            eprintln!("Online songs may refuse to play: {error}");
        }
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_youtube_links_open() {
        for (url, expected) in [
            ("https://www.youtube.com/watch?v=a", true),
            ("https://youtu.be/a", true),
            ("http://www.youtube.com/", false),
            ("https://notyoutube.com/", false),
            ("file:///C:/Windows", false),
        ] {
            assert_eq!(is_youtube(&Url::parse(url).unwrap()), expected, "{url}");
        }
    }
}
