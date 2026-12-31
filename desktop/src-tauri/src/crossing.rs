//! The main window shrinks into the mini player, and grows back out of it.
//!
//! Windows shows a live picture of the main window in a third window, which moves
//! from one place to the other. The main window itself is out of sight meanwhile.

use std::time::{Duration, Instant};

use tauri::WebviewWindow;
use windows::core::{w, Result, BOOL};
use windows::Win32::Foundation::{COLORREF, HWND, POINT, RECT};
use windows::Win32::Graphics::Dwm::{
    DwmFlush, DwmRegisterThumbnail, DwmSetWindowAttribute, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties,
    DWMWA_CLOAK, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DWM_THUMBNAIL_PROPERTIES, DWM_TNP_RECTDESTINATION,
    DWM_TNP_RECTSOURCE, DWM_TNP_SOURCECLIENTAREAONLY, DWM_TNP_VISIBLE,
};
use windows::Win32::Graphics::Gdi::ClientToScreen;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, DispatchMessageW, GetClientRect, IsIconic, IsWindowVisible, PeekMessageW,
    SetLayeredWindowAttributes, SetWindowDisplayAffinity, SetWindowPos, SystemParametersInfoW, HWND_TOPMOST, LWA_ALPHA,
    MSG, PM_REMOVE, SPI_GETCLIENTAREAANIMATION, SWP_NOACTIVATE, SWP_SHOWWINDOW, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
    WDA_EXCLUDEFROMCAPTURE, WINDOW_STYLE, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    WS_EX_TRANSPARENT, WS_POPUP,
};

/// How quickly it moves: a spring that settles without a bounce, in seconds
const RESPONSE: f64 = 0.36;
/// By then it has arrived
const LONG: Duration = Duration::from_millis(480);
/// How long the picture takes to give way to the real window
const FADE: Duration = Duration::from_millis(150);
/// The player bar, which the mini player grows from: its greatest width and its place above the bottom edge
const BAR: (f64, f64) = (760.0, 18.0);

/// Whether Windows is set to show animations
pub fn wanted() -> bool {
    let mut on = BOOL(1);
    // SAFETY: this question writes one BOOL, and gets a pointer to one.
    let _ = unsafe {
        SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            Some((&raw mut on).cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    };
    on.as_bool()
}

/// On the screen, and not down in the taskbar
pub fn in_sight(window: &WebviewWindow) -> bool {
    // SAFETY: both only read, and accept any handle.
    window
        .hwnd()
        .is_ok_and(|hwnd| unsafe { IsWindowVisible(hwnd).as_bool() && !IsIconic(hwnd).as_bool() })
}

pub fn minimised(window: &WebviewWindow) -> bool {
    // SAFETY: only reads, and accepts any handle.
    window.hwnd().is_ok_and(|hwnd| unsafe { IsIconic(hwnd) }.as_bool())
}

/// Where a window's content is on the screen, also while it is hidden
pub fn place(window: &WebviewWindow) -> Option<RECT> {
    let hwnd = window.hwnd().ok()?;
    let (mut rect, mut corner) = (RECT::default(), POINT::default());
    // SAFETY: the window exists, and both write to values that live here.
    unsafe {
        GetClientRect(hwnd, &mut rect).ok()?;
        let _ = ClientToScreen(hwnd, &mut corner);
    }
    (rect.right > 0 && rect.bottom > 0).then_some(RECT {
        left: corner.x,
        top: corner.y,
        right: corner.x + rect.right,
        bottom: corner.y + rect.bottom,
    })
}

/// Takes a window out of sight while Windows goes on drawing it, or brings it back.
pub fn cloak(window: &WebviewWindow, hidden: bool) {
    let hidden = BOOL::from(hidden);
    if let Ok(hwnd) = window.hwnd() {
        // SAFETY: the window exists, and the value and its size match what this setting takes.
        let _ = unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_CLOAK,
                (&raw const hidden).cast(),
                size_of_val(&hidden) as u32,
            )
        };
    }
}

/// The moving picture. Use it only on the thread that made it.
pub struct Crossing {
    hwnd: HWND,
    picture: isize,
    scale: f64,
    large: RECT,
}

