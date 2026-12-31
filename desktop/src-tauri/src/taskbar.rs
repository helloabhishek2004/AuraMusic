//! Previous, play and next under the picture that Windows shows above the taskbar button.
//! Everything here runs on the interface thread.

use std::cell::RefCell;
use std::sync::OnceLock;

use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows::Win32::UI::Shell::{
    DefSubclassProc, ITaskbarList3, SetWindowSubclass, TaskbarList, THBF_DISABLED, THBF_ENABLED, THBN_CLICKED,
    THB_FLAGS, THB_ICON, THB_TOOLTIP, THUMBBUTTON,
};
use windows::Win32::UI::WindowsAndMessaging::{CreateIcon, RegisterWindowMessageW, HICON, WM_COMMAND};

const PREVIOUS: u32 = 1;
const TOGGLE: u32 = 2;
const NEXT: u32 = 3;
const SIZE: usize = 32;

type Act = Box<dyn Fn(u32)>;

struct Bar {
    list: ITaskbarList3,
    window: HWND,
    icons: [HICON; 4],
    added: bool,
    playing: bool,
    idle: bool,
    act: Act,
}

thread_local! { static BAR: RefCell<Option<Bar>> = const { RefCell::new(None) }; }

/// Windows sends this when it makes the taskbar button, which it does again after hiding.
fn created() -> u32 {
    static MESSAGE: OnceLock<u32> = OnceLock::new();
    // SAFETY: the name is a valid string.
    *MESSAGE.get_or_init(|| unsafe { RegisterWindowMessageW(w!("TaskbarButtonCreated")) })
}

/// True where a symbol is drawn, with both numbers from 0 to 1.
fn symbol(which: usize, x: f32, y: f32) -> bool {
    // A triangle that points right between two x values
    let arrow = |x: f32, from: f32, to: f32| {
        (from..=to).contains(&x) && (y - 0.5).abs() <= 0.32 * (1.0 - (x - from) / (to - from))
    };
    let bar = |x: f32, from: f32, to: f32| (from..=to).contains(&x) && (y - 0.5).abs() <= 0.32;
    match which {
        0 => arrow(1.0 - x, 0.2, 0.7) || bar(1.0 - x, 0.7, 0.8),
        1 => arrow(x, 0.24, 0.82),
        2 => bar(x, 0.24, 0.42) || bar(x, 0.58, 0.76),
        _ => arrow(x, 0.2, 0.7) || bar(x, 0.7, 0.8),
    }
}

/// Drawn here, so they are sharp and fit the taskbar's own colours.
fn icon(which: usize, light: bool) -> windows::core::Result<HICON> {
    const FINE: usize = 4;
    let colour = if light { 30 } else { 255 };
    let mut pixels = Vec::with_capacity(SIZE * SIZE * 4);
    for row in 0..SIZE {
        for column in 0..SIZE {
            let at = |place: usize, part: usize| (place as f32 + (part as f32 + 0.5) / FINE as f32) / SIZE as f32;
            let hits = (0..FINE * FINE).filter(|i| symbol(which, at(column, i % FINE), at(row, i / FINE)));
            let cover = hits.count() * 255 / (FINE * FINE);
            pixels.extend([colour, colour, colour, cover as u8]);
        }
    }
    let mask = [0u8; SIZE * SIZE / 8];
    // SAFETY: both pictures have the size and depth that is named.
    unsafe { CreateIcon(None, SIZE as i32, SIZE as i32, 1, 32, mask.as_ptr(), pixels.as_ptr()) }
}

fn light_taskbar() -> bool {
    let (mut value, mut size) = (0u32, 4u32);
    // SAFETY: Windows writes at most `size` bytes into `value`.
    let read = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("SystemUsesLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some((&raw mut value).cast()),
            Some(&raw mut size),
        )
    };
    read.is_ok() && value == 1
}

impl Bar {
    fn buttons(&self) -> [THUMBBUTTON; 3] {
        let middle = if self.playing { (2, "Pause") } else { (1, "Play") };
        [(PREVIOUS, (0, "Previous")), (TOGGLE, middle), (NEXT, (3, "Next"))].map(|(id, (picture, name))| {
            let mut button = THUMBBUTTON {
                dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
                iId: id,
                hIcon: self.icons[picture],
                dwFlags: if self.idle { THBF_DISABLED } else { THBF_ENABLED },
                ..THUMBBUTTON::default()
            };
            for (place, letter) in button.szTip.iter_mut().zip(name.encode_utf16()) {
                *place = letter;
            }
            button
        })
    }
}

unsafe extern "system" fn hear(window: HWND, message: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
    if message == created() {
        BAR.with_borrow_mut(|bar| {
            if let Some(bar) = bar {
                bar.added = bar.list.ThumbBarAddButtons(window, &bar.buttons()).is_ok();
            }
        });
    } else if message == WM_COMMAND && (w.0 >> 16) as u32 == THBN_CLICKED {
        BAR.with_borrow(|bar| {
            if let Some(bar) = bar {
                (bar.act)((w.0 & 0xffff) as u32);
            }
        });
        return LRESULT(0);
    }
    DefSubclassProc(window, message, w, l)
}

/// `act` is told -1, 0 or 1 for previous, play or pause, and next.
pub fn attach(window: HWND, act: impl Fn(i32) + 'static) -> windows::core::Result<()> {
    let light = light_taskbar();
    // SAFETY: the window exists and belongs to this thread, where COM is ready.
    unsafe {
        let list: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)?;
        list.HrInit()?;
        let mut bar = Bar {
            list,
            window,
            icons: [icon(0, light)?, icon(1, light)?, icon(2, light)?, icon(3, light)?],
            added: false,
            playing: false,
            idle: true,
            act: Box::new(move |id| act(id as i32 - TOGGLE as i32)),
        };
        // The button may be there already, and then Windows does not announce it.
        bar.added = bar.list.ThumbBarAddButtons(window, &bar.buttons()).is_ok();
        BAR.set(Some(bar));
        SetWindowSubclass(window, Some(hear), 1, 0).ok()
    }
}

pub fn show(playing: bool, idle: bool) {
    BAR.with_borrow_mut(|bar| {
        let Some(bar) = bar.as_mut().filter(|bar| (bar.playing, bar.idle) != (playing, idle)) else {
            return;
        };
        (bar.playing, bar.idle) = (playing, idle);
        if bar.added {
            // SAFETY: as in `attach`.
            let _ = unsafe { bar.list.ThumbBarUpdateButtons(bar.window, &bar.buttons()) };
        }
    });
}
