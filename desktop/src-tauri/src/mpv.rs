//! The small part of libmpv's C API that AuraMusic needs, loaded at run time so
//! the LGPL library stays a separate, replaceable file.

use std::ffi::{c_char, c_double, c_int, c_void, CStr, CString};
use std::path::Path;

use libloading::Library;

use crate::error::{Error, Result};

type Handle = *mut c_void;

const FORMAT_NONE: c_int = 0;
const FORMAT_INT64: c_int = 4;
const FORMAT_DOUBLE: c_int = 5;

const EVENT_SHUTDOWN: c_int = 1;
const EVENT_START_FILE: c_int = 6;
const EVENT_END_FILE: c_int = 7;
const EVENT_FILE_LOADED: c_int = 8;
const EVENT_PROPERTY_CHANGE: c_int = 22;
const END_FILE_EOF: c_int = 0;
const END_FILE_ERROR: c_int = 4;

#[repr(C)]
struct RawEvent {
    id: c_int,
    error: c_int,
    reply: u64,
    data: *mut c_void,
}

#[repr(C)]
struct RawProperty {
    name: *const c_char,
    format: c_int,
    data: *mut c_void,
}

#[repr(C)]
struct RawStartFile {
    entry: i64,
}

#[repr(C)]
struct RawEndFile {
    reason: c_int,
    error: c_int,
    entry: i64,
}

#[derive(Debug, PartialEq)]
pub enum Event {
    Position(f64),
    Duration(f64),
    /// mpv's own number for the file, from `load`.
    Started(i64),
    /// Played to the end.
    Ended(i64),
    Failed(i64, String),
    /// Sound devices came or went.
    Devices,
    Shutdown,
}

pub struct Mpv {
    handle: Handle,
    command: unsafe extern "C" fn(Handle, *mut *const c_char) -> c_int,
    set_property: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int,
    get_property: unsafe extern "C" fn(Handle, *const c_char, c_int, *mut c_void) -> c_int,
    get_text: unsafe extern "C" fn(Handle, *const c_char) -> *mut c_char,
    free: unsafe extern "C" fn(*mut c_void),
    wait_event: unsafe extern "C" fn(Handle, c_double) -> *mut RawEvent,
    error_string: unsafe extern "C" fn(c_int) -> *const c_char,
    destroy: unsafe extern "C" fn(Handle),
    // Keeps the function pointers above valid. Dropped after the handle is destroyed.
    _library: Library,
}

// SAFETY: libmpv's client API may be called from any thread. Only wait_event is
// limited to one thread at a time, and only the player's event thread calls it.
unsafe impl Send for Mpv {}
unsafe impl Sync for Mpv {}

fn text(value: &str) -> CString {
    CString::new(value.replace('\0', "")).unwrap_or_default()
}

impl Mpv {
    pub fn load(library: &Path, options: &[(&str, &str)]) -> Result<Self> {
        // SAFETY: the signatures match libmpv's client.h (client API version 2).
        unsafe {
            let library = Library::new(library)?;
            let create = *library.get::<unsafe extern "C" fn() -> Handle>(b"mpv_create\0")?;
            let initialize = *library.get::<unsafe extern "C" fn(Handle) -> c_int>(b"mpv_initialize\0")?;
            let set_option = *library.get::<unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int>(
                b"mpv_set_option_string\0",
            )?;
            let observe = *library
                .get::<unsafe extern "C" fn(Handle, u64, *const c_char, c_int) -> c_int>(b"mpv_observe_property\0")?;
            let command = *library.get(b"mpv_command\0")?;
            let set_property = *library.get(b"mpv_set_property_string\0")?;
            let get_property = *library.get(b"mpv_get_property\0")?;
            let get_text = *library.get(b"mpv_get_property_string\0")?;
            let free = *library.get(b"mpv_free\0")?;
            let wait_event = *library.get(b"mpv_wait_event\0")?;
            let error_string = *library.get(b"mpv_error_string\0")?;
            let destroy = *library.get(b"mpv_terminate_destroy\0")?;

            let handle = create();
            if handle.is_null() {
                return Err(Error::Audio {
                    action: "to start".into(),
                    reason: "out of memory".into(),
                });
            }
            let mpv = Self {
                handle,
                command,
                set_property,
                get_property,
                get_text,
                free,
                wait_event,
                error_string,
                destroy,
                _library: library,
            };

            for (name, value) in options {
                let (key, value) = (text(name), text(value));
                mpv.check(set_option(handle, key.as_ptr(), value.as_ptr()), name)?;
            }
            mpv.check(initialize(handle), "to start")?;
            for name in ["time-pos", "duration"] {
                let key = text(name);
                mpv.check(observe(handle, 0, key.as_ptr(), FORMAT_DOUBLE), name)?;
            }
            let devices = text("audio-device-list");
            mpv.check(observe(handle, 0, devices.as_ptr(), FORMAT_NONE), "audio-device-list")?;
            Ok(mpv)
        }
    }

    fn reason(&self, code: c_int) -> String {
        // SAFETY: mpv returns a static string for every code.
        unsafe { CStr::from_ptr((self.error_string)(code)) }
            .to_string_lossy()
            .into_owned()
    }

    fn check(&self, code: c_int, action: &str) -> Result<()> {
        if code >= 0 {
            return Ok(());
        }
        Err(Error::Audio {
            action: action.into(),
            reason: self.reason(code),
        })
    }

