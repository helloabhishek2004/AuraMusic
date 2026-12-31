//! What is on the screen behind the mini player, so its glass can bend it.
//!
//! Windows says when the screen changes, and which part of it. Nothing is read
//! while that part stands still. The picture goes straight to the mini player:
//! it is never kept, and never leaves this PC.

use std::time::{Duration, Instant};

use tauri::WebviewWindow;
use windows::core::{Interface, Result};
use windows::Win32::Foundation::{HMODULE, HWND, RECT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, D3D11_BOX, D3D11_CPU_ACCESS_READ,
    D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ, D3D11_SDK_VERSION,
    D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_MODE_ROTATION_IDENTITY, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter1, IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication, DXGI_ERROR_UNSUPPORTED,
    DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_DESC, DXGI_OUTDUPL_FRAME_INFO,
};
use windows::Win32::Graphics::Gdi::{MonitorFromWindow, HMONITOR, MONITOR_DEFAULTTONEAREST};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowRect, IsWindowVisible, SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE,
};

/// The shortest time between two pictures: 25 a second, which is enough behind blurred glass
const SOONEST: Duration = Duration::from_millis(40);
/// Half the size does as well, and is a quarter of the work.
const SMALLER: f64 = 2.0;
/// How long one question waits for a change before it answers "nothing new"
const PATIENCE: Duration = Duration::from_secs(2);
/// How often to look whether the window itself was moved, in milliseconds
const GLANCE: u32 = 100;

/// Leaves the window out of every picture of the screen. Without this it would see itself.
fn hide_from_pictures(window: &WebviewWindow) -> bool {
    // SAFETY: the window exists and belongs to this app, which this call requires.
    window
        .hwnd()
        .is_ok_and(|hwnd| unsafe { SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE) }.is_ok())
}

/// One screen, watched for changes
struct Screen {
    monitor: HMONITOR,
    area: RECT,
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    copies: IDXGIOutputDuplication,
    /// The part behind the window, where the processor can read it
    part: Option<(ID3D11Texture2D, u32, u32)>,
}

#[derive(Default)]
pub struct Behind {
    screen: Option<Screen>,
    seen: RECT,
    /// A sum of the last picture, to know the same one again
    sum: u64,
    last: Option<Instant>,
}

// SAFETY: a Direct3D 11 device may be used from any thread, one at a time. The lock around this sees to that.
unsafe impl Send for Behind {}

impl Screen {
    unsafe fn of(monitor: HMONITOR) -> Result<Self> {
        let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
        for card in 0.. {
            // The end of the list is an error too.
            let adapter: IDXGIAdapter1 = factory.EnumAdapters1(card)?;
            for number in 0.. {
                let Ok(output) = adapter.EnumOutputs(number) else { break };
                let about = output.GetDesc()?;
                if about.Monitor != monitor {
                    continue;
                }
                if about.Rotation.0 > DXGI_MODE_ROTATION_IDENTITY.0 {
                    return Err(DXGI_ERROR_UNSUPPORTED.into());
                }
                let (mut device, mut context) = (None, None);
                D3D11CreateDevice(
                    &adapter,
                    D3D_DRIVER_TYPE_UNKNOWN,
                    HMODULE::default(),
                    D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    None,
                    D3D11_SDK_VERSION,
                    Some(&mut device),
                    None,
                    Some(&mut context),
                )?;
                let (Some(device), Some(context)) = (device, context) else {
                    return Err(DXGI_ERROR_UNSUPPORTED.into());
                };
                let copies = output.cast::<IDXGIOutput1>()?.DuplicateOutput(&device)?;
                let DXGI_OUTDUPL_DESC { ModeDesc: mode, .. } = copies.GetDesc();
                if mode.Format != DXGI_FORMAT_B8G8R8A8_UNORM {
                    return Err(DXGI_ERROR_UNSUPPORTED.into());
                }
                return Ok(Self {
                    monitor,
                    area: about.DesktopCoordinates,
                    device,
                    context,
                    copies,
                    part: None,
                });
            }
        }
        Err(DXGI_ERROR_UNSUPPORTED.into())
    }

    /// Whether anything inside `area` changed, by Windows' own list
    unsafe fn touched(&self, info: &DXGI_OUTDUPL_FRAME_INFO, area: &RECT) -> bool {
        if info.LastPresentTime == 0 {
            // Only the mouse pointer moved.
            return false;
        }
        let most = info.TotalMetadataBufferSize as usize / size_of::<RECT>() + 1;
        let mut changed = vec![RECT::default(); most];
        let mut bytes = 0;
        let size = (most * size_of::<RECT>()) as u32;
        // Something was scrolled or dragged: rare enough to look every time.
        let moved = self
            .copies
            .GetFrameMoveRects(size, changed.as_mut_ptr().cast(), &mut bytes);
        if moved.is_err() || bytes > 0 {
            return true;
        }
        if self
            .copies
            .GetFrameDirtyRects(size, changed.as_mut_ptr(), &mut bytes)
            .is_err()
        {
            return true;
        }
        changed[..bytes as usize / size_of::<RECT>()]
            .iter()
            .any(|r| r.left < area.right && r.right > area.left && r.top < area.bottom && r.bottom > area.top)
    }