impl Crossing {
    /// `large` is where the main window is. The picture starts unseen.
    pub fn new(main: &WebviewWindow, large: RECT) -> Result<Self> {
        let source = main.hwnd().map_err(|_| windows::core::Error::from_thread())?;
        let style = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST;
        // SAFETY: STATIC is a class of Windows itself. What is made here is let go in `drop`.
        unsafe {
            let hwnd = CreateWindowExW(
                style,
                w!("STATIC"),
                None,
                WS_POPUP | WINDOW_STYLE(4),
                0,
                0,
                1,
                1,
                None,
                None,
                None,
                None,
            )?;
            let mut crossing = Self {
                hwnd,
                picture: 0,
                scale: main.scale_factor().unwrap_or(1.0),
                large,
            };
            SetLayeredWindowAttributes(hwnd, COLORREF(0), 0, LWA_ALPHA)?;
            let round = DWMWCP_ROUND;
            // Windows 10 has square corners only.
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                (&raw const round).cast(),
                size_of_val(&round) as u32,
            );
            // The mini player's glass must not see it. A test build leaves it in, to film it.
            if !cfg!(debug_assertions) {
                let _ = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
            }
            crossing.picture = DwmRegisterThumbnail(hwnd, source)?;
            Ok(crossing)
        }
    }

    /// Shows the picture at `to`. The nearer to the mini player, the more of it is the player bar alone.
    fn draw(&self, to: RECT, small: f64) -> Result<()> {
        let (width, height) = (f64::from(to.right - to.left), f64::from(to.bottom - to.top));
        let (whole, tall) = (
            f64::from(self.large.right - self.large.left),
            f64::from(self.large.bottom - self.large.top),
        );
        let part = whole + (whole.min(BAR.0 * self.scale) - whole) * small;
        let high = (part * height / width).min(tall);
        let part = high * width / height;
        // The bar is a little right of the middle, beside the sidebar.
        let left = (whole - part) * (0.5 + 0.12 * small).min(1.0);
        let bottom = tall - BAR.1 * self.scale * 0.5 * small;
        let source = RECT {
            left: left as i32,
            top: (bottom - high).max(0.0) as i32,
            right: (left + part) as i32,
            bottom: bottom as i32,
        };
        let shown = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_RECTSOURCE | DWM_TNP_VISIBLE | DWM_TNP_SOURCECLIENTAREAONLY,
            rcDestination: RECT {
                left: 0,
                top: 0,
                right: to.right - to.left,
                bottom: to.bottom - to.top,
            },
            rcSource: source,
            opacity: 255,
            fVisible: BOOL(1),
            fSourceClientAreaOnly: BOOL(1),
        };
        // SAFETY: the window and its picture live as long as `self`.
        unsafe {
            DwmUpdateThumbnailProperties(self.picture, &shown)?;
            SetWindowPos(
                self.hwnd,
                Some(HWND_TOPMOST),
                to.left,
                to.top,
                to.right - to.left,
                to.bottom - to.top,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )
        }
    }

    /// Waits for the screen's next picture. Windows calls a window hung that never reads its messages.
    fn next_frame(&self) {
        let mut message = MSG::default();
        // SAFETY: this thread made the window, and the message lives here.
        unsafe {
            while PeekMessageW(&mut message, Some(self.hwnd), 0, 0, PM_REMOVE).as_bool() {
                DispatchMessageW(&message);
            }
            if DwmFlush().is_err() {
                std::thread::sleep(Duration::from_millis(16));
            }
        }
    }

    fn see(&self, much: f64) {
        // SAFETY: the window lives as long as `self`.
        let _ = unsafe {
            SetLayeredWindowAttributes(self.hwnd, COLORREF(0), (much.clamp(0.0, 1.0) * 255.0) as u8, LWA_ALPHA)
        };
    }

    /// Puts it at the main window's place, or at the mini player's.
    pub fn stand(&self, small: RECT, at_small: bool) -> Result<()> {
        self.draw(if at_small { small } else { self.large }, f64::from(u8::from(at_small)))
    }

    pub fn fade(&self, visible: bool) {
        let start = Instant::now();
        while start.elapsed() < FADE {
            let done = start.elapsed().as_secs_f64() / FADE.as_secs_f64();
            self.see(if visible { done } else { 1.0 - done });
            self.next_frame();
        }
        self.see(f64::from(u8::from(visible)));
    }

    /// Seen at once
    pub fn appear(&self) {
        self.see(1.0);
        self.next_frame();
    }

    pub fn travel(&self, small: RECT, shrink: bool) -> Result<()> {
        let start = Instant::now();
        while start.elapsed() < LONG {
            let gone = spring(start.elapsed().as_secs_f64());
            let near = if shrink { gone } else { 1.0 - gone };
            self.draw(between(self.large, small, near), near)?;
            self.next_frame();
        }
        self.stand(small, shrink)
    }
}

impl Drop for Crossing {
    fn drop(&mut self) {
        // SAFETY: both were made by `new` on this thread, and are let go once.
        unsafe {
            if self.picture != 0 {
                let _ = DwmUnregisterThumbnail(self.picture);
            }
            let _ = DestroyWindow(self.hwnd);
        }
    }
}

/// How far a spring without a bounce has come after `seconds`, from 0 to 1
fn spring(seconds: f64) -> f64 {
    let speed = std::f64::consts::TAU / RESPONSE;
    1.0 - (1.0 + speed * seconds) * (-speed * seconds).exp()
}

fn between(from: RECT, to: RECT, part: f64) -> RECT {
    let mix = |a: i32, b: i32| (f64::from(a) + f64::from(b - a) * part).round() as i32;
    RECT {
        left: mix(from.left, to.left),
        top: mix(from.top, to.top),
        right: mix(from.right, to.right),
        bottom: mix(from.bottom, to.bottom),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_spring_arrives_and_never_goes_past() {
        assert_eq!(spring(0.0), 0.0);
        let steps: Vec<f64> = (0..=48).map(|step| spring(f64::from(step) / 100.0)).collect();
        assert!(steps.windows(2).all(|pair| pair[0] < pair[1]));
        assert!(steps[48] > 0.995 && steps[48] <= 1.0);
    }
}