    pub fn command(&self, args: &[&str]) -> Result<()> {
        let owned: Vec<CString> = args.iter().map(|arg| text(arg)).collect();
        let mut pointers: Vec<*const c_char> = owned.iter().map(|arg| arg.as_ptr()).collect();
        pointers.push(std::ptr::null());
        // SAFETY: a null-terminated list of strings that outlive the call.
        let code = unsafe { (self.command)(self.handle, pointers.as_mut_ptr()) };
        self.check(code, args.first().unwrap_or(&"command"))
    }

    pub fn set(&self, name: &str, value: &str) -> Result<()> {
        let (key, value) = (text(name), text(value));
        // SAFETY: both strings outlive the call.
        self.check(
            unsafe { (self.set_property)(self.handle, key.as_ptr(), value.as_ptr()) },
            name,
        )
    }

    /// A property as text. Lists come as JSON.
    pub fn get(&self, name: &str) -> Option<String> {
        let key = text(name);
        // SAFETY: mpv returns null or a string of its own, which is copied and given back.
        unsafe {
            let value = (self.get_text)(self.handle, key.as_ptr());
            if value.is_null() {
                return None;
            }
            let copy = CStr::from_ptr(value).to_string_lossy().into_owned();
            (self.free)(value.cast());
            Some(copy)
        }
    }

    fn number(&self, name: &str) -> Result<i64> {
        let key = text(name);
        let mut value = 0i64;
        // SAFETY: mpv writes an i64 for this format, and both pointers outlive the call.
        let code = unsafe { (self.get_property)(self.handle, key.as_ptr(), FORMAT_INT64, (&raw mut value).cast()) };
        self.check(code, name)?;
        Ok(value)
    }

    /// Plays a file at once, or lines it up to follow the current one without a gap.
    /// Returns mpv's number for it, which its events carry.
    pub fn load_file(&self, path: &str, follow: bool, start: f64) -> Result<i64> {
        let how = if follow { "append" } else { "replace" };
        self.command(&["loadfile", path, how, "-1", &format!("start={start}")])?;
        self.number(&format!("playlist/{}/id", self.number("playlist-count")? - 1))
    }

    /// Waits for the next event worth telling the player about. Call from one thread only.
    pub fn wait(&self) -> Event {
        loop {
            // SAFETY: the event stays valid until the next wait_event call, which
            // only this thread makes, and each cast follows the event's id and format.
            unsafe {
                let event = &*(self.wait_event)(self.handle, -1.0);
                match event.id {
                    EVENT_SHUTDOWN => return Event::Shutdown,
                    EVENT_START_FILE => return Event::Started((*(event.data as *const RawStartFile)).entry),
                    EVENT_END_FILE => {
                        let end = &*(event.data as *const RawEndFile);
                        match end.reason {
                            END_FILE_EOF => return Event::Ended(end.entry),
                            END_FILE_ERROR => return Event::Failed(end.entry, self.reason(end.error)),
                            _ => {}
                        }
                    }
                    EVENT_PROPERTY_CHANGE => {
                        let property = &*(event.data as *const RawProperty);
                        let name = CStr::from_ptr(property.name).to_bytes();
                        match (name, property.format) {
                            (b"audio-device-list", _) => return Event::Devices,
                            (b"time-pos", FORMAT_DOUBLE) => return Event::Position(*(property.data as *const f64)),
                            (b"duration", FORMAT_DOUBLE) => return Event::Duration(*(property.data as *const f64)),
                            _ => {}
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    /// Opens a file without playing it. False when there is no sound in it that mpv knows.
    fn open(&self, path: &Path) -> bool {
        let Ok(file) = self.load_file(&path.to_string_lossy(), false, 0.0) else {
            return false;
        };
        let mut started = false;
        loop {
            // SAFETY: as in `wait`. A file that can't be opened within the time given counts as unreadable.
            unsafe {
                let event = &*(self.wait_event)(self.handle, 10.0);
                match event.id {
                    0 | EVENT_SHUTDOWN => return false,
                    EVENT_START_FILE => started = (*(event.data as *const RawStartFile)).entry == file,
                    EVENT_FILE_LOADED if started => return self.get("current-tracks/audio/codec").is_some(),
                    EVENT_END_FILE if (*(event.data as *const RawEndFile)).entry == file => return false,
                    _ => {}
                }
            }
        }
    }

    pub fn quit(&self) {
        let _ = self.command(&["quit"]);
    }
}

impl Drop for Mpv {
    fn drop(&mut self) {
        // SAFETY: the handle is valid and nothing can use it after this.
        unsafe { (self.destroy)(self.handle) }
    }
}

/// What a file says about itself
#[derive(Debug, Default)]
pub struct Found {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub duration: f64,
}

/// Reads files that only mpv understands. Never makes a sound.
pub struct Prober(Mpv);

impl Prober {
    pub fn new(library: &Path) -> Result<Self> {
        let options = [
            ("config", "no"),
            ("vid", "no"),
            ("ytdl", "no"),
            ("load-scripts", "no"),
            ("ao", "null"),
            ("pause", "yes"),
            ("idle", "yes"),
        ];
        Mpv::load(library, &options).map(Self)
    }

    pub fn read(&self, path: &Path) -> Option<Found> {
        if !self.0.open(path) {
            return None;
        }
        let tag = |name: &str| self.0.get(&format!("metadata/by-key/{name}"));
        Some(Found {
            title: tag("title"),
            artist: tag("artist").or_else(|| tag("author")),
            album: tag("album"),
            duration: self
                .0
                .get("duration")
                .and_then(|text| text.parse().ok())
                .unwrap_or_default(),
        })
    }
}