    /// Reads `area` of the picture, a point for every `step`, as red, green, blue and full.
    unsafe fn read(&mut self, picture: &ID3D11Texture2D, area: &RECT, step: f64) -> Result<Vec<u8>> {
        let (wide, high) = ((area.right - area.left) as u32, (area.bottom - area.top) as u32);
        if !matches!(self.part, Some((_, w, h)) if (w, h) == (wide, high)) {
            let shape = D3D11_TEXTURE2D_DESC {
                Width: wide,
                Height: high,
                MipLevels: 1,
                ArraySize: 1,
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                Usage: D3D11_USAGE_STAGING,
                CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                ..Default::default()
            };
            let mut made = None;
            self.device.CreateTexture2D(&shape, None, Some(&mut made))?;
            self.part = made.map(|texture| (texture, wide, high));
        }
        let Some((part, ..)) = &self.part else {
            return Err(DXGI_ERROR_UNSUPPORTED.into());
        };
        // What hangs over the edge of the screen has nothing behind it.
        let (left, top) = (area.left.max(0) as u32, area.top.max(0) as u32);
        let from = D3D11_BOX {
            left,
            top,
            front: 0,
            right: (area.right.min(self.area.right - self.area.left).max(0) as u32).max(left),
            bottom: (area.bottom.min(self.area.bottom - self.area.top).max(0) as u32).max(top),
            back: 1,
        };
        let (off_x, off_y) = ((-area.left).max(0) as u32, (-area.top).max(0) as u32);
        self.context
            .CopySubresourceRegion(part, 0, off_x, off_y, 0, picture, 0, Some(&from));
        let mut map = D3D11_MAPPED_SUBRESOURCE::default();
        self.context.Map(part, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
        let (columns, rows) = ((f64::from(wide) / step) as u32, (f64::from(high) / step) as u32);
        let mut points = Vec::with_capacity(4 + (columns * rows * 4) as usize);
        points.extend((columns as u16).to_le_bytes());
        points.extend((rows as u16).to_le_bytes());
        let across: Vec<usize> = (0..columns)
            .map(|x| ((f64::from(x) + 0.5) * step) as usize * 4)
            .collect();
        for y in 0..rows {
            let row = ((f64::from(y) + 0.5) * step) as usize * map.RowPitch as usize;
            // SAFETY: Windows gives `RowPitch` bytes for each of the `high` rows.
            let line = std::slice::from_raw_parts(map.pData.cast::<u8>().add(row), wide as usize * 4);
            for &x in &across {
                points.extend([line[x + 2], line[x + 1], line[x], 255]);
            }
        }
        self.context.Unmap(part, 0);
        Ok(points)
    }
}

/// Quick, and only good for telling whether two pictures are the same
fn sum(points: &[u8]) -> u64 {
    points.as_chunks::<8>().0.iter().fold(7, |sum: u64, eight| {
        let part = u64::from_le_bytes(*eight);
        (sum.rotate_left(5) ^ part).wrapping_mul(0x517c_c1b7_2722_0a95)
    })
}

impl Behind {
    /// Waits until what is behind the window changes, and gives it: the width and height as
    /// two bytes each, then the points. Empty when nothing changed for a while.
    /// `first` is for a page that has no picture yet.
    pub fn next(&mut self, window: &WebviewWindow, first: bool) -> crate::error::Result<Vec<u8>> {
        let (hwnd, scale) = (window.hwnd()?, window.scale_factor()?);
        if first {
            if !hide_from_pictures(window) {
                return Err(crate::error::Error::Other(
                    "This Windows can't leave a window out.".into(),
                ));
            }
            *self = Self::default();
        }
        // SAFETY: the window is this app's own. Everything else is made and checked in here.
        let found = unsafe { self.wait(hwnd, scale) };
        if found.is_err() {
            // The screen was locked, or changed its size. The next question starts afresh.
            self.screen = None;
        }
        found.map_err(|error| crate::error::Error::Other(error.message()))
    }

    unsafe fn wait(&mut self, hwnd: HWND, scale: f64) -> Result<Vec<u8>> {
        let until = Instant::now() + PATIENCE;
        while Instant::now() < until {
            if let Some(rest) = self.last.and_then(|last| SOONEST.checked_sub(last.elapsed())) {
                std::thread::sleep(rest);
            }
            if !IsWindowVisible(hwnd).as_bool() {
                std::thread::sleep(Duration::from_millis(250));
                continue;
            }
            let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if self.screen.as_ref().is_none_or(|screen| screen.monitor != monitor) {
                self.screen = None;
                self.screen = Some(Screen::of(monitor)?);
                self.seen = RECT::default();
            }
            let Some(screen) = &mut self.screen else { break };
            let mut area = RECT::default();
            GetWindowRect(hwnd, &mut area)?;
            area.left -= screen.area.left;
            area.right -= screen.area.left;
            area.top -= screen.area.top;
            area.bottom -= screen.area.top;

            let (mut info, mut picture) = (DXGI_OUTDUPL_FRAME_INFO::default(), None);
            match screen.copies.AcquireNextFrame(GLANCE, &mut info, &mut picture) {
                Err(error) if error.code() == DXGI_ERROR_WAIT_TIMEOUT => {
                    // The window moved over a still screen. Asking anew gives the whole picture at once.
                    if area != self.seen && self.seen != RECT::default() {
                        self.screen = None;
                    }
                    continue;
                }
                other => other?,
            }
            let fresh = area != self.seen || screen.touched(&info, &area);
            let points = match picture {
                Some(picture) if fresh => screen.read(&picture.cast()?, &area, scale * SMALLER).map(Some),
                _ => Ok(None),
            };
            screen.copies.ReleaseFrame()?;
            let Some(points) = points? else { continue };
            self.last = Some(Instant::now());
            self.seen = area;
            // The mini player's own drawing counts as a change to Windows, though it isn't in the picture.
            let sum = sum(&points);
            if sum != self.sum {
                self.sum = sum;
                return Ok(points);
            }
        }
        Ok(Vec::new())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_changed_point_changes_the_sum() {
        let mut points = vec![9; 64];
        let before = sum(&points);
        assert_eq!(sum(&points), before);
        points[33] = 10;
        assert_ne!(sum(&points), before);
    }
}
